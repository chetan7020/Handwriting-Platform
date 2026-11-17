import { prepareBuildCA } from "./prepare-build-ca.mjs";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
// Local-only credentials; exclusive creation preserves existing user configuration.
try {
  writeFileSync(
    ".env",
    `POSTGRES_PASSWORD=${randomBytes(24).toString("hex")}\nMINIO_ROOT_USER=handwriting-local\nMINIO_ROOT_PASSWORD=${randomBytes(24).toString("hex")}\n`,
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created local .env; do not commit it.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Preserved existing .env.");
}

prepareBuildCA({
  projectRoot: process.cwd(),
  source: process.env.CODEX_PROXY_CERT,
});
