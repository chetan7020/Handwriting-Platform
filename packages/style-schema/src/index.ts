import { z } from "zod";
/** Physical dimensions use millimetres and points. M1 must validate font-specific layout. */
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
      .default("#182536"),
    variation: z.number().min(0).max(1).default(0),
    seed: z.number().int().min(0).max(4_294_967_295).default(0),
  })
  .strict();
export type Style = z.infer<typeof styleSchema>;
