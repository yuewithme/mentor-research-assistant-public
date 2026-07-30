import { z } from "zod";

const ParsedPdfBlockSchema = z.object({
  kind: z.string().min(1),
  text: z.string().min(1),
  bbox: z
    .object({
      left: z.number(),
      top: z.number(),
      right: z.number(),
      bottom: z.number(),
    })
    .nullable(),
});

const ParsedPdfPageSchema = z.object({
  pageNumber: z.number().int().positive(),
  text: z.string(),
  blocks: z.array(ParsedPdfBlockSchema),
});

export const ParsedPdfDocumentSchema = z.object({
  schemaVersion: z.literal("1"),
  parser: z.enum([
    "paddleocr-vl",
    "paddleocr-ppstructurev3",
    "docling",
  ]),
  parserVersion: z.string().min(1),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  fileName: z.string().min(1),
  pageCount: z.number().int().positive(),
  pages: z.array(ParsedPdfPageSchema).min(1),
  warnings: z.array(z.string()),
});

export type ParsedPdfDocument = z.infer<typeof ParsedPdfDocumentSchema>;

export function validateParsedPdfDocument(value: unknown) {
  const document = ParsedPdfDocumentSchema.parse(value);
  if (document.pages.length !== document.pageCount) {
    throw new Error("Parsed PDF page count does not match the page array.");
  }
  for (let index = 0; index < document.pages.length; index += 1) {
    if (document.pages[index].pageNumber !== index + 1) {
      throw new Error("Parsed PDF pages must be contiguous and one-indexed.");
    }
  }
  if (!document.pages.some((page) => page.text.trim())) {
    throw new Error("Parsed PDF contains no extractable text.");
  }
  return document;
}
