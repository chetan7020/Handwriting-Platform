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
