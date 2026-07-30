import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
  thinkingForWorkflow,
} from "../lib/ai/llm-runtime.ts";
import { analyzeParsedPaper } from "../lib/ai/parsed-paper-reading.ts";
import { validateParsedPdfDocument } from "../lib/pdf/parsed-document.ts";

const [inputPath, outputPath, ...titleParts] = process.argv.slice(2);
if (!inputPath || !outputPath || !titleParts.length) {
  console.error(
    JSON.stringify({
      ok: false,
      error: {
        code: "invalid_usage",
        message:
          "Usage: read_parsed_paper.ts <parsed-json> <output-json> <paper-title>",
      },
    }),
  );
  process.exitCode = 2;
} else {
  try {
    const llm = resolveLlmRuntimeConfig(process.env);
    if (!isLlmConfigured(llm)) {
      throw new Error("LLM_API_KEY is not configured.");
    }
    const document = validateParsedPdfDocument(
      JSON.parse(await readFile(resolve(inputPath), "utf8")),
    );
    const result = await analyzeParsedPaper({
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      provider: llm.provider,
      model: llm.model,
      enableThinking: thinkingForWorkflow(llm, "paper_reading"),
      title: titleParts.join(" "),
      document,
    });
    await writeFile(
      resolve(outputPath),
      `${JSON.stringify(result, null, 2)}\n`,
      "utf8",
    );
    console.log(
      JSON.stringify({
        ok: true,
        outputPath: resolve(outputPath),
        model: result.model,
        chunkCount: result.chunkCount,
        evidenceCount: result.reading.evidence.length,
        usage: result.usage,
      }),
    );
  } catch (error) {
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : undefined;
    console.error(
      JSON.stringify({
        ok: false,
        error: {
          code: "paper_reading_failed",
          message: error instanceof Error ? error.message : "Unknown error",
          details: cause ? { validationCause: cause } : undefined,
        },
      }),
    );
    process.exitCode = 5;
  }
}
