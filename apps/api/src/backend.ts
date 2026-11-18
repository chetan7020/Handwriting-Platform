import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import {
  BadRequestException,
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
  StreamableFile,
  UnauthorizedException,
  type DynamicModule,
} from "@nestjs/common";
import {
  Database,
  captureEnabled,
  documentSchema,
  sha256,
  storageFromEnvironment,
  styleSchema,
  z,
  type JobRecord,
  type ProfileRecord,
  type ObjectStore,
} from "@handwriting/backend";

const DATABASE = Symbol("database");
const OBJECTS = Symbol("objects");
const OWNERS = Symbol("owners");
const validText = (value: string) =>
  !value.includes("\0") && !/\p{Surrogate}/u.test(value);
const documentInput = z
  .object({
    title: z.string().trim().min(1).max(120).refine(validText),
    document: documentSchema.refine(({ blocks }) =>
      blocks.every(
        (block) => block.type !== "paragraph" || validText(block.text),
      ),
    ),
  })
  .strict();
const jobInput = z
  .object({
    documentId: z.uuid(),
    style: styleSchema,
    profileId: z.uuid().optional(),
  })
  .strict();

@Catch()
export class PrivateErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<{
      status(code: number): { json(body: { code: string }): void };
    }>();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : typeof error === "object" &&
            error !== null &&
            "status" in error &&
            typeof error.status === "number" &&
            [400, 413, 415].includes(error.status)
          ? error.status
          : 500;
    const body =
      error instanceof HttpException ? error.getResponse() : undefined;
    const code =
      status >= 500
        ? "service_unavailable"
        : typeof body === "object" &&
            body !== null &&
            "code" in body &&
            typeof body.code === "string"
          ? body.code
          : status === 413
            ? "too_large"
            : status === 404
              ? "not_found"
              : "invalid_input";
    response.status(status).json({ code });
  }
}

const keyPattern = /^[A-Za-z0-9_-]{1,96}$/;

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException({ code: "invalid_input" });
  return parsed.data;
}

function publicJob(job: JobRecord) {
  return {
    id: job.id,
    state: job.state,
    stage: job.state === "running" ? "rendering" : job.state,
    ...(job.error && { error: job.error, retryable: job.state === "queued" }),
    ...(job.artifacts && {
      pageCount: job.artifacts.pageCount,
      pdfSha256: job.artifacts.pdfSha256,
      fontSha256: job.artifacts.fontSha256,
      rendererVersion: job.artifacts.rendererVersion,
      documentRevision: job.artifacts.documentRevision,
      styleSha256: job.artifacts.styleSha256,
      missingGlyphs: job.artifacts.missingGlyphs ?? [],
    }),
  };
}

const alphabet =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?;:'\"-()&@/";
function decodeProfileName(name: string | undefined) {
  try {
    return name === undefined ? undefined : decodeURIComponent(name);
  } catch {
    throw new BadRequestException({ code: "invalid_input" });
  }
}

function publicProfile(profile: ProfileRecord) {
  return {
    id: profile.id,
    name: profile.name,
    previousId: profile.previous_id,
    state: profile.state,
    report: profile.report,
    fontSha256: profile.font_sha256,
    error: profile.error,
  };
}

class Owners {
  private readonly entries: Array<{ id: string; hash: Buffer }>;

  constructor(config: string) {
    const owners = z
      .record(
        z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        z.string().min(32).max(256),
      )
      .parse(JSON.parse(config));
    this.entries = Object.entries(owners).map(([id, token]) => ({
      id,
      hash: Buffer.from(sha256(token), "hex"),
    }));
    if (
      !this.entries.length ||
      new Set(Object.values(owners)).size !== this.entries.length
    ) {
      throw new Error(
        "Configure at least one owner and distinct local access tokens",
      );
    }
  }

  resolve(header: string | undefined) {
    const token = header?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/)?.[1];
    if (token) {
      const digest = Buffer.from(sha256(token), "hex");
      const owner = this.entries.find(({ hash }) =>
        timingSafeEqual(hash, digest),
      );
      if (owner) return owner.id;
    }
    throw new UnauthorizedException({ code: "unauthorized" });
  }
}

@Controller("v1")
class BackendController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(OBJECTS) private readonly objects: ObjectStore,
    @Inject(OWNERS) private readonly owners: Owners,
  ) {}

  @Post("documents")
  async create(
    @Headers("authorization") header: string | undefined,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    const input = validate(documentInput, body);
    return this.db.createDocument(owner, input.title, input.document);
  }

  @Post("documents/text")
  async createText(
    @Headers("authorization") header: string | undefined,
    @Headers("x-document-title") title: string | undefined,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    if (!Buffer.isBuffer(body))
      throw new BadRequestException({ code: "invalid_input" });
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(body);
    } catch {
      throw new BadRequestException({ code: "unsupported_encoding" });
    }
    const input = validate(documentInput, {
      title,
      document: { version: 1, blocks: [{ type: "paragraph", text }] },
    });
    return this.db.createDocument(owner, input.title, input.document);
  }

  @Post("documents/:id/revisions")
  async revise(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    const previous = await this.db.document(owner, validate(z.uuid(), id));
    if (!previous) throw new NotFoundException({ code: "not_found" });
    const input = validate(documentInput, body);
    return this.db.createDocument(
      owner,
      input.title,
      input.document,
      previous.id,
    );
  }

  @Get("documents/:id")
  @Header("Cache-Control", "no-store")
  async getDocument(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
  ) {
    const owner = this.owners.resolve(header);
    const doc = await this.db.document(owner, validate(z.uuid(), id));
    if (!doc) throw new NotFoundException({ code: "not_found" });
    return doc;
  }

  @Get("capture-template")
  @Header("Cache-Control", "no-store")
  async template(@Headers("authorization") header: string | undefined) {
    this.owners.resolve(header);
    this.requireCapture();
    try {
      const path = process.env.HANDWRITING_TEMPLATE_PDF;
      if (!path) throw new Error("Template unavailable");
      const bytes = await readFile(path);
      if (bytes.length > 500_000 || bytes.subarray(0, 5).toString() !== "%PDF-")
        throw new Error("Invalid template");
      return new StreamableFile(bytes, {
        type: "application/pdf",
        disposition: 'attachment; filename="capture-template.pdf"',
      });
    } catch {
      throw new ServiceUnavailableException({ code: "template_unavailable" });
    }
  }

  @Get("profiles")
  @Header("Cache-Control", "no-store")
  async profiles(@Headers("authorization") header: string | undefined) {
    const owner = this.owners.resolve(header);
    if (!captureEnabled()) return [];
    return (await this.db.profiles(owner)).map(publicProfile);
  }

  @Get("profiles/:id")
  @Header("Cache-Control", "no-store")
  async profile(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
  ) {
    return publicProfile(
      await this.loadProfile(this.owners.resolve(header), id),
    );
  }

  @Post("profiles")
  @HttpCode(202)
  async capture(
    @Headers("authorization") header: string | undefined,
    @Headers("content-type") media: string | undefined,
    @Headers("x-profile-name") name: string | undefined,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    this.requireCapture();
    return this.submitCapture(
      owner,
      validate(
        z.string().trim().min(1).max(80).refine(validText),
        decodeProfileName(name),
      ),
      media,
      body,
      null,
      null,
    );
  }

  @Post("profiles/:id/revisions")
  @HttpCode(202)
  async correct(
    @Headers("authorization") header: string | undefined,
    @Headers("content-type") media: string | undefined,
    @Headers("x-capture-characters") selection: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    const base = await this.loadProfile(owner, id);
    if (!base.profile_key)
      throw new ConflictException({ code: "profile_not_ready" });
    const characters = validate(
      z
        .string()
        .min(1)
        .max(76)
        .refine((value) => [...value].every((ch) => alphabet.includes(ch))),
      selection,
    );
    return this.submitCapture(
      owner,
      base.name,
      media,
      body,
      base.id,
      characters,
    );
  }

  private requireCapture() {
    if (!captureEnabled()) throw new NotFoundException({ code: "not_found" });
  }

  private async loadProfile(owner: string, id: string) {
    this.requireCapture();
    const profile = await this.db.profile(owner, validate(z.uuid(), id));
    if (!profile) throw new NotFoundException({ code: "not_found" });
    return profile;
  }

  private async submitCapture(
    owner: string,
    name: string,
    media: string | undefined,
    body: unknown,
    previous: string | null,
    characters: string | null,
  ) {
    const type = media?.split(";")[0];
    const signature =
      type === "image/png"
        ? "89504e470d0a1a0a"
        : type === "image/jpeg"
          ? "ffd8ff"
          : "";
    if (
      !Buffer.isBuffer(body) ||
      !signature ||
      body.subarray(0, signature.length / 2).toString("hex") !== signature
    ) {
      throw new BadRequestException({ code: "invalid_capture" });
    }
    const id = randomUUID();
    await this.objects.write(
      `profiles/${id}/source`,
      body,
      type!,
      AbortSignal.timeout(15_000),
    );
    return publicProfile(
      await this.db.createProfile(id, owner, name, previous, characters),
    );
  }

  @Post("render-jobs")
  @HttpCode(202)
  async render(
    @Headers("authorization") header: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    const owner = this.owners.resolve(header);
    const input = validate(jobInput, body);
    if (!key || !keyPattern.test(key) || input.style.stylisticAlternates) {
      throw new BadRequestException({ code: "invalid_input" });
    }
    const doc = await this.db.document(owner, input.documentId);
    if (!doc) throw new NotFoundException({ code: "not_found" });
    let font = null;
    if (input.profileId) {
      const profile = await this.loadProfile(owner, input.profileId);
      if (!profile.font_key || !profile.font_sha256)
        throw new ConflictException({ code: "profile_not_ready" });
      font = {
        id: profile.id,
        key: profile.font_key,
        sha256: profile.font_sha256,
      };
    }
    const job = await this.db.submit(owner, doc, key, input.style, font);
    if (!job) throw new ConflictException({ code: "idempotency_conflict" });
    return publicJob(job);
  }

  @Get("jobs/:id")
  @Header("Cache-Control", "no-store")
  async status(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
  ) {
    return publicJob(await this.loadJob(header, id));
  }

  @Delete("jobs/:id")
  async cancel(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
  ) {
    const job = await this.db.cancel(
      this.owners.resolve(header),
      validate(z.uuid(), id),
    );
    if (!job) throw new NotFoundException({ code: "not_found" });
    return publicJob(job);
  }

  @Get("jobs/:id/pdf")
  @Header("Cache-Control", "no-store")
  async pdf(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
  ) {
    const { artifacts } = await this.loadJob(header, id);
    if (!artifacts) throw new NotFoundException({ code: "not_found" });
    return this.download(
      `${artifacts.prefix}/document.pdf`,
      "application/pdf",
      'attachment; filename="handwriting.pdf"',
    );
  }

  @Get("jobs/:id/preview/:page")
  @Header("Cache-Control", "no-store")
  async preview(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Param("page") page: string,
  ) {
    const { artifacts } = await this.loadJob(header, id);
    if (
      !artifacts ||
      !/^[1-9]\d{0,2}$/.test(page) ||
      Number(page) > artifacts.pageCount
    ) {
      throw new NotFoundException({ code: "not_found" });
    }
    return this.download(
      `${artifacts.prefix}/preview/${page}.png`,
      "image/png",
    );
  }

  private async loadJob(header: string | undefined, id: string) {
    const job = await this.db.job(
      this.owners.resolve(header),
      validate(z.uuid(), id),
    );
    if (!job) throw new NotFoundException({ code: "not_found" });
    return job;
  }

  private async download(key: string, type: string, disposition?: string) {
    try {
      const object = await this.objects.read(key);
      if (!(object.Body instanceof Readable))
        throw new Error("Unavailable body");
      return new StreamableFile(object.Body, {
        type,
        disposition,
        length: object.ContentLength,
      }).setErrorLogger(() => console.error("Private artifact stream failed"));
    } catch {
      throw new ServiceUnavailableException({ code: "artifact_unavailable" });
    }
  }
}

@Module({})
export class BackendModule {
  static async connect(): Promise<DynamicModule> {
    const connection = process.env.DATABASE_URL;
    const tokens = process.env.HANDWRITING_LOCAL_TOKENS;
    if (!connection || !tokens)
      throw new Error("Configure DATABASE_URL and HANDWRITING_LOCAL_TOKENS");
    const owners = new Owners(tokens);
    const objects = storageFromEnvironment();
    const db = new Database(connection);
    try {
      await db.migrate();
    } catch (error) {
      await db.close();
      objects.close();
      throw error;
    }
    return {
      module: BackendModule,
      controllers: [BackendController],
      providers: [
        { provide: DATABASE, useValue: db },
        { provide: OBJECTS, useValue: objects },
        { provide: OWNERS, useValue: owners },
        {
          provide: "shutdown",
          useValue: {
            onApplicationShutdown: async () => {
              objects.close();
              await db.close();
            },
          },
        },
      ],
    };
  }
}
