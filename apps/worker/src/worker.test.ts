import { it, expect } from "vitest";
import { processJob } from "./worker.js";
it("M0 worker processes a bootstrap health job", async () => {
  await expect(processJob("health", {})).resolves.toEqual({
    status: "ok",
    service: "worker",
    milestone: "M0",
  });
});
it("rejects future job types rather than pretending to render", async () => {
  await expect(processJob("render", {})).rejects.toThrow(
    "Unsupported job type",
  );
});
