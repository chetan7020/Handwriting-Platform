import { z } from "zod";
/** Margins use millimetres, spacing and font size use points, and line height is a multiplier. */
export const styleSchema = z
  .object({
    version: z.literal(1),
    paper: z.literal("A4").default("A4"),
    ruling: z.enum(["plain", "ruled"]).default("plain"),
    marginMm: z.number().min(5).max(50).default(20),
    fontSizePt: z.number().min(6).max(72).default(12),
    lineHeight: z.number().min(1).max(3).default(1.5),
    inkColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .transform((color) => color.toLowerCase())
      .default("#182536"),
    paperColor: z
      .string()
      .toLowerCase()
      .pipe(z.enum(["#ffffff", "#fffdf7"]))
      .default("#ffffff"),
    marginLine: z.boolean().default(false),
    pageNumbers: z.boolean().default(false),
    letterSpacingPt: z.number().min(0).max(2).default(0),
    wordSpacingPt: z.number().min(0).max(6).default(0),
    paragraphSpacingPt: z.number().min(0).max(24).default(0),
    stylisticAlternates: z.boolean().default(false),
    variation: z.number().min(0).max(1).default(0),
    seed: z.number().int().min(0).max(4_294_967_295).default(0),
  })
  .strict();
export type Style = z.infer<typeof styleSchema>;
