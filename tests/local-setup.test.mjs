import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareBuildCA } from "../scripts/prepare-build-ca.mjs";

test("build setup uses system trust when no proxy CA is configured", () => {
  const root = mkdtempSync(join(tmpdir(), "handwriting-ca-"));
  try {
    const target = prepareBuildCA({ projectRoot: root });
    assert.equal(readFileSync(target, "utf8"), "");
    assert.equal(
      target,
      join(root, "infrastructure/minio/.local/proxy-ca.crt"),
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("build setup copies an explicit CA unchanged", () => {
  const root = mkdtempSync(join(tmpdir(), "handwriting-ca-"));
  try {
    const source = join(root, "source-ca.pem");
    const certificate = "synthetic test certificate\n";
    writeFileSync(source, certificate);
    const target = prepareBuildCA({ projectRoot: root, source });
    assert.equal(readFileSync(target, "utf8"), certificate);
    assert.equal(readFileSync(source, "utf8"), certificate);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("build setup rejects an unreadable configured CA", () => {
  const root = mkdtempSync(join(tmpdir(), "handwriting-ca-"));
  try {
    assert.throws(() =>
      prepareBuildCA({ projectRoot: root, source: join(root, "missing.pem") }),
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});
