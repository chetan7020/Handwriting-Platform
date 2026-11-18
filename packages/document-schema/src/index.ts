import { z } from "zod";
/** Bootstrap contract only: paragraph strings preserve newlines without normalization. */
export const documentSchema = z
  .object({
    version: z.literal(1),
    blocks: z
      .array(
        z
          .object({
            type: z.literal("paragraph"),
            text: z.string().max(100_000),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict()
  .refine(
    (value) =>
      value.blocks.reduce((total, block) => total + block.text.length, 0) <=
      100_000,
    "Document exceeds 100000 characters",
  );
export type CanonicalDocument = z.infer<typeof documentSchema>;
