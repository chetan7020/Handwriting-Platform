import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
test("M0-001: all TypeScript apps and shared contracts belong to the workspace", () => {
  const root = json("package.json");
  assert.deepEqual(root.workspaces, ["apps/*", "packages/*"]);
  for (const name of ["web", "api", "worker"]) {
    const app = json(`apps/${name}/package.json`);
    for (const script of ["test", "build", "dev"])
      assert.ok(app.scripts[script]);
  }
  for (const name of ["document-schema", "style-schema"])
    assert.ok(json(`packages/${name}/package.json`).name);
});
test("M0-002: native toolchains have runnable test scaffolds", () => {
  for (const path of [
    "engine/renderer/Cargo.toml",
    "engine/renderer/tests/cli.rs",
    "services/font-generator/pyproject.toml",
    "services/font-generator/tests/test_cli.py",
  ])
    assert.ok(existsSync(path), path);
});
test("M0-003: local infrastructure is health checked and loopback bound", () => {
  const compose = readFileSync("compose.yaml", "utf8");
  for (const service of ["postgres:", "redis:", "minio:"])
    assert.ok(compose.includes(service));
  assert.equal((compose.match(/healthcheck:/g) || []).length, 3);
  assert.equal((compose.match(/127\.0\.0\.1:/g) || []).length, 4);
  assert.ok(!compose.includes("latest"));
});
test("M0-004: CI, PDF decision plan, and reproducible setup evidence are documented", () => {
  assert.ok(existsSync(".github/workflows/ci.yml"));
  assert.ok(existsSync("docs/decisions/0001-pdf-backend-spike.md"));
  const setup = readFileSync("docs/development/setup.md", "utf8");
  for (const required of [
    "Node.js",
    "Rust",
    "Python",
    "Docker",
    "Observed results",
    "M0-AC-01",
  ])
    assert.ok(setup.includes(required), required);
});
