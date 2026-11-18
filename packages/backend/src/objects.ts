import { Readable } from "node:stream";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export class ObjectStore {
  constructor(
    private readonly client: S3Client,
    readonly bucket: string,
  ) {}

  async available() {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }), {
      abortSignal: AbortSignal.timeout(1500),
    });
    return true;
  }

  async write(
    key: string,
    body: Buffer,
    contentType: string,
    signal: AbortSignal,
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
      { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) },
    );
  }

  async read(key: string) {
    return this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      {
        abortSignal: AbortSignal.timeout(15_000),
      },
    );
  }

  async readBytes(key: string, limit: number) {
    const object = await this.read(key);
    if (!(object.Body instanceof Readable))
      throw new Error("Object unavailable");
    const stream = object.Body;
    try {
      if (object.ContentLength !== undefined && object.ContentLength > limit)
        throw new Error("Object exceeds read limit");
      const parts: Buffer[] = [];
      let size = 0;
      for await (const data of stream) {
        const chunk = Buffer.from(data);
        size += chunk.length;
        if (size > limit) throw new Error("Object exceeds read limit");
        parts.push(chunk);
      }
      return Buffer.concat(parts, size);
    } finally {
      stream.destroy();
    }
  }

  async *keys() {
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          ContinuationToken: token,
        }),
        { abortSignal: AbortSignal.timeout(15_000) },
      );
      for (const item of page.Contents ?? []) if (item.Key) yield item.Key;
      token = page.NextContinuationToken;
    } while (token);
  }

  async deleteAttempt(prefix: string) {
    let token: string | undefined;
    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix + "/",
          ContinuationToken: token,
        }),
        { abortSignal: AbortSignal.timeout(15_000) },
      );
      const keys = (listed.Contents ?? []).flatMap(({ Key }) =>
        Key ? [{ Key }] : [],
      );
      if (keys.length) {
        const deleted = await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: keys },
          }),
          { abortSignal: AbortSignal.timeout(15_000) },
        );
        if (deleted.Errors?.length) throw new Error("Object cleanup failed");
      }
      token = listed.NextContinuationToken;
    } while (token);
  }

  close() {
    this.client.destroy();
  }
}

export function storageFromEnvironment() {
  const endpoint = process.env.HANDWRITING_S3_ENDPOINT;
  const bucket = process.env.HANDWRITING_S3_BUCKET;
  const accessKeyId = process.env.MINIO_ROOT_USER;
  const secretAccessKey = process.env.MINIO_ROOT_PASSWORD;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Configure the local S3 endpoint, bucket and development credentials",
    );
  }
  const url = new URL(endpoint);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.protocol !== "http:" ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "The M4 development object-store endpoint must use loopback HTTP",
    );
  }
  return new ObjectStore(
    new S3Client({
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
      region: "us-east-1",
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
    bucket,
  );
}
