import { expect, it, vi } from "vitest";
import { evaluateReadiness } from "./readiness.js";

it("reports all required checks without exposing lower-level errors", async () => {
  const pass = async () => true;
  expect(
    await evaluateReadiness({ database: pass, storage: pass, worker: pass }),
  ).toEqual({
    ready: true,
    checks: { database: "ready", storage: "ready", worker: "ready" },
  });
  expect(
    await evaluateReadiness({
      database: pass,
      storage: async () => {
        throw new Error("private bucket");
      },
      worker: async () => false,
    }),
  ).toEqual({
    ready: false,
    checks: {
      database: "ready",
      storage: "unavailable",
      worker: "unavailable",
    },
  });
});

it("limits the time spent waiting for an unresponsive dependency", async () => {
  vi.useFakeTimers();
  try {
    const result = evaluateReadiness(
      {
        database: () => new Promise(() => {}),
        storage: async () => true,
        worker: async () => true,
      },
      100,
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toMatchObject({
      ready: false,
      checks: { database: "unavailable" },
    });
  } finally {
    vi.useRealTimers();
  }
});
