import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Queue, QueueEvents } from "bullmq";
import { randomUUID } from "node:crypto";
const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
assert.equal(
  compose(
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    "handwriting",
    "-d",
    "handwriting",
    "-Atc",
    "SELECT 1",
  ).trim(),
  "1",
);
assert.equal(
  compose("exec", "-T", "redis", "redis-cli", "ping").trim(),
  "PONG",
);
const response = await fetch("http://127.0.0.1:9000/minio/health/ready");
assert.equal(response.status, 200);
const connection = { host: "127.0.0.1", port: 6379 };
const queue = new Queue("bootstrap", { connection });
const events = new QueueEvents("bootstrap", { connection });
try {
  await events.waitUntilReady();
  const job = await queue.add(
    "health",
    {},
    { jobId: randomUUID(), removeOnComplete: true, removeOnFail: true },
  );
  assert.deepEqual(await job.waitUntilFinished(events, 15000), {
    status: "ok",
    service: "worker",
    milestone: "M0",
  });
  console.log(
    "PASS: PostgreSQL SELECT, Redis PING, MinIO readiness, BullMQ worker round trip",
  );
} finally {
  await events.close();
  await queue.close();
}
