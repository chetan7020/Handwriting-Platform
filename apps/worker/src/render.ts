import { execFile } from "node:child_process";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Queue, Worker } from "bullmq";
import {
  artifactPrefix,
  captureEnabled,
  Database,
  redisConnection,
  renderQueue,
  sha256,
  storageFromEnvironment,
  z,
  type JobRecord,
  type ObjectStore,
} from "@handwriting/backend";

import { discardCapture, processCapture } from "./capture.js";
import { readIsolated, runIsolated } from "./isolated.js";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const renderer = process.env.HANDWRITING_RENDERER
  ? resolve(process.env.HANDWRITING_RENDERER)
  : join(root, "engine/renderer/target/release/renderer");
const python = process.env.HANDWRITING_PYTHON ?? "python3";
const font = join(root, "fixtures/demo/fonts/Kalam-Regular.ttf");
const fontSha256 =
  "57cecb63d4608019371954274ae1d8c397764debd5b19d4a33c1efa4dc923c0b";
const maxBytes = 32 * 1024 * 1024;
const maxPages = 50;
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");

const diagnosticsSchema = z.object({
  renderer: z.string().regex(/^renderer\/\d+\.\d+\.\d+$/),
  font_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  warnings: z.array(z.object({ character: z.string().max(2) })).max(100_000),
  style_sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

function attemptDirectory(attempt: string) {
  return join(tmpdir(), "handwriting-render-" + attempt);
}

const previewsSchema = z.object({
  version: z.literal(1),
  pdfSha256: z.string(),
  pages: z
    .array(
      z.object({
        number: z.number().int().min(1),
        file: z.string().regex(/^page-\d{1,3}\.png$/),
        widthPx: z.literal(910),
        heightPx: z.literal(1287),
      }),
    )
    .min(1)
    .max(maxPages),
});

class InvalidRender extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function command(
  work: string,
  binary: string,
  args: string[],
  signal: AbortSignal,
) {
  const result = await exec(
    "prlimit",
    [
      "--as=805306368",
      "--cpu=20",
      "--fsize=33554432",
      "--nofile=64",
      "--",
      binary,
      ...args,
    ],
    {
      cwd: work,
      env: { PATH: process.env.PATH, LANG: "C.UTF-8", HOME: work },
      maxBuffer: 65536,
      timeout: 30_000,
      killSignal: "SIGKILL",
      signal,
    },
  );
  return result.stdout;
}

async function limitedRead(path: string, maximum: number) {
  if ((await stat(path)).size > maximum)
    throw new InvalidRender("resource_limit");
  return readFile(path);
}

async function render(
  work: string,
  job: JobRecord,
  db: Database,
  store: ObjectStore,
  attempt: string,
  signal: AbortSignal,
) {
  const doc = await db.document(job.owner, job.document_id);
  if (!doc) throw new InvalidRender("invalid_document");
  await writeFile(join(work, "document.json"), JSON.stringify(doc.document), {
    mode: 0o600,
  });
  await writeFile(join(work, "style.json"), JSON.stringify(job.style), {
    mode: 0o600,
  });
  const fontIdentity = job.font?.sha256 ?? fontSha256;
  const readOutput = job.font
    ? (name: string, maximum: number) => readIsolated(work, name, maximum)
    : (name: string, maximum: number) => limitedRead(join(work, name), maximum);
  if (job.font) {
    if (!captureEnabled())
      throw new InvalidRender("capture_runtime_unavailable");
    const bytes = await store.readBytes(job.font.key, 8 * 1024 * 1024);
    if (sha256(bytes) !== fontIdentity) throw new InvalidRender("invalid_font");
    await writeFile(join(work, "input.ttf"), bytes, { mode: 0o600 });
  }
  try {
    const args = [
      "document.json",
      "style.json",
      job.font ? "input.ttf" : font,
      "export.pdf",
      "layout.json",
    ];
    if (job.font) await runIsolated(work, "render", args, signal);
    else await command(work, renderer, ["render", ...args], signal);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 2
    ) {
      throw new InvalidRender("invalid_render_input");
    }
    throw error;
  }
  const layout = diagnosticsSchema.safeParse(
    JSON.parse((await readOutput("layout.json", maxBytes)).toString()),
  );
  if (!layout.success || layout.data.font_sha256 !== fontIdentity)
    throw new InvalidRender("invalid_artifact");
  const pageCount = Number(
    (job.font
      ? await runIsolated(work, "pdf-pages", ["export.pdf"], signal)
      : await command(work, "qpdf", ["--show-npages", "export.pdf"], signal)
    ).trim(),
  );
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > maxPages)
    throw new InvalidRender("resource_limit");
  if (job.font) await runIsolated(work, "pdf-check", ["export.pdf"], signal);
  else await command(work, "qpdf", ["--check", "export.pdf"], signal);
  const pdf = await readOutput("export.pdf", maxBytes);
  if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-")))
    throw new InvalidRender("invalid_artifact");
  const pdfSha256 = sha256(pdf);
  if (job.font)
    await runIsolated(work, "preview", ["export.pdf", "preview"], signal);
  else
    await command(
      work,
      python,
      [join(root, "scripts/render_preview.py"), "export.pdf", "preview"],
      signal,
    );
  const parsed = previewsSchema.safeParse(
    JSON.parse((await readOutput("preview/manifest.json", 100_000)).toString()),
  );
  if (
    !parsed.success ||
    parsed.data.pdfSha256 !== pdfSha256 ||
    parsed.data.pages.length !== pageCount
  ) {
    throw new InvalidRender("invalid_artifact");
  }
  const prefix = artifactPrefix(job.id, attempt);
  signal.throwIfAborted();
  await store.write(`${prefix}/document.pdf`, pdf, "application/pdf", signal);
  for (const [index, page] of parsed.data.pages.entries()) {
    signal.throwIfAborted();
    const expectedFile = `page-${String(page.number).padStart(String(pageCount).length, "0")}.png`;
    if (page.number !== index + 1 || page.file !== expectedFile)
      throw new InvalidRender("invalid_artifact");
    const png = await readOutput("preview/" + page.file, 8 * 1024 * 1024);
    if (
      !png.subarray(0, 8).equals(pngHeader) ||
      png.length < 24 ||
      png.readUInt32BE(16) !== page.widthPx ||
      png.readUInt32BE(20) !== page.heightPx
    ) {
      throw new InvalidRender("invalid_artifact");
    }
    await store.write(
      `${prefix}/preview/${page.number}.png`,
      png,
      "image/png",
      signal,
    );
  }
  return {
    prefix,
    pageCount,
    pdfSha256,
    documentRevision: doc.revision,
    fontSha256: layout.data.font_sha256,
    rendererVersion: layout.data.renderer,
    styleSha256: layout.data.style_sha256,
    missingGlyphs: layout.data.warnings.map(({ character }) => character),
  };
}

async function discard(
  db: Database,
  store: ObjectStore,
  job: string,
  attempt: string,
) {
  const disposition = await db.disposition(job, attempt);
  if (disposition === "active") return;
  await rm(attemptDirectory(attempt), { force: true, recursive: true });
  if (disposition === "abandoned")
    await store.deleteAttempt(artifactPrefix(job, attempt));
  await db.clearAttempt(attempt);
}

export async function startRendererWorker() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Configure DATABASE_URL");
  if (sha256(await readFile(font)) !== fontSha256)
    throw new Error("Bundled demo font hash mismatch");
  const store = storageFromEnvironment();
  const db = new Database(connectionString);
  try {
    await db.migrate();
  } catch (error) {
    store.close();
    await db.close();
    throw error;
  }
  const connection = redisConnection();
  const queue = new Queue(renderQueue, { connection });
  queue.on("error", () => console.error("Render queue unavailable"));
  const worker = new Worker(
    renderQueue,
    async (task) => {
      if (task.name === "capture") {
        if (!captureEnabled()) throw new Error("capture_runtime_unavailable");
        return processCapture(
          db,
          store,
          task.id!,
          task.attemptsMade + 1 < (task.opts.attempts ?? 1),
        );
      }
      const job = await db.claim(task.id!);
      const attempt = job?.attempt;
      if (!job || !attempt) return;
      const work = attemptDirectory(attempt);
      let checking = false;
      const controller = new AbortController();
      const monitor = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          const current = await db.job(job.owner, job.id);
          if (current?.attempt !== attempt) controller.abort();
        } catch {
          // Transient database errors leave the bounded process and final write fence in effect.
        } finally {
          checking = false;
        }
      }, 250);
      try {
        await mkdir(work, { mode: 0o700 });
        const artifacts = await render(
          work,
          job,
          db,
          store,
          attempt,
          AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
        );
        await db.finish(job.id, attempt, artifacts);
      } catch (error) {
        const retry =
          !(error instanceof InvalidRender) &&
          task.attemptsMade + 1 < (task.opts.attempts ?? 1);
        await db.fail(
          job.id,
          attempt,
          retry,
          error instanceof InvalidRender ? error.code : "render_failed",
        );
        if (retry && !controller.signal.aborted)
          throw new Error("render_failed");
      } finally {
        clearInterval(monitor);
        await discard(db, store, job.id, attempt).catch(() =>
          console.error("Render object cleanup pending"),
        );
      }
    },
    { connection, concurrency: 1, stalledInterval: 5_000 },
  );
  worker.on("error", () => console.error("Render worker unavailable"));
  worker.on("failed", (task) => {
    if (!task?.id) return;
    const id = task.id;
    void task
      .getState()
      .then((state) => {
        if (state === "failed")
          return task.name === "capture"
            ? db.failProfileTerminal(id)
            : db.failTerminal(id);
      })
      .catch(() => console.error("Render terminal-state update pending"));
  });
  let maintenance: Promise<void> | undefined;
  let nextCleanup = 0;
  const timer = setInterval(() => {
    if (maintenance) return;
    maintenance = (async () => {
      const renders = (await db.pending()).map((id) => ({
        id,
        name: "render",
      }));
      const captures = captureEnabled()
        ? (await db.pendingProfiles()).map((id) => ({ id, name: "capture" }))
        : [];
      for (const { id: jobId, name } of [...renders, ...captures]) {
        const state = await queue.getJobState(jobId);
        if (state === "failed" || state === "completed") {
          if (name === "capture") await db.failProfileTerminal(jobId);
          else await db.failTerminal(jobId);
        } else if (state === "unknown") {
          await queue.add(
            name,
            {},
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 500 },
              removeOnComplete: { age: 3600 },
              removeOnFail: { age: 3600 },
            },
          );
        }
      }
      if (Date.now() >= nextCleanup) {
        nextCleanup = Date.now() + 60_000;
        if (captureEnabled()) {
          for (const id of await db.expiredUploads()) {
            await store.deleteAttempt(`profiles/${id}`);
            await db.clearExpiredUpload(id);
          }
          for (const { id, profile_id } of await db.expiredProfileAttempts())
            await discardCapture(db, store, profile_id, id);
        }
        for (const { id, job_id } of await db.expiredAttempts()) {
          await discard(db, store, job_id, id);
        }
      }
    })()
      .catch(() => console.error("Render queue maintenance pending"))
      .finally(() => {
        maintenance = undefined;
      });
  }, 500);
  return async () => {
    clearInterval(timer);
    await maintenance;
    await worker.close();
    await queue.close();
    store.close();
    await db.close();
  };
}
