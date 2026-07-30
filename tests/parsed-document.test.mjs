import assert from "node:assert/strict";
import test from "node:test";
import { validateParsedPdfDocument } from "../lib/pdf/parsed-document.ts";

function parsedDocument(overrides = {}) {
  return {
    schemaVersion: "1",
    parser: "paddleocr-ppstructurev3",
    parserVersion: "3.7.0",
    sourceSha256: "a".repeat(64),
    fileName: "paper.pdf",
    pageCount: 2,
    pages: [
      {
        pageNumber: 1,
        text: "Introduction",
        blocks: [
          {
            kind: "section_header",
            text: "Introduction",
            bbox: { left: 1, top: 2, right: 3, bottom: 4 },
          },
        ],
      },
      { pageNumber: 2, text: "Method", blocks: [] },
    ],
    warnings: [],
    ...overrides,
  };
}

test("accepts a page-preserving remote PaddleOCR artifact", () => {
  const value = parsedDocument();
  assert.deepEqual(validateParsedPdfDocument(value), value);
});

test("keeps previously verified Docling artifacts readable", () => {
  const value = parsedDocument({
    parser: "docling",
    parserVersion: "2.115.0",
  });
  assert.deepEqual(validateParsedPdfDocument(value), value);
});

test("rejects page gaps, count mismatches, and text-free artifacts", () => {
  assert.throws(
    () =>
      validateParsedPdfDocument(
        parsedDocument({
          pages: [
            parsedDocument().pages[0],
            { ...parsedDocument().pages[1], pageNumber: 3 },
          ],
        }),
      ),
    /contiguous/,
  );
  assert.throws(
    () => validateParsedPdfDocument(parsedDocument({ pageCount: 3 })),
    /page count/,
  );
  assert.throws(
    () =>
      validateParsedPdfDocument(
        parsedDocument({
          pages: parsedDocument().pages.map((page) => ({
            ...page,
            text: "",
            blocks: [],
          })),
        }),
      ),
    /no extractable text/,
  );
});
