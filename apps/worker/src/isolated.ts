import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const image = "handwriting-capture:local";
const commands = {
  template: ["python", "-m", "font_generator", "template"],
  capture: ["python", "-m", "font_generator", "capture"],
  build: ["python", "-m", "font_generator", "build"],
  render: ["renderer", "render"],
  preview: ["python", "/opt/capture/render_preview.py"],
  "pdf-check": ["qpdf", "--check"],
  "pdf-pages": ["qpdf", "--show-npages"],
} as const;

export async function runIsolated(
  directory: string,
  operation: keyof typeof commands,
  args: string[],
  signal: AbortSignal,
) {
  if (!Object.hasOwn(commands, operation))
    throw new Error("Unknown isolated operation");
  const work = await realpath(directory);
  if (/[\r\n,]/.test(work)) throw new Error("Invalid sandbox workspace");
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  if (!uid || gid === undefined)
    throw new Error("Isolation requires a non-root Linux worker");
  const name = "handwriting-sandbox-" + randomUUID();
  try {
    return (
      await exec(
        "docker",
        [
          "run",
          "--rm",
          "--pull=never",
          "--name",
          name,
          "--network=none",
          "--read-only",
          "--cap-drop=ALL",
          "--security-opt=no-new-privileges",
          "--user",
          `${uid}:${gid}`,
          "--pids-limit=32",
          "--cpus=1",
          "--memory=768m",
          "--memory-swap=768m",
          "--ulimit",
          "fsize=33554432:33554432",
          "--ulimit",
          "nofile=64:64",
          "--tmpfs",
          "/tmp:rw,noexec,nosuid,nodev,size=32m",
          "--mount",
          `type=bind,src=${work},dst=/work`,
          "--workdir",
          "/work",
          image,
          ...commands[operation],
          ...args,
        ],
        { timeout: 45_000, maxBuffer: 65_536, killSignal: "SIGKILL", signal },
      )
    ).stdout;
  } catch (error) {
    await exec("docker", ["rm", "-f", name], { timeout: 5000 }).catch(() => {});
    throw error;
  }
}

export async function readIsolated(
  directory: string,
  file: string,
  maximum: number,
) {
  if (
    isAbsolute(file) ||
    !file
      .split("/")
      .every((part) => /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?$/.test(part))
  ) {
    throw new Error("Unexpected sandbox output path");
  }
  const root = await realpath(directory);
  const path = join(root, file);
  if ((await realpath(path)) !== path)
    throw new Error("Unexpected sandbox symlink");
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > maximum) {
      throw new Error("Unexpected sandbox output size or type");
    }
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const chunk = await handle.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!chunk.bytesRead) throw new Error("Truncated sandbox output");
      offset += chunk.bytesRead;
    }
    return bytes;
  } finally {
    await handle.close();
  }
}
