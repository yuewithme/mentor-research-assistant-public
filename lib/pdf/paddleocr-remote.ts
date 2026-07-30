import { z } from "zod";
import { inspectPdf } from "./inspect.ts";
import {
  validateParsedPdfDocument,
  type ParsedPdfDocument,
} from "./parsed-document.ts";

const PaddleBlockSchema = z
  .object({
    block_bbox: z.unknown().optional(),
    block_label: z.string().optional(),
    block_content: z.string().optional(),
  })
  .passthrough();

const PaddlePageSchema = z
  .object({
    prunedResult: z
      .object({
        parsing_res_list: z.array(PaddleBlockSchema).optional(),
      })
      .passthrough(),
    markdown: z
      .object({
        text: z.string(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const PaddleResponseSchema = z.object({
  errorCode: z.number().int(),
  errorMsg: z.string(),
  parser: z
    .enum(["paddleocr-vl", "paddleocr-ppstructurev3"])
    .optional(),
  parserVersion: z.string().min(1).optional(),
  result: z
    .object({
      layoutParsingResults: z.array(PaddlePageSchema).min(1),
    })
    .optional(),
});

type PaddlePage = z.infer<typeof PaddlePageSchema>;

export type RemotePaddleOcrParseOptions = {
  bytes: Uint8Array;
  fileName: string;
  baseUrl: string;
  apiKey?: string;
  parserVersion?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
};

function endpoint(baseUrl: string) {
  const normalized = baseUrl.trim();
  if (!normalized) {
    throw new Error("PADDLEOCR_BASE_URL is not configured.");
  }
  const url = new URL(normalized.endsWith("/") ? normalized : `${normalized}/`);
  return new URL("layout-parsing", url).toString();
}

function numericValues(value: unknown): number[] {
  if (typeof value === "number" && Number.isFinite(value)) return [value];
  if (!Array.isArray(value)) return [];
  return value.flatMap(numericValues);
}

function normalizeBbox(value: unknown) {
  const values = numericValues(value);
  if (values.length === 4) {
    const [left, top, right, bottom] = values;
    return { left, top, right, bottom };
  }
  if (values.length >= 8 && values.length % 2 === 0) {
    const xs = values.filter((_value, index) => index % 2 === 0);
    const ys = values.filter((_value, index) => index % 2 === 1);
    return {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    };
  }
  return null;
}

function normalizePage(page: PaddlePage, pageNumber: number) {
  const blocks = (page.prunedResult.parsing_res_list ?? [])
    .map((block) => ({
      kind: block.block_label?.trim() || "text",
      text: block.block_content?.trim() || "",
      bbox: normalizeBbox(block.block_bbox),
    }))
    .filter((block) => block.text);
  const markdown = page.markdown?.text.trim() || "";
  if (!blocks.length && markdown) {
    blocks.push({ kind: "document", text: markdown, bbox: null });
  }
  return {
    pageNumber,
    text: blocks.map((block) => block.text).join("\n\n"),
    blocks,
  };
}

export function paddleResponseToParsedDocument(options: {
  response: unknown;
  fileName: string;
  sourceSha256: string;
  expectedPageCount: number;
  parserVersion?: string;
}): ParsedPdfDocument {
  const response = PaddleResponseSchema.parse(options.response);
  if (response.errorCode !== 0) {
    throw new Error(
      `PaddleOCR returned error ${response.errorCode}: ${response.errorMsg}`,
    );
  }
  if (!response.result) {
    throw new Error("PaddleOCR response does not contain parsing results.");
  }
  const results = response.result.layoutParsingResults;
  if (results.length !== options.expectedPageCount) {
    throw new Error(
      `PaddleOCR returned ${results.length} pages for a ${options.expectedPageCount}-page PDF. Check the server page-limit setting.`,
    );
  }
  const pages = results.map((page, index) => normalizePage(page, index + 1));
  const warnings = pages
    .filter((page) => !page.text.trim())
    .map((page) => `Page ${page.pageNumber} has no extracted text.`);

  return validateParsedPdfDocument({
    schemaVersion: "1",
    parser: response.parser ?? "paddleocr-vl",
    parserVersion:
      response.parserVersion ?? options.parserVersion?.trim() ?? "unknown",
    sourceSha256: options.sourceSha256,
    fileName: options.fileName,
    pageCount: options.expectedPageCount,
    pages,
    warnings,
  });
}

export async function parsePdfWithRemotePaddleOcr(
  options: RemotePaddleOcrParseOptions,
) {
  const inspection = await inspectPdf(options.bytes);
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 15 * 60 * 1000,
  );
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Idempotency-Key": `pdf:${inspection.sha256}:paddleocr:${options.parserVersion ?? "service"}`,
  };
  if (options.apiKey?.trim()) {
    headers.Authorization = `Bearer ${options.apiKey.trim()}`;
  }

  try {
    const response = await (options.fetcher ?? fetch)(endpoint(options.baseUrl), {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        file: Buffer.from(options.bytes).toString("base64"),
        fileType: 0,
        useLayoutDetection: true,
        useChartRecognition: true,
        useOcrForImageBlock: true,
        formatBlockContent: true,
        temperature: 0,
        restructurePages: false,
        returnMarkdownImages: false,
        visualize: false,
      }),
    });
    if (!response.ok) {
      throw new Error(`PaddleOCR service returned HTTP ${response.status}.`);
    }
    return paddleResponseToParsedDocument({
      response: await response.json(),
      fileName: options.fileName,
      sourceSha256: inspection.sha256,
      expectedPageCount: inspection.pageCount,
      parserVersion: options.parserVersion,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        "PaddleOCR request timed out. The remote result is ambiguous; check the service before retrying.",
        { cause: error },
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
