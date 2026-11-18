import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";

const base = process.env.HANDWRITING_API_URL;
const owner = process.env.HANDWRITING_TEST_ALICE;
const other = process.env.HANDWRITING_TEST_BOB;
const capture = await readFile(process.env.HANDWRITING_SYNTHETIC_CAPTURE);
async function call(
  path,
  { method = "GET", actor = owner, body, headers = {}, status = 200 } = {},
) {
  const response = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${actor}`, ...headers },
    body,
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  assert.equal(
    response.status,
    status,
    `${path} ${await response
      .clone()
      .text()
      .then((s) => s.slice(0, 120))}`,
  );
  return response;
}
const json = async (path, options) => (await call(path, options)).json();
async function wait(path, terminal) {
  for (let i = 0; i < 240; i++) {
    const value = await json(path);
    if (terminal.includes(value.state)) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Worker did not complete");
}
const template = await call("/v1/capture-template");
assert.match(template.headers.get("content-type"), /application\/pdf/);
const captureHeaders = {
  "content-type": "image/png",
  "x-profile-name": "Synthetic capture",
};
await call("/v1/profiles", {
  method: "POST",
  headers: captureHeaders,
  body: Buffer.from("bad png"),
  status: 400,
});
const initial = await json("/v1/profiles", {
  method: "POST",
  headers: captureHeaders,
  body: capture,
  status: 202,
});
assert.equal(initial.state, "queued");
await call(`/v1/profiles/${initial.id}`, { actor: other, status: 404 });
const ready = await wait(`/v1/profiles/${initial.id}`, [
  "ready",
  "needs_correction",
  "failed",
]);
assert.equal(ready.state, "ready");
assert.equal(ready.report.coverage, 76);
assert.equal(ready.report.cells.length, 76);
assert.ok(!("paths" in ready.report.cells[0]));
const correction = {
  method: "POST",
  headers: { ...captureHeaders, "x-capture-characters": "A" },
  body: capture,
};
await call(`/v1/profiles/${ready.id}/revisions`, {
  ...correction,
  actor: other,
  status: 404,
});
const next = await json(`/v1/profiles/${ready.id}/revisions`, {
  ...correction,
  status: 202,
});
const version = await wait(`/v1/profiles/${next.id}`, [
  "ready",
  "needs_correction",
  "failed",
]);
assert.equal(version.state, "ready");
assert.equal(version.previousId, ready.id);
assert.ok(
  (await json("/v1/profiles")).some((profile) => profile.id === version.id),
);

const jsonHeaders = { "content-type": "application/json" };
const docInput = JSON.stringify({
  title: "Synthetic sample",
  document: { version: 1, blocks: [{ type: "paragraph", text: "Hello!" }] },
});
const otherDoc = await json("/v1/documents", {
  method: "POST",
  actor: other,
  headers: jsonHeaders,
  body: docInput,
  status: 201,
});
const doc = await json("/v1/documents", {
  method: "POST",
  headers: jsonHeaders,
  body: docInput,
  status: 201,
});
const submit = (doc, actor, status) =>
  json("/v1/render-jobs", {
    method: "POST",
    actor,
    status,
    headers: { ...jsonHeaders, "idempotency-key": randomUUID() },
    body: JSON.stringify({
      documentId: doc.id,
      profileId: version.id,
      style: { version: 1 },
    }),
  });
await submit(otherDoc, other, 404);
const started = await submit(doc, owner, 202);
const rendered = await wait(`/v1/jobs/${started.id}`, ["succeeded", "failed"]);
assert.equal(rendered.state, "succeeded", JSON.stringify(rendered));
assert.equal(rendered.fontSha256, version.fontSha256);
assert.equal(rendered.pageCount, 1);
const pdf = await call(`/v1/jobs/${started.id}/pdf`);
assert.equal(
  Buffer.from(await pdf.arrayBuffer())
    .subarray(0, 5)
    .toString(),
  "%PDF-",
);
console.log(
  "PASS: private capture, owner isolation, immutable correction, isolated custom-font rendering",
);
