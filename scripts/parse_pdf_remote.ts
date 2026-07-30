import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { parsePdfWithRemotePaddleOcr } from "../lib/pdf/paddleocr-remote.ts";

const [inputPath, outputPath] = process.argv.slice(2);

function timeoutMs(value: string | undefined) {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error("PADDLEOCR_TIMEOUT_SECONDS must be a positive number.");
  }
  return seconds * 1000;
}

if (!inputPath || !outputPath) {
  console.error(
    JSON.stringify({
      ok: false,
      error: {
        code: "invalid_usage",
        message: "Usage: parse_pdf_remote.ts <input-pdf> <output-json>",
      },
    }),
  );
  process.exitCode = 2;
} else {
  try {
    const input = resolve(inputPath);
    if (extname(input).toLowerCase() !== ".pdf") {
      throw new Error("Input must be a PDF file.");
    }
    const baseUrl =
      process.env.PADDLEOCR_BASE_URL ?? process.env.PADDLEOCR_VL_BASE_URL;
    if (!baseUrl?.trim()) {
      throw new Error("PADDLEOCR_BASE_URL is not configured.");
    }
    const document = await parsePdfWithRemotePaddleOcr({
      bytes: await readFile(input),
      fileName: basename(input),
      baseUrl,
      apiKey:
        process.env.PADDLEOCR_API_KEY ?? process.env.PADDLEOCR_VL_API_KEY,
      parserVersion:
        process.env.PADDLEOCR_PARSER_VERSION ??
        process.env.PADDLEOCR_VL_MODEL_VERSION,
      timeoutMs: timeoutMs(
        process.env.PADDLEOCR_TIMEOUT_SECONDS ??
          process.env.PADDLEOCR_VL_TIMEOUT_SECONDS,
      ),
    });
    const output = resolve(outputPath);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, `${JSON.stringify(document, null, 2)}\n`, "utf8");
    console.log(
      JSON.stringify({
        ok: true,
        outputPath: output,
        parser: document.parser,
        parserVersion: document.parserVersion,
        pageCount: document.pageCount,
        warningCount: document.warnings.length,
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        error: {
          code: "remote_pdf_parse_failed",
          message: error instanceof Error ? error.message : "Unknown error",
        },
      }),
    );
    process.exitCode = 5;
  }
}
