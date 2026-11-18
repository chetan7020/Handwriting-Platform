import { it, expect } from "vitest";
import { documentSchema } from "./index.js";
it("accepts a versioned canonical text document", () => {
  expect(
    documentSchema.parse({
      version: 1,
      blocks: [{ type: "paragraph", text: "Hello\nWorld" }],
    }).blocks[0].text,
  ).toBe("Hello\nWorld");
});
it("rejects unsupported versions, oversized text and unknown fields", () => {
  for (const value of [
    { version: 2, blocks: [] },
    { version: 1, blocks: [{ type: "paragraph", text: "a".repeat(100001) }] },
    { version: 1, blocks: [], ownerId: "unsafe" },
  ])
    expect(documentSchema.safeParse(value).success).toBe(false);
});
