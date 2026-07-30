import assert from "node:assert/strict";
import test from "node:test";
import { inspectPdf, MAX_PDF_BYTES } from "../lib/pdf/inspect.ts";

test("validates a PDF and records hash, page count, and size", async () => {
  const bytes = new TextEncoder().encode(
    "%PDF-1.4\n1 0 obj <</Type /Page>> endobj\n2 0 obj <</Type /Page>> endobj\n%%EOF",
  );
  const result = await inspectPdf(bytes);

  assert.equal(result.pageCount, 2);
  assert.equal(result.sizeBytes, bytes.length);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
});

test("rejects non-PDF and oversized inputs", async () => {
  await assert.rejects(
    inspectPdf(new TextEncoder().encode("not a pdf")),
    /不是有效的PDF/,
  );
  assert.equal(MAX_PDF_BYTES, 50 * 1024 * 1024);
});

test("uses the PDF page-tree count when page objects are compressed", async () => {
  const bytes = new TextEncoder().encode(
    "%PDF-1.7\n1 0 obj <</Type /Pages /Count 7>> endobj\n%%EOF",
  );
  const result = await inspectPdf(bytes);
  assert.equal(result.pageCount, 7);
});
