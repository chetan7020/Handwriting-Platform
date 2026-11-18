import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  profilePrefix,
  sha256,
  z,
  type Database,
  type ObjectStore,
  type FontReference,
} from "@handwriting/backend";
import { readIsolated, runIsolated } from "./isolated.js";

const warnings = z
  .array(z.enum(["missing", "ink-at-cell-edge", "too-complex"]))
  .max(3);
const reportSchema = z.object({
  version: z.literal(1),
  coverage: z.number().int().min(0).max(76),
  total: z.literal(76),
  cells: z
    .array(
      z.object({
        character: z.string().length(1),
        confidence: z.enum(["clear", "review", "missing"]),
        warnings,
      }),
    )
    .length(76),
  corrections: z
    .array(
      z.object({
        character: z.string().length(1),
        applied: z.boolean(),
        warnings,
      }),
    )
    .max(76),
});
const workPath = (attempt: string) =>
  join(tmpdir(), "handwriting-capture-" + attempt);

export async function discardCapture(
  db: Database,
  store: ObjectStore,
  id: string,
  attempt: string,
) {
  const disposition = await db.profileDisposition(id, attempt);
  if (disposition === "active") return;
  await rm(workPath(attempt), { recursive: true, force: true });
  if (disposition === "abandoned")
    await store.deleteAttempt(profilePrefix(id, attempt));
  await db.clearProfileAttempt(attempt);
}

export async function processCapture(
  db: Database,
  store: ObjectStore,
  id: string,
  canRetry: boolean,
) {
  const captured = await db.claimProfile(id);
  const attempt = captured?.attempt;
  if (!captured || !attempt) return;
  const work = workPath(attempt);
  const signal = AbortSignal.timeout(120_000);
  let operation = "prepare";
  try {
    await mkdir(work, { mode: 0o700 });
    const source = await store.readBytes(
      `profiles/${id}/source`,
      20 * 1024 * 1024,
    );
    await writeFile(join(work, "source.img"), source, { mode: 0o600 });
    const args = ["source.img", "profile.json"];
    if (captured.previous_id && captured.characters) {
      const base = await db.profile(captured.owner, captured.previous_id);
      if (!base?.profile_key) throw new Error("Correction base unavailable");
      const input = await store.readBytes(base.profile_key, 8 * 1024 * 1024);
      await writeFile(join(work, "base.json"), input, { mode: 0o600 });
      args.push("--base", "base.json", "--characters=" + captured.characters);
    }
    operation = "capture";
    await runIsolated(work, "capture", args, signal);
    operation = "publish";
    const profile = await readIsolated(work, "profile.json", 8 * 1024 * 1024);
    const report = reportSchema.parse(JSON.parse(profile.toString("utf8")));
    const characters = new Set(report.cells.map((cell) => cell.character));
    const clear = report.cells.filter((cell) => cell.confidence === "clear");
    if (characters.size !== 76 || clear.length !== report.coverage)
      throw new Error("Invalid capture report");
    const prefix = profilePrefix(id, attempt);
    const profileKey = prefix + "/profile.json";
    let font: FontReference | null = null;
    if (clear.some((cell) => cell.character === "?")) {
      await runIsolated(
        work,
        "build",
        ["profile.json", "font.ttf", "--name", "Private Handwriting"],
        signal,
      );
      const bytes = await readIsolated(work, "font.ttf", 8 * 1024 * 1024);
      if (bytes.subarray(0, 4).readUInt32BE() !== 0x00010000)
        throw new Error("Invalid font format");
      font = { id, key: prefix + "/font.ttf", sha256: sha256(bytes) };
      await store.write(font.key, bytes, "font/ttf", signal);
    }
    await store.write(profileKey, profile, "application/json", signal);
    await db.publishProfile(id, attempt, report, profileKey, font);
  } catch (error) {
    const invalid =
      operation === "capture" &&
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 2;
    await db.failProfile(
      id,
      attempt,
      !invalid && canRetry,
      invalid ? "recapture_required" : "capture_failed",
    );
    if (!invalid && canRetry) throw new Error("capture_failed");
  } finally {
    await discardCapture(db, store, id, attempt).catch(() =>
      console.error("Capture cleanup pending"),
    );
  }
}
