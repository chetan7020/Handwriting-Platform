/** Offline backup and restore for a quiesced local Compose workspace. */
import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { sha256, storageFromEnvironment, z } from "@handwriting/backend";

const [operation, path] = process.argv.slice(2);
const dumpLimit = 64 * 1024 * 1024;
const itemLimit = 32 * 1024 * 1024;
const itemCount = 5_000;
const totalLimit = 2 * 1024 * 1024 * 1024;
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const keyPattern = new RegExp(
  `^(?:profiles/${uuid}/(?:source|versions/${uuid}/(?:profile\\.json|font\\.ttf))|renders/${uuid}/${uuid}/(?:document\\.pdf|preview/[1-9][0-9]{0,2}\\.png))$`,
);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const manifestSchema = z.strictObject({
  version: z.literal(1),
  database: z.strictObject({
    size: z.number().int().min(1).max(dumpLimit),
    sha256: hash,
  }),
  objects: z
    .array(
      z.strictObject({
        key: z.string().regex(keyPattern),
        size: z.number().int().min(1).max(itemLimit),
        sha256: hash,
      }),
    )
    .max(itemCount),
});

function pg(command, database, args, input) {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      command,
      "-U",
      "handwriting",
      "--dbname",
      database,
      ...args,
    ],
    {
      input,
      timeout: 120_000,
      maxBuffer: dumpLimit,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}

function sql(database, query) {
  return pg("psql", database, [
    "-X",
    "-At",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    query,
  ])
    .toString()
    .trim();
}

function ensureOffline(database) {
  if (
    sql(
      database,
      "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()",
    ) !== "0"
  ) {
    throw new Error(
      "Close all connections to the application database before continuing",
    );
  }
}

const metadata = (data) => ({ size: data.length, sha256: sha256(data) });
const objectFile = (directory, index) => join(directory, `object-${index}.bin`);

async function readRegular(path, limit) {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new Error("Invalid archive file");
    const data = await handle.readFile();
    if (data.length > limit || data.length !== stat.size)
      throw new Error("Archive file changed during the read");
    return data;
  } finally {
    await handle.close();
  }
}

function compare(data, expected) {
  if (data.length !== expected.size || sha256(data) !== expected.sha256) {
    throw new Error("Archive checksum mismatch");
  }
  return data;
}

function mime(key, data) {
  if (key.endsWith(".pdf")) return "application/pdf";
  if (key.endsWith(".ttf")) return "font/ttf";
  if (key.endsWith(".json")) return "application/json";
  if (
    key.endsWith(".png") ||
    data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
  )
    return "image/png";
  if (data.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  return "application/octet-stream";
}

async function backup(database, store, directory) {
  ensureOffline(database);
  const pending = sql(
    database,
    `SELECT count(*) FROM (
    SELECT state FROM m4_render_jobs WHERE state IN ('queued','running')
    UNION ALL SELECT state FROM m4_capture_profiles WHERE state IN ('queued','running')
  ) AS outstanding`,
  );
  if (pending !== "0")
    throw new Error("Drain queued and running jobs before taking a backup");
  const dump = pg("pg_dump", database, [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "-t",
    "m4_*",
    "-t",
    "m6_*",
  ]);
  await mkdir(directory, { mode: 0o700 });
  await writeFile(join(directory, "database.dump"), dump, {
    mode: 0o600,
    flag: "wx",
  });
  const objects = [];
  let total = dump.length;
  for await (const key of store.keys()) {
    if (objects.length >= itemCount || !keyPattern.test(key))
      throw new Error("Bucket contains unexpected keys or too many objects");
    const data = await store.readBytes(key, itemLimit);
    total += data.length;
    if (!data.length || total > totalLimit)
      throw new Error("Backup exceeds archive limits");
    await writeFile(objectFile(directory, objects.length), data, {
      mode: 0o600,
      flag: "wx",
    });
    objects.push({ key, ...metadata(data) });
  }
  ensureOffline(database);
  const manifest = { version: 1, database: metadata(dump), objects };
  await writeFile(
    join(directory, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    {
      mode: 0o600,
      flag: "wx",
    },
  );
  return objects.length;
}

async function restore(database, store, directory) {
  const manifest = manifestSchema.parse(
    JSON.parse(
      await readRegular(join(directory, "manifest.json"), 4 * 1024 * 1024),
    ),
  );
  if (
    new Set(manifest.objects.map((item) => item.key)).size !==
      manifest.objects.length ||
    manifest.objects.reduce(
      (total, item) => total + item.size,
      manifest.database.size,
    ) > totalLimit
  ) {
    throw new Error("Archive contains duplicate keys or exceeds size limits");
  }
  const dump = compare(
    await readRegular(join(directory, "database.dump"), dumpLimit),
    manifest.database,
  );
  for (const [index, object] of manifest.objects.entries()) {
    compare(await readRegular(objectFile(directory, index), itemLimit), object);
  }
  ensureOffline(database);
  if (
    sql(
      database,
      "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','S','f')",
    ) !== "0"
  ) {
    throw new Error("Restore requires an empty target database");
  }
  for await (const key of store.keys()) {
    if (key) throw new Error("Restore requires an empty target bucket");
  }
  for (const [index, object] of manifest.objects.entries()) {
    const data = compare(
      await readRegular(objectFile(directory, index), itemLimit),
      object,
    );
    await store.write(
      object.key,
      data,
      mime(object.key, data),
      globalThis.AbortSignal.timeout(20_000),
    );
  }
  pg(
    "pg_restore",
    database,
    [
      "--single-transaction",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
    ],
    dump,
  );
  return manifest.objects.length;
}

let store;
try {
  if (
    !["backup", "restore"].includes(operation) ||
    !path ||
    process.argv.length !== 4
  ) {
    throw new Error(
      "Usage: node scripts/local-recovery.mjs backup|restore ARCHIVE",
    );
  }
  if (operation === "restore" && !process.env.HANDWRITING_BACKUP_DATABASE) {
    throw new Error(
      "Set HANDWRITING_BACKUP_DATABASE to the empty restore database",
    );
  }
  try {
    process.loadEnvFile(".env");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const database = process.env.HANDWRITING_BACKUP_DATABASE ?? "handwriting";
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(database))
    throw new Error("Invalid database name");
  store = storageFromEnvironment();
  const run = operation === "backup" ? backup : restore;
  const count = await run(database, store, resolve(path));
  console.log(`${operation} complete, ${count} private objects`);
} catch (error) {
  const known =
    /^(Close all|Drain queued|Bucket contains|Backup exceeds|Archive |Invalid |Restore requires|Set HANDWRITING|Usage:)/;
  console.error(
    known.test(error.message)
      ? error.message
      : "Recovery operation failed. Inspect local configuration and keep partial targets isolated.",
  );
  process.exitCode = 1;
} finally {
  store?.close();
}
