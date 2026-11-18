import assert from "node:assert/strict";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readIsolated, runIsolated } from "../apps/worker/dist/isolated.js";

const root = await mkdtemp(join(tmpdir(), "capture-runtime-test-"));
try {
  await runIsolated(
    root,
    "template",
    ["sheet"],
    globalThis.AbortSignal.timeout(20_000),
  );
  const geometry = JSON.parse(
    (await readIsolated(root, "sheet/template.json", 100_000)).toString(),
  );
  assert.equal(geometry.cells.length, 76);
  await runIsolated(
    root,
    "capture",
    ["sheet/template.png", "blank.json"],
    globalThis.AbortSignal.timeout(20_000),
  );
  assert.equal(
    JSON.parse((await readIsolated(root, "blank.json", 100_000)).toString())
      .coverage,
    0,
  );
  await symlink("/etc/passwd", join(root, "linked.json"));
  await assert.rejects(readIsolated(root, "linked.json", 100_000));
  await assert.rejects(readIsolated(root, "../other.json", 100_000));
  await assert.rejects(
    runIsolated(root, "shell", [], globalThis.AbortSignal.timeout(5000)),
  );
  console.log(
    "PASS: isolated A4 template and capture, bounded files, refused escaping paths and unknown operation",
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
