export const MAX_PDF_BYTES = 50 * 1024 * 1024;

export type PdfInspection = {
  sha256: string;
  pageCount: number;
  sizeBytes: number;
};

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspection> {
  if (!bytes.length) throw new Error("PDF文件为空。");
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error("PDF超过50MB限制。");
  }

  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 8));
  if (!header.startsWith("%PDF-")) {
    throw new Error("文件不是有效的PDF。");
  }

  const text = new TextDecoder("latin1").decode(bytes);
  const pageMarkers = text.match(/\/Type\s*\/Page\b/g);
  const treeCounts = Array.from(text.matchAll(/\/Count\s+(\d+)/g), (match) =>
    Number.parseInt(match[1], 10),
  ).filter(Number.isFinite);
  const pageCount = Math.max(pageMarkers?.length ?? 0, ...treeCounts, 0);
  if (pageCount < 1) {
    throw new Error("无法识别PDF页结构。");
  }

  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return {
    sha256: bytesToHex(new Uint8Array(digest)),
    pageCount,
    sizeBytes: bytes.length,
  };
}
