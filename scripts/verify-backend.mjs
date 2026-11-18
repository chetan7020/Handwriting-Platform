/** Integration for DOC-001, JOB-001 and SEC-001 against the local HTTP/worker stack. */
import { ReadableStream } from "node:stream/web";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

const base = process.env.HANDWRITING_API_URL ?? "http://127.0.0.1:3000";
const alice = process.env.HANDWRITING_TEST_ALICE;
const bob = process.env.HANDWRITING_TEST_BOB;
assert.ok(alice && bob, "configure the two local test bearer tokens");

async function call(method, path, token, status, body, headers = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  assert.equal(
    response.status,
    status,
    `${method} ${path}: ${await response
      .clone()
      .text()
      .then((t) => t.slice(0, 200))}`,
  );
  return response;
}
const json = async (...args) => (await call(...args)).json();
const docInput = {
  title: "Synthetic note",
  document: {
    version: 1,
    blocks: [
      { type: "paragraph", text: "First synthetic page." },
      { type: "page-break" },
      { type: "paragraph", text: "Second synthetic page." },
    ],
  },
};
await call("POST", "/v1/documents", null, 401, docInput);
const denied = await fetch(base + "/v1/documents", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{malformed-private-body",
});
assert.equal(denied.status, 401);
assert.equal(denied.headers.get("cache-control"), "no-store");
assert.equal(denied.headers.get("x-content-type-options"), "nosniff");
assert.deepEqual(await denied.json(), { code: "unauthorized" });

await call("POST", "/v1/documents", alice, 400, {
  ...docInput,
  ownerId: "bob",
});
const invalid = await fetch(base + "/v1/documents/text", {
  method: "POST",
  headers: {
    authorization: `Bearer ${alice}`,
    "content-type": "text/plain",
    "x-document-title": "Synthetic",
  },
  body: Buffer.from([0xc0, 0xaf]),
});
assert.equal(invalid.status, 400);
assert.equal((await invalid.json()).code, "unsupported_encoding");
const textUpload = await fetch(base + "/v1/documents/text", {
  method: "POST",
  headers: {
    authorization: `Bearer ${alice}`,
    "content-type": "text/plain",
    "x-document-title": "Synthetic",
  },
  body: "Line one\r\nLine two",
});
assert.equal(textUpload.status, 201);
assert.equal(
  (await textUpload.json()).document.blocks[0].text,
  "Line one\nLine two",
);
const malformed = await fetch(base + "/v1/documents", {
  method: "POST",
  headers: {
    authorization: `Bearer ${alice}`,
    "content-type": "application/json",
  },
  body: '{"synthetic-secret-log-marker":}',
});
assert.equal(malformed.status, 400);
assert.deepEqual(await malformed.json(), { code: "invalid_input" });
const oversized = await fetch(base + "/v1/documents", {
  method: "POST",
  headers: {
    authorization: `Bearer ${alice}`,
    "content-type": "application/json",
  },
  duplex: "half",
  body: new ReadableStream({
    start(controller) {
      const chunk = new Uint8Array(100_000).fill(97);
      for (let i = 0; i < 11; i++) controller.enqueue(chunk);
      controller.close();
    },
  }),
});
assert.equal(oversized.status, 413);
assert.deepEqual(await oversized.json(), { code: "too_large" });
const doc = await json("POST", "/v1/documents", alice, 201, docInput);
await call("GET", `/v1/documents/${doc.id}`, bob, 404);
await call("GET", `/v1/documents/${doc.id}`, alice, 200);
await call("POST", `/v1/documents/${doc.id}/revisions`, bob, 404, docInput);
const updated = await json(
  "POST",
  `/v1/documents/${doc.id}/revisions`,
  alice,
  201,
  {
    title: "Revised note",
    document: {
      version: 1,
      blocks: [{ type: "paragraph", text: "Changed page." }],
    },
  },
);
assert.equal(updated.previousId, doc.id);
assert.notEqual(updated.id, doc.id);
assert.notEqual(updated.revision, doc.revision);
const idempotency = { "idempotency-key": randomUUID() };
const input = { documentId: doc.id, style: { version: 1 } };
await call("POST", "/v1/render-jobs", bob, 404, input, idempotency);
const jobs = await Promise.all(
  Array.from({ length: 4 }, () =>
    json("POST", "/v1/render-jobs", alice, 202, input, idempotency),
  ),
);
const id = jobs[0].id;
assert.ok(jobs.every((job) => job.id === id));
await call(
  "POST",
  "/v1/render-jobs",
  alice,
  409,
  { ...input, style: { version: 1, seed: 1 } },
  idempotency,
);
await call("GET", `/v1/jobs/${id}`, bob, 404);
await call("DELETE", `/v1/jobs/${id}`, bob, 404);

let job;
for (let i = 0; i < 80; i++) {
  job = await json("GET", `/v1/jobs/${id}`, alice, 200);
  if (["succeeded", "failed", "cancelled"].includes(job.state)) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
assert.equal(job?.state, "succeeded", JSON.stringify(job));
assert.equal(job.pageCount, 2);
assert.match(job.pdfSha256, /^[0-9a-f]{64}$/);
assert.match(job.rendererVersion, /^renderer\/\d+\.\d+\.\d+$/);
assert.equal(job.documentRevision, doc.revision);
assert.match(job.styleSha256, /^[0-9a-f]{64}$/);
await call("GET", `/v1/jobs/${id}/pdf`, bob, 404);
await call("GET", `/v1/jobs/${id}/preview/1`, bob, 404);
await call("GET", `/v1/jobs/${id}/preview/3`, alice, 404);
const pdf = await call("GET", `/v1/jobs/${id}/pdf`, alice, 200);
assert.equal(pdf.headers.get("content-type"), "application/pdf");
assert.match(
  pdf.headers.get("content-disposition"),
  /attachment; filename="handwriting\.pdf"/,
);
const pdfBytes = Buffer.from(await pdf.arrayBuffer());
assert.equal(pdfBytes.subarray(0, 5).toString(), "%PDF-");
assert.equal(
  createHash("sha256").update(pdfBytes).digest("hex"),
  job.pdfSha256,
);
const image = await call("GET", `/v1/jobs/${id}/preview/2`, alice, 200);
assert.equal(image.headers.get("content-type"), "image/png");
assert.equal(
  Buffer.from(await image.arrayBuffer())
    .subarray(0, 8)
    .toString("hex"),
  "89504e470d0a1a0a",
);
console.log(
  "PASS: authenticated document, concurrent idempotency, tenant isolation, render, PDF and two previews",
);
