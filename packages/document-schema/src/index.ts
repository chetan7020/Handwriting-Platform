import { z } from "zod";

const paragraph = z
  .object({
    type: z.literal("paragraph"),
    text: z.string().max(100_000),
  })
  .strict();

const pageBreak = z.object({ type: z.literal("page-break") }).strict();

export const documentSchema = z
  .object({
    version: z.literal(1),
    blocks: z
      .array(z.discriminatedUnion("type", [paragraph, pageBreak]))
      .max(1000),
  })
  .strict()
  .refine(
    ({ blocks }) =>
      blocks.reduce(
        (total, block) =>
          total + (block.type === "paragraph" ? block.text.length : 0),
        0,
      ) <= 100_000,
    "Document exceeds 100000 characters",
  )
  .transform(({ version, blocks }) => ({
    version,
    blocks: blocks.map((block) =>
      block.type === "paragraph"
        ? { ...block, text: block.text.replace(/\r\n?/g, "\n") }
        : block,
    ),
  }));
export type CanonicalDocument = z.infer<typeof documentSchema>;
