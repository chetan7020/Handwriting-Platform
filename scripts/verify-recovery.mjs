import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { S3Client } from "@aws-sdk/client-s3";
import {
  artifactPrefix,
  profilePrefix,
  Database,
  ObjectStore,
  sha256,
  styleSchema,
} from "@handwriting/backend";

const emulator = process.env.HANDWRITING_S3RVER;
assert.ok(emulator, "Set HANDWRITING_S3RVER to the local S3 test executable");
process.loadEnvFile(".env");
const captureFixture =
  process.env.HANDWRITING_RECOVERY_CAPTURE_FIXTURE ??
  "artifacts/m3-final/test_generated_font_renders_th0";
const [image, font, outlines] = await Promise.all(
  ["synthetic.png", "synthetic.ttf", "capture.json"].map((name) =>
    readFile(join(captureFixture, name)),
  ),
);
const pdf = await readFile(
  process.env.HANDWRITING_RECOVERY_PDF ?? "artifacts/web-final/demo-export.pdf",
);
const directory = await mkdtemp(join(tmpdir(), "handwriting-recovery-"));
const s3Directory = join(directory, "objects");
await mkdir(s3Directory);
const endpoint = "http://127.0.0.1:44992";
const child = spawn(
  emulator,
  [
    "--address",
    "127.0.0.1",
    "--port",
    "44992",
    "--directory",
    s3Directory,
    "--configure-bucket",
    "m6-source",
    "--configure-bucket",
    "m6-target",
    "--silent",
  ],
  { stdio: "inherit" },
);
const credentials = { accessKeyId: "S3RVER", secretAccessKey: "S3RVER" };
const source = new ObjectStore(
  new S3Client({
    endpoint,
    credentials,
    region: "us-east-1",
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  }),
  "m6-source",
);
const target = new ObjectStore(
  new S3Client({
    endpoint,
    credentials,
    region: "us-east-1",
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  }),
  "m6-target",
);
const db = (name) =>
  new Database(
    `postgresql://handwriting:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}@127.0.0.1:5432/${name}`,
  );
const pg = (command, ...args) =>
  execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      command,
      "-U",
      "handwriting",
      ...args,
    ],
    { timeout: 15000, stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .trim();
const created = [];
const databaseName = () => "m6_smoke_" + randomUUID().replaceAll("-", "");
const sourceDb = databaseName();
const targetDb = databaseName();
const archive = join(directory, "archive");
const owner = "synthetic-" + randomUUID();
const text = "Synthetic M6 recovery note.";
function run(operation, database, bucket) {
  return spawnSync(
    process.execPath,
    ["scripts/local-recovery.mjs", operation, archive],
    {
      env: {
        ...process.env,
        HANDWRITING_BACKUP_DATABASE: database,
        HANDWRITING_S3_ENDPOINT: endpoint,
        HANDWRITING_S3_BUCKET: bucket,
        MINIO_ROOT_USER: "S3RVER",
        MINIO_ROOT_PASSWORD: "S3RVER",
      },
      encoding: "utf8",
      timeout: 120_000,
    },
  );
}
const emptyTarget = () =>
  pg(
    "psql",
    "-d",
    targetDb,
    "-Atc",
    "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
  );
try {
  let reachable = false;
  for (let i = 0; i < 30; i++) {
    reachable = await fetch(endpoint).then(
      () => true,
      () => false,
    );
    if (reachable) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(reachable);
  for (const name of [sourceDb, targetDb]) {
    pg("createdb", "-T", "template0", name);
    created.push(name);
  }
  const database = db(sourceDb);
  let id, key, profileKey, fontKey, profileId;
  try {
    await database.migrate();
    const doc = await database.createDocument(owner, "Recovery", {
      version: 1,
      blocks: [{ type: "paragraph", text }],
    });
    id = doc.id;
    assert.match(
      run("backup", sourceDb, "m6-source").stderr,
      /Close all connections/,
    );
    const job = await database.submit(
      owner,
      doc,
      "synthetic",
      styleSchema.parse({ version: 1 }),
    );
    const running = await database.claim(job.id);
    const prefix = artifactPrefix(job.id, running.attempt);
    key = prefix + "/document.pdf";
    await source.write(
      key,
      pdf,
      "application/pdf",
      globalThis.AbortSignal.timeout(5000),
    );
    await database.finish(job.id, running.attempt, {
      prefix,
      pdfSha256: sha256(pdf),
      pageCount: 3,
    });
    await database.clearAttempt(running.attempt);
    profileId = randomUUID();
    await database.reserveCapture(
      profileId,
      owner,
      "Synthetic recovery profile",
      null,
      null,
    );
    await source.write(
      `profiles/${profileId}/source`,
      image,
      "image/png",
      globalThis.AbortSignal.timeout(5000),
    );
    await database.activateCapture(owner, profileId);
    const profile = await database.claimProfile(profileId);
    const version = profilePrefix(profileId, profile.attempt);
    profileKey = version + "/profile.json";
    fontKey = version + "/font.ttf";
    await source.write(
      profileKey,
      outlines,
      "application/json",
      globalThis.AbortSignal.timeout(5000),
    );
    await source.write(
      fontKey,
      font,
      "font/ttf",
      globalThis.AbortSignal.timeout(5000),
    );
    const { coverage, total, cells, corrections } = JSON.parse(outlines);
    await database.publishProfile(
      profileId,
      profile.attempt,
      {
        coverage,
        total,
        corrections,
        cells: cells.map(({ character, confidence, warnings }) => ({
          character,
          confidence,
          warnings,
        })),
      },
      profileKey,
      { id: profileId, key: fontKey, sha256: sha256(font) },
    );
    await database.clearProfileAttempt(profile.attempt);
  } finally {
    await database.close();
  }
  const saved = run("backup", sourceDb, "m6-source");
  assert.equal(saved.status, 0, saved.stderr);
  assert.match(saved.stdout, /4 private objects/);
  const object = join(archive, "object-0.bin");
  const original = await readFile(object);
  await writeFile(object, Buffer.alloc(original.length, 1));
  const corrupt = run("restore", targetDb, "m6-target");
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /checksum mismatch/);
  assert.equal(emptyTarget(), "0");
  assert.deepEqual(await target.keys().next(), {
    done: true,
    value: undefined,
  });
  await writeFile(object, original);
  const restored = run("restore", targetDb, "m6-target");
  assert.equal(restored.status, 0, restored.stderr);

  const recoveredDb = db(targetDb);
  try {
    assert.equal(
      (await recoveredDb.document(owner, id)).document.blocks[0].text,
      text,
    );
    assert.equal(await recoveredDb.document("another-owner", id), undefined);
    assert.equal(sha256(await target.readBytes(key, 64_000)), sha256(pdf));
    assert.equal(
      (await recoveredDb.profile(owner, profileId)).font_sha256,
      sha256(font),
    );
    assert.equal(
      await recoveredDb.profile("another-owner", profileId),
      undefined,
    );
    for (const [name, expected] of [
      [`profiles/${profileId}/source`, image],
      [profileKey, outlines],
      [fontKey, font],
    ]) {
      assert.equal(
        sha256(await target.readBytes(name, 20 * 1024 * 1024)),
        sha256(expected),
      );
    }
  } finally {
    await recoveredDb.close();
  }
  assert.match(
    run("restore", targetDb, "m6-target").stderr,
    /empty target database/,
  );
  console.log(
    "PASS: live PostgreSQL and S3-compatible backup/restore, ownership, byte hashes, tamper rejection and overwrite refusal",
  );
} finally {
  source.close();
  target.close();
  for (const name of created.reverse()) pg("dropdb", name);
  if (child.exitCode === null && child.signalCode === null) {
    const closed = once(child, "exit");
    child.kill();
    await closed;
  }
  await rm(directory, { recursive: true, force: true });
}
