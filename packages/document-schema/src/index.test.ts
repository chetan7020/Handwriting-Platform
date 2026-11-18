import { it, expect } from "vitest";
import { documentSchema } from "./index.js";
it("accepts a versioned canonical text document", () => {
  expect(
    documentSchema.parse({
      version: 1,
      blocks: [{ type: "paragraph", text: "Hello\nWorld" }],
    }).blocks[0],
  ).toEqual({ type: "paragraph", text: "Hello\nWorld" });
});
it("rejects unsupported versions, oversized text and unknown fields", () => {
  for (const value of [
    { version: 2, blocks: [] },
    { version: 1, blocks: [{ type: "paragraph", text: "a".repeat(100001) }] },
    { version: 1, blocks: [], ownerId: "unsafe" },
  ])
    expect(documentSchema.safeParse(value).success).toBe(false);
});

it("canonicalizes line endings and accepts explicit page breaks", () => {
  expect(
    documentSchema.parse({
      version: 1,
      blocks: [
        { type: "paragraph", text: "  A\r\n\r\tB" },
        { type: "page-break" },
      ],
    }),
  ).toEqual({
    version: 1,
    blocks: [{ type: "paragraph", text: "  A\n\n\tB" }, { type: "page-break" }],
  });
  expect(
    documentSchema.safeParse({
      version: 1,
      blocks: [{ type: "page-break", text: "hidden" }],
    }).success,
  ).toBe(false);
});
