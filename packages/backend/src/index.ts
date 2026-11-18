import { Queue } from "bullmq";
import { evaluateReadiness } from "./readiness.js";
import type { Database as Postgres } from "./database.js";
import type { ObjectStore as Storage } from "./objects.js";
export {
  artifactPrefix,
  profilePrefix,
  Database,
  QueueCapacityError,
  sha256,
} from "./database.js";
export type {
  DocumentRecord,
  JobRecord,
  ProfileRecord,
  FontReference,
} from "./database.js";
export { ObjectStore, storageFromEnvironment } from "./objects.js";
export { documentSchema } from "@handwriting/document-schema";
export { styleSchema } from "@handwriting/style-schema";
export type { CanonicalDocument } from "@handwriting/document-schema";
export type { Style } from "@handwriting/style-schema";
export { z } from "zod";

export const renderQueue = "handwriting-render-v1";
export const redisConnection = () => ({
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
});

export const captureEnabled = () => process.env.HANDWRITING_CAPTURE === "1";

export class Readiness {
  private readonly queue = new Queue(renderQueue, {
    connection: {
      ...redisConnection(),
      connectTimeout: 1200,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
    },
  });
  private pending?: ReturnType<typeof evaluateReadiness>;

  constructor(
    private readonly database: Postgres,
    private readonly storage: Storage,
  ) {
    this.queue.on("error", () => {});
  }

  check() {
    this.pending ??= evaluateReadiness({
      database: () => this.database.available(),
      storage: () => this.storage.available(),
      worker: async () => (await this.queue.getWorkersCount()) > 0,
    }).finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  close() {
    return this.queue.close();
  }
}
