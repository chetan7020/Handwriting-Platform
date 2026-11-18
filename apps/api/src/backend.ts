import { randomUUID } from "node:crypto";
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
  type DynamicModule,
} from "@nestjs/common";
import {
  Database,
  Readiness,
  QueueCapacityError,
  captureEnabled,
  documentSchema,
  storageFromEnvironment,
  styleSchema,
  z,
  type JobRecord,
  type ProfileRecord,
  type ObjectStore,
} from "@handwriting/backend";

import { Owner } from "./access.js";

const DATABASE = Symbol("database");
const OBJECTS = Symbol("objects");
const READINESS = Symbol("readiness");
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
      setHeader(name: string, value: number): void;
    }>();
    if (error instanceof QueueCapacityError) {
      response.setHeader("Retry-After", 15);
      response.status(429).json({ code: "queue_full" });
      return;
    }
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
    if (
      status === 503 &&
      typeof body === "object" &&
      body !== null &&
      "code" in body &&
      body.code === "dependencies_unavailable"
    ) {
      response.status(status).json(body as { code: string });
      return;
    }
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

@Controller("v1")
class BackendController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(OBJECTS) private readonly objects: ObjectStore,
    @Inject(READINESS) private readonly readiness: Readiness,
  ) {}

  @Get("readiness")
  async ready() {
    const state = await this.readiness.check();
    if (!state.ready)
      throw new ServiceUnavailableException({
        code: "dependencies_unavailable",
        ...state,
      });
    return state;
  }

  @Post("documents")
  async create(@Owner() owner: string, @Body() body: unknown) {
    const input = validate(documentInput, body);
    return this.db.createDocument(owner, input.title, input.document);
  }

  @Post("documents/text")
  async createText(
    @Owner() owner: string,
    @Headers("x-document-title") title: string | undefined,
    @Body() body: unknown,
  ) {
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
    @Owner() owner: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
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
  async getDocument(@Owner() owner: string, @Param("id") id: string) {
    const doc = await this.db.document(owner, validate(z.uuid(), id));
    if (!doc) throw new NotFoundException({ code: "not_found" });
    return doc;
  }

  @Get("capture-template")
  @Header("Cache-Control", "no-store")
  async template() {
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
  async profiles(@Owner() owner: string) {
    if (!captureEnabled()) return [];
    return (await this.db.profiles(owner)).map(publicProfile);
  }

  @Get("profiles/:id")
  @Header("Cache-Control", "no-store")
  async profile(@Owner() owner: string, @Param("id") id: string) {
    return publicProfile(await this.loadProfile(owner, id));
  }

  @Post("profiles")
  @HttpCode(202)
  async capture(
    @Owner() owner: string,
    @Headers("content-type") media: string | undefined,
    @Headers("x-profile-name") name: string | undefined,
    @Body() body: unknown,
  ) {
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
    @Owner() owner: string,
    @Headers("content-type") media: string | undefined,
    @Headers("x-capture-characters") selection: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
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
    await this.db.reserveCapture(id, owner, name, previous, characters);
    await this.objects.write(
      `profiles/${id}/source`,
      body,
      type!,
      AbortSignal.timeout(15_000),
    );
    const profile = await this.db.activateCapture(owner, id);
    if (!profile)
      throw new ServiceUnavailableException({ code: "capture_unavailable" });
    return publicProfile(profile);
  }

  @Post("render-jobs")
  @HttpCode(202)
  async render(
    @Owner() owner: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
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
  async status(@Owner() owner: string, @Param("id") id: string) {
    return publicJob(await this.loadJob(owner, id));
  }

  @Delete("jobs/:id")
  async cancel(@Owner() owner: string, @Param("id") id: string) {
    const job = await this.db.cancel(owner, validate(z.uuid(), id));
    if (!job) throw new NotFoundException({ code: "not_found" });
    return publicJob(job);
  }

  @Get("jobs/:id/pdf")
  @Header("Cache-Control", "no-store")
  async pdf(@Owner() owner: string, @Param("id") id: string) {
    const { artifacts } = await this.loadJob(owner, id);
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
    @Owner() owner: string,
    @Param("id") id: string,
    @Param("page") page: string,
  ) {
    const { artifacts } = await this.loadJob(owner, id);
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

  private async loadJob(owner: string, id: string) {
    const job = await this.db.job(owner, validate(z.uuid(), id));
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
    if (!connection) throw new Error("Configure DATABASE_URL");
    const objects = storageFromEnvironment();
    const db = new Database(connection);
    try {
      await db.migrate();
    } catch (error) {
      await db.close();
      objects.close();
      throw error;
    }
    const readiness = new Readiness(db, objects);
    return {
      module: BackendModule,
      controllers: [BackendController],
      providers: [
        { provide: DATABASE, useValue: db },
        { provide: OBJECTS, useValue: objects },
        { provide: READINESS, useValue: readiness },
        {
          provide: "shutdown",
          useValue: {
            onApplicationShutdown: async () => {
              await readiness.close();
              objects.close();
              await db.close();
            },
          },
        },
      ],
    };
  }
}
