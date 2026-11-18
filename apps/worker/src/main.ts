import { Worker } from "bullmq";
import { startRendererWorker } from "./render.js";
import { processJob } from "./worker.js";
const closeRenderer =
  process.env.HANDWRITING_M4 === "1" ? await startRendererWorker() : undefined;
const worker = new Worker(
  "bootstrap",
  (job) => processJob(job.name, job.data),
  {
    connection: {
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
    },
    concurrency: 1,
  },
);
worker.on("error", (error) => console.error(error.message));
worker.on("failed", (job, error) =>
  console.error(`Job ${job?.id} failed: ${error.message}`),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    void Promise.all([worker.close(), closeRenderer?.()]);
  });
await worker.waitUntilReady();
console.log("M0 worker ready on bootstrap queue");
