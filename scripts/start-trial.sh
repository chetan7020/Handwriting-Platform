#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ ! -f .nvmrc || ! -f infrastructure/capture/Dockerfile ]]; then
  echo 'Run this script from the Handwriting-Platform repository root.' >&2
  exit 2
fi
for tool in node npm docker python3.12 cargo qpdf pdftoppm; do
  command -v "$tool" >/dev/null || { echo "Missing prerequisite: $tool" >&2; exit 2; }
done
docker info >/dev/null
node scripts/init-local-env.mjs
docker compose up -d --wait postgres redis
trial=${HANDWRITING_TRIAL_DIR:-"$PWD/artifacts/windows-trial"}
mkdir -p "$trial/objects"
trial="$(realpath "$trial")"
if [[ ${HANDWRITING_TRIAL_REUSE_BUILD:-0} != 1 ]]; then
  npm ci --no-audit --no-fund
  python3.12 -m venv services/font-generator/.venv
  services/font-generator/.venv/bin/pip install -r services/font-generator/requirements-dev.txt
  services/font-generator/.venv/bin/pip install --no-build-isolation -e services/font-generator
  cargo build --release --locked --manifest-path engine/renderer/Cargo.toml
  docker build --secret id=proxy_ca,src=infrastructure/minio/.local/proxy-ca.crt \
    -f infrastructure/capture/Dockerfile -t handwriting-capture:local .
  npm run build
fi
if [[ ! -f "$trial/template/template.pdf" ]]; then
  services/font-generator/.venv/bin/python -m font_generator template "$trial/template"
fi
emulator=${HANDWRITING_TRIAL_S3RVER:-"$trial/s3/node_modules/.bin/s3rver"}
if [[ ! -x "$emulator" ]]; then
  npm install --prefix "$trial/s3" --no-audit --no-fund s3rver@3.7.1
fi
export HANDWRITING_TRIAL_DIR="$trial" HANDWRITING_TRIAL_S3RVER="$emulator"
exec node --input-type=module - <<'JS'
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

process.loadEnvFile(".env");
const dir = process.env.HANDWRITING_TRIAL_DIR;
const web = Number(process.env.HANDWRITING_TRIAL_PORT ?? 44125);
if (!Number.isInteger(web) || web < 1025 || web > 65534) throw new Error("Invalid trial port");
const api = web - 1;
const s3 = web + 1;
const tokenPath = dir + "/access-token.txt";
try {
  writeFileSync(tokenPath, randomBytes(32).toString("base64url") + "\n", { flag: "wx", mode: 0o600 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
const token = readFileSync(tokenPath, "utf8").trim();
const env = {
  ...process.env, PORT: String(api), HANDWRITING_M4: "1", HANDWRITING_CAPTURE: "1",
  DATABASE_URL: `postgresql://handwriting:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}@127.0.0.1:5432/handwriting`,
  HANDWRITING_LOCAL_TOKENS: JSON.stringify({ "windows-local-trial": token }),
  HANDWRITING_TEMPLATE_PDF: dir + "/template/template.pdf",
  HANDWRITING_S3_ENDPOINT: `http://127.0.0.1:${s3}`, HANDWRITING_S3_BUCKET: "handwriting-windows-trial",
  MINIO_ROOT_USER: "S3RVER", MINIO_ROOT_PASSWORD: "S3RVER",
  HANDWRITING_WEB_API: `http://127.0.0.1:${api}`,
};
const children = [];
let stopping = false;
function stop(status) {
  if (stopping) return;
  stopping = true;
  process.exitCode = status;
  for (const child of children) child.kill();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop(0));
function start(name, binary, args) {
  const log = `${dir}/${name}.log`;
  const fd = openSync(log, "a", 0o600);
  try {
    const child = spawn(binary, args, { env, stdio: ["ignore", fd, fd] });
    children.push(child);
    child.once("error", () => { console.error(`Unable to start ${name}. See ${log}`); stop(1); });
    child.once("exit", () => { if (!stopping) { console.error(`${name} stopped. See ${log}`); stop(1); } });
  } finally { closeSync(fd); }
}
start("storage", process.env.HANDWRITING_TRIAL_S3RVER, ["--address", "127.0.0.1", "--port", String(s3),
  "--directory", dir + "/objects", "--configure-bucket", env.HANDWRITING_S3_BUCKET, "--silent"]);
start("api", process.execPath, ["apps/api/dist/main.js"]);
start("worker", process.execPath, ["apps/worker/dist/main.js"]);
start("web", process.execPath, ["node_modules/vite/bin/vite.js", "preview", "apps/web", "--config",
  "apps/web/vite.config.ts", "--host", "127.0.0.1", "--port", String(web), "--strictPort"]);
const url = `http://127.0.0.1:${web}`;
let ready = false;
for (let attempt = 0; attempt < 90 && !stopping; attempt++) {
  try {
    const status = await fetch(url + "/v1/readiness", {
      headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(1000),
    });
    if (status.ok && (await status.json()).ready) { ready = true; break; }
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 500));
}
if (ready) {
  console.log(`Open ${url} in your Windows browser.`);
  console.log(`Copy the local access token from ${tokenPath}`);
  console.log("Keep this terminal open. Ctrl+C stops the trial processes.");
} else if (!stopping) {
  console.error(`The app did not become ready. Check logs in ${dir}.`);
  stop(1);
}
JS
