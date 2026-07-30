import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { Buffer } from "node:buffer";
import type { LlmProvider } from "./llm-runtime.ts";

export const PAPER_READING_PROMPT_VERSION = "paper-reading-v1";

export const EvidenceSchema = z.object({
  claimType: z.enum([
    "research_problem",
    "method",
    "experiment",
    "result",
    "contribution",
    "limitation",
    "future_work",
  ]),
  claimText: z.string().min(1),
  pageNumber: z.number().int().positive(),
  section: z.string().min(1),
  locator: z.string(),
  evidenceExcerpt: z.string().min(1),
  confidence: z.number().int().min(0).max(100),
});

export const PaperReadingResultSchema = z.object({
  researchProblem: z.string().min(1),
  motivation: z.string().min(1),
  priorLimitations: z.string().min(1),
  methodSummary: z.string().min(1),
  experimentSummary: z.string().min(1),
  mainResults: z.string().min(1),
  claimedContributions: z.array(z.string().min(1)),
  assumptions: z.array(z.string().min(1)),
  limitations: z.array(z.string().min(1)),
  futureWork: z.array(z.string().min(1)),
  plainSummary: z.string().min(1),
  technicalSummary: z.string().min(1),
  uncertainties: z.array(z.string().min(1)),
  evidence: z.array(EvidenceSchema).min(3),
});

export type PaperReadingResult = z.infer<typeof PaperReadingResultSchema>;

export function supportsDirectPdfInput(provider: LlmProvider) {
  return provider === "openai";
}

function assertDirectPdfInput(provider: LlmProvider | undefined) {
  if (provider && !supportsDirectPdfInput(provider)) {
    throw new Error(
      "The configured LLM provider does not support this direct-PDF pipeline. Parse the PDF locally before model analysis.",
    );
  }
}

export function validatePaperReading(result: PaperReadingResult) {
  const duplicateEvidence = new Set<string>();
  for (const item of result.evidence) {
    const key = `${item.pageNumber}:${item.section}:${item.claimText}`;
    if (duplicateEvidence.has(key)) {
      throw new Error(`Duplicate evidence: ${key}`);
    }
    duplicateEvidence.add(key);
  }

  const coveredTypes = new Set(result.evidence.map((item) => item.claimType));
  for (const required of ["research_problem", "method", "result"]) {
    if (!coveredTypes.has(required as (typeof result.evidence)[number]["claimType"])) {
      throw new Error(`Missing required evidence type: ${required}`);
    }
  }

  return result;
}

export async function analyzePaperFromUrl(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  fileUrl: string;
  title: string;
  model?: string;
}) {
  assertDirectPdfInput(options.provider);
  const client = new OpenAI({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
  });
  const model = options.model ?? "gpt-5.6";

  const response = await client.responses.parse({
    model,
    input: [
      {
        role: "system",
        content:
          "你是严谨的论文精读研究员。只依据提供的PDF作答。事实、分析和不确定性必须分开；不得根据常识补全论文没有表达的内容。每项关键结论都必须给出PDF页码和章节证据。",
      },
      {
        role: "user",
        content: [
          {
            type: "input_file",
            file_url: options.fileUrl,
            detail: "high",
          },
          {
            type: "input_text",
            text: `精读论文《${options.title}》。输出研究问题、动机、方法、实验、结果、贡献、假设、局限、未来工作、通俗总结、技术总结、不确定性和逐条证据。页码必须使用PDF实际页码；无法确认时写入 uncertainties，不要猜测。`,
          },
        ],
      },
    ],
    text: {
      format: zodTextFormat(PaperReadingResultSchema, "paper_reading"),
    },
  });

  if (!response.output_parsed) {
    throw new Error("Model returned no structured paper reading.");
  }

  return {
    model,
    promptVersion: PAPER_READING_PROMPT_VERSION,
    reading: validatePaperReading(response.output_parsed),
    usage: response.usage,
  };
}

export async function analyzePaperFromBytes(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  bytes: Uint8Array;
  fileName: string;
  title: string;
  model?: string;
}) {
  assertDirectPdfInput(options.provider);
  const client = new OpenAI({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
  });
  const model = options.model ?? "gpt-5.6";
  const fileData = `data:application/pdf;base64,${Buffer.from(options.bytes).toString("base64")}`;

  const response = await client.responses.parse({
    model,
    input: [
      {
        role: "system",
        content:
          "你是严谨的论文精读研究员。只依据提供的PDF作答。事实、分析和不确定性必须分开；不得根据常识补全论文没有表达的内容。每项关键结论都必须给出PDF页码和章节证据。",
      },
      {
        role: "user",
        content: [
          {
            type: "input_file",
            filename: options.fileName,
            file_data: fileData,
            detail: "high",
          },
          {
            type: "input_text",
            text: `精读论文《${options.title}》。输出研究问题、动机、方法、实验、结果、贡献、假设、局限、未来工作、通俗总结、技术总结、不确定性和逐条证据。页码必须使用PDF实际页码；无法确认时写入 uncertainties，不要猜测。`,
          },
        ],
      },
    ],
    text: {
      format: zodTextFormat(PaperReadingResultSchema, "paper_reading"),
    },
  });

  if (!response.output_parsed) {
    throw new Error("Model returned no structured paper reading.");
  }

  return {
    model,
    promptVersion: PAPER_READING_PROMPT_VERSION,
    reading: validatePaperReading(response.output_parsed),
    usage: response.usage,
  };
}
