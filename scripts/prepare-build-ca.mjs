import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Keep the optional CA inside the MinIO build context. It is mounted as a
// BuildKit secret, never copied into an image layer or a tracked source file.
export function prepareBuildCA({ projectRoot, source }) {
  const certificate = source ? readFileSync(source, "utf8") : "";
  const target = join(projectRoot, "infrastructure/minio/.local/proxy-ca.crt");
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, certificate, { mode: 0o600 });
  return target;
}
