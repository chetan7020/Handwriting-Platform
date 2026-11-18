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
    paperColor: "#ffffff",
    marginLine: false,
    pageNumbers: false,
    letterSpacingPt: 0,
    wordSpacingPt: 0,
    paragraphSpacingPt: 0,
    stylisticAlternates: false,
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

it("canonicalizes case and validates physical spacing and paper options", () => {
  expect(
    styleSchema.parse({
      version: 1,
      inkColor: "#ABCBCA",
      paperColor: "#FFFDF7",
      ruling: "ruled",
      marginLine: true,
      pageNumbers: true,
      letterSpacingPt: 2,
      wordSpacingPt: 6,
      paragraphSpacingPt: 24,
    }),
  ).toMatchObject({
    inkColor: "#abcbca",
    paperColor: "#fffdf7",
    letterSpacingPt: 2,
  });
  for (const patch of [
    { letterSpacingPt: -0.1 },
    { letterSpacingPt: 2.1 },
    { wordSpacingPt: 6.1 },
    { paragraphSpacingPt: 24.1 },
    { paperColor: "#000000" },
    { pageNumbers: "yes" },
  ]) {
    expect(styleSchema.safeParse({ version: 1, ...patch }).success).toBe(false);
  }
});

it("accepts only an explicit boolean alternate selection", () => {
  expect(
    styleSchema.parse({ version: 1, stylisticAlternates: true }),
  ).toMatchObject({
    stylisticAlternates: true,
  });
  expect(
    styleSchema.safeParse({ version: 1, stylisticAlternates: "random" })
      .success,
  ).toBe(false);
});
