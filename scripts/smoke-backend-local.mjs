/** Loopback integration harness using local PostgreSQL/Redis and an optional disposable S3 emulator. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { Pool } from "pg";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

process.loadEnvFile(".env");
assert.ok(process.env.POSTGRES_PASSWORD, "initialize local PostgreSQL first");
const emulator = process.env.HANDWRITING_S3RVER;
const token = () => randomBytes(32).toString("base64url");
const alice = token();
const bob = token();
const api = "http://127.0.0.1:44121";
const directory = await mkdtemp(join(tmpdir(), "handwriting-m4-smoke-"));
const renderer = resolve(
  process.env.HANDWRITING_RENDERER ?? "engine/renderer/target/release/renderer",
);
const env = {
  ...process.env,
  HANDWRITING_M4: "1",
  ...(process.env.HANDWRITING_SYNTHETIC_CAPTURE && {
    HANDWRITING_CAPTURE: "1",
  }),
  PORT: "44121",
  DATABASE_URL:
    process.env.DATABASE_URL ??
    `postgresql://handwriting:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}@127.0.0.1:5432/handwriting`,
  HANDWRITING_LOCAL_TOKENS: JSON.stringify({
    [`smoke-${randomUUID()}`]: alice,
    [`smoke-${randomUUID()}`]: bob,
  }),
  HANDWRITING_TEST_ALICE: alice,
  HANDWRITING_TEST_BOB: bob,
  HANDWRITING_API_URL: api,
  ...(emulator && {
    HANDWRITING_S3_ENDPOINT: "http://127.0.0.1:44991",
    HANDWRITING_S3_BUCKET: "handwriting-m4-test",
    MINIO_ROOT_USER: "S3RVER",
    MINIO_ROOT_PASSWORD: "S3RVER",
  }),
};
const children = [];
function start(binary, args, options = {}) {
  const child = spawn(binary, args, { env, stdio: "inherit", ...options });
  children.push(child);
  return child;
}
async function poll(read, complete, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (complete(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  assert.fail("local integration condition timed out");
}
async function request(method, path, data, headers = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      authorization: `Bearer ${alice}`,
      ...(data && { "content-type": "application/json" }),
      ...headers,
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: globalThis.AbortSignal.timeout(5000),
  });
  return { status: response.status, body: await response.json() };
}
async function submit(title) {
  const doc = await request("POST", "/v1/documents", {
    title,
    document: { version: 1, blocks: [{ type: "paragraph", text: title }] },
  });
  assert.equal(doc.status, 201);
  const job = await request(
    "POST",
    "/v1/render-jobs",
    {
      documentId: doc.body.id,
      style: { version: 1 },
    },
    { "idempotency-key": randomUUID() },
  );
  assert.equal(job.status, 202);
  return job.body.id;
}
const state = (id) =>
  request("GET", `/v1/jobs/${id}`).then((result) => result.body.state);
const waitForState = (id, target, timeout) =>
  poll(
    () => state(id),
    (current) => current === target,
    timeout,
  );
const waitForMarker = (name) =>
  poll(
    () =>
      access(join(directory, name)).then(
        () => true,
        () => false,
      ),
    Boolean,
  );

const pool = new Pool({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
const s3 = new S3Client({
  endpoint: env.HANDWRITING_S3_ENDPOINT,
  credentials: {
    accessKeyId: env.MINIO_ROOT_USER,
    secretAccessKey: env.MINIO_ROOT_PASSWORD,
  },
  forcePathStyle: true,
  region: "us-east-1",
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
let logs = "";
try {
  if (emulator) {
    const s3Data = join(directory, "s3");
    await mkdir(s3Data);
    start(emulator, [
      "--address",
      "127.0.0.1",
      "--port",
      "44991",
      "--directory",
      s3Data,
      "--configure-bucket",
      env.HANDWRITING_S3_BUCKET,
      "--silent",
    ]);
  }
  const apiProcess = start(process.execPath, ["apps/api/dist/main.js"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [apiProcess.stdout, apiProcess.stderr])
    stream.on("data", (chunk) => {
      logs += chunk.toString();
    });
  await poll(
    () => fetch(api + "/health").catch(() => undefined),
    (result) => result?.ok,
  );
  const wrapped = join(directory, "renderer");
  await writeFile(
    wrapped,
    `#!/usr/bin/env python3
import os, pathlib, sys, time
document = pathlib.Path(sys.argv[2]).read_text()
for case in ("retry-first", "cancel-running", "crash-recovery"):
    if case not in document:
        continue
    try:
        (pathlib.Path(${JSON.stringify(directory)}) / case).touch(exist_ok=False)
    except FileExistsError:
        break
    if case == "retry-first":
        sys.exit(75)
    time.sleep(8)
os.execv(${JSON.stringify(renderer)}, [${JSON.stringify(renderer)}, *sys.argv[1:]])
`,
    { mode: 0o700 },
  );
  const startWorker = () =>
    start(process.execPath, ["apps/worker/dist/main.js"], {
      env: { ...env, HANDWRITING_RENDERER: wrapped },
    });
  const readyWithoutWorker = await request("GET", "/v1/readiness");
  assert.equal(readyWithoutWorker.status, 503);
  assert.equal(readyWithoutWorker.body.checks.worker, "unavailable");
  const noToken = await fetch(api + "/v1/readiness");
  assert.equal(noToken.status, 401);
  let worker = startWorker();
  const readyWithWorker = await poll(
    () => request("GET", "/v1/readiness"),
    (result) => result.status === 200,
  );
  assert.deepEqual(readyWithWorker.body.checks, {
    database: "ready",
    storage: "ready",
    worker: "ready",
  });
  console.log("PASS: private readiness reflects worker availability");
  const [code] = await once(
    start(process.execPath, ["scripts/verify-backend.mjs"]),
    "exit",
  );
  assert.equal(code, 0);
  assert.ok(!logs.includes("synthetic-secret-log-marker"));

  if (env.HANDWRITING_SYNTHETIC_CAPTURE) {
    const [profileCode] = await once(
      start(process.execPath, ["scripts/verify-profiles.mjs"]),
      "exit",
    );
    assert.equal(profileCode, 0);
  }

  if (env.HANDWRITING_WEB_BROWSER === "1") {
    const [webCode] = await once(
      start(process.execPath, ["scripts/verify-web.mjs"]),
      "exit",
    );
    assert.equal(webCode, 0);
  }

  const retry = await submit("retry-first");
  await waitForMarker("retry-first");
  await waitForState(retry, "succeeded");
  console.log("PASS: transient subprocess failure retried");

  const cancel = await submit("cancel-running");
  await waitForMarker("cancel-running");
  assert.equal(await state(cancel), "running");
  const cancelled = await request("DELETE", `/v1/jobs/${cancel}`);
  assert.equal(cancelled.body.state, "cancelled");
  const cancelledResult = await request("GET", `/v1/jobs/${cancel}/pdf`);
  assert.equal(cancelledResult.status, 404);
  console.log("PASS: running job cancelled without a downloadable artifact");

  const crash = await submit("crash-recovery");
  await waitForMarker("crash-recovery");
  assert.equal(await state(crash), "running");
  const attempt = (
    await pool.query("SELECT attempt FROM m4_render_jobs WHERE id=$1", [crash])
  ).rows[0].attempt;
  const object = {
    Bucket: env.HANDWRITING_S3_BUCKET,
    Key: `renders/${crash}/${attempt}/document.pdf`,
  };
  await s3.send(
    new PutObjectCommand({
      ...object,
      Body: Buffer.from("synthetic partial write"),
    }),
  );
  const closed = once(worker, "exit");
  worker.kill("SIGKILL");
  await closed;
  worker = startWorker();
  await waitForState(crash, "succeeded", 50_000);
  assert.equal(await state(cancel), "cancelled");
  console.log("PASS: BullMQ recovered a job after the worker was killed");
  const stop = once(worker, "exit");
  worker.kill("SIGTERM");
  await stop;
  await pool.query(
    "UPDATE m4_render_attempts SET expires_at=now() WHERE id=$1 AND job_id=$2",
    [attempt, crash],
  );
  startWorker();
  await poll(
    () => pool.query("SELECT 1 FROM m4_render_attempts WHERE id=$1", [attempt]),
    (result) => result.rowCount === 0,
  );
  await assert.rejects(
    s3.send(new GetObjectCommand(object)),
    (error) => error.name === "NoSuchKey",
  );
  assert.equal(
    await access(join(tmpdir(), "handwriting-render-" + attempt)).then(
      () => true,
      () => false,
    ),
    false,
  );
  const preserved = await fetch(api + `/v1/jobs/${crash}/pdf`, {
    headers: { authorization: `Bearer ${alice}` },
  });
  assert.equal(preserved.status, 200);
  await preserved.arrayBuffer();
  console.log(
    "PASS: recovered attempt cleaned staged object and scratch while preserving the committed export",
  );
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await Promise.all(
    children.map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const closed = once(child, "exit");
      child.kill();
      await closed;
    }),
  );
  s3.destroy();
  await pool.end();
  await rm(directory, { recursive: true, force: true });
}
