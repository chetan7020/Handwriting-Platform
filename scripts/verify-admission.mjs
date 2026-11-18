import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { Pool } from "pg";
import { Database, QueueCapacityError } from "@handwriting/backend";

process.loadEnvFile(".env");
const url =
  process.env.DATABASE_URL ??
  `postgresql://handwriting:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}@127.0.0.1:5432/handwriting`;
const db = new Database(url);
const inspection = new Pool({ connectionString: url });
const alice = "m6-" + randomUUID();
const bob = "m6-" + randomUUID();
try {
  await db.migrate();
  const document = await db.createDocument(alice, "Synthetic quota test", {
    version: 1,
    blocks: [],
  });
  const style = { version: 1 };
  const jobs = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      db.submit(alice, document, "job-" + i, style),
    ),
  );
  assert.equal(jobs.filter((job) => job.status === "fulfilled").length, 8);
  for (const job of jobs)
    if (job.status === "rejected")
      assert.ok(job.reason instanceof QueueCapacityError);
  const accepted = jobs.findIndex((job) => job.status === "fulfilled");
  const repeated = await db.submit(alice, document, "job-" + accepted, style);
  assert.equal(repeated.id, jobs[accepted].value.id);

  const ids = Array.from({ length: 4 }, () => randomUUID());
  const uploads = await Promise.allSettled(
    ids.map((id) => db.reserveCapture(id, alice, "Synthetic", null, null)),
  );
  assert.equal(
    uploads.filter((upload) => upload.status === "fulfilled").length,
    3,
  );
  const reserved =
    ids[uploads.findIndex((value) => value.status === "fulfilled")];
  const queued = await db.activateCapture(alice, reserved);
  assert.equal(queued.state, "queued");
  await assert.rejects(
    db.reserveCapture(randomUUID(), alice, "Synthetic", null, null),
    QueueCapacityError,
  );
  const independent = randomUUID();
  await db.reserveCapture(independent, bob, "Synthetic", null, null);
  assert.equal(await db.activateCapture(alice, independent), undefined);
  await inspection.query(
    "UPDATE m6_capture_uploads SET expires_at=now() WHERE id=$1 AND owner=$2",
    [independent, bob],
  );
  assert.equal(await db.activateCapture(bob, independent), undefined);
  assert.ok((await db.expiredUploads()).includes(independent));
  console.log(
    "PASS: durable queue caps, quota-safe retry, private reservations and expiration",
  );
} finally {
  for (const table of [
    "m6_capture_uploads",
    "m4_capture_profiles",
    "m4_render_jobs",
    "m4_documents",
  ]) {
    await inspection.query(`DELETE FROM ${table} WHERE owner IN ($1,$2)`, [
      alice,
      bob,
    ]);
  }
  await inspection.end();
  await db.close();
}
