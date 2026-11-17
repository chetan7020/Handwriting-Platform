import { it, expect } from "vitest";
import { styleSchema } from "./index.js";
it("provides explicit A4 physical units and deterministic defaults", () => {
  expect(styleSchema.parse({ version: 1 })).toEqual({
    version: 1,
    paper: "A4",
    ruling: "plain",
    marginMm: 20,
    fontSizePt: 12,
    lineHeight: 1.5,
    inkColor: "#182536",
    variation: 0,
    seed: 0,
  });
});
it("rejects invalid units, bounds, color, seed and unknown fields", () => {
  for (const patch of [
    { marginMm: -1 },
    { marginMm: 106 },
    { fontSizePt: 0 },
    { lineHeight: 0 },
    { variation: 1.1 },
    { inkColor: "red" },
    { seed: -1 },
    { unit: "px" },
  ])
    expect(styleSchema.safeParse({ version: 1, ...patch }).success).toBe(false);
});
