import { z } from "zod";
import type { LlmProvider } from "./llm-runtime.ts";
import {
  generateStructuredJson,
  type StructuredJsonTransport,
} from "./structured-json.ts";
import {
  PaperReadingResultSchema,
  validatePaperReading,
} from "./paper-reading.ts";
import {
  validateParsedPdfDocument,
  type ParsedPdfDocument,
} from "../pdf/parsed-document.ts";

const ClaimTypeSchema = z.enum([
  "research_problem",
  "method",
  "experiment",
  "result",
  "contribution",
  "limitation",
  "future_work",
]);

const ChunkObservationSchema = z.object({
  claimType: ClaimTypeSchema,
  claimText: z.string().min(1),
  pageNumber: z.number().int().positive(),
  section: z.string().min(1),
  evidenceExcerpt: z.string().min(1).max(800),
  confidence: z.number().int().min(0).max(100),
});

const PaperChunkAnalysisSchema = z.object({
  summary: z.string().min(1),
  observations: z.array(ChunkObservationSchema).min(1).max(30),
  uncertainties: z.array(z.string()),
});

const PaperSynthesisSchema = PaperReadingResultSchema.omit({
  evidence: true,
}).extend({
  evidenceObservationIds: z.array(z.string().min(1)).min(3).max(40),
});

export const PARSED_PAPER_READING_PROMPT_VERSION = "parsed-paper-reading-v1";
export const MAX_CHUNK_CHARACTERS = 18_000;

type Usage = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

export const ParsedPaperReadingArtifactSchema = z.object({
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  reading: PaperReadingResultSchema,
  usage: z.object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
    total_tokens: z.number().int().nonnegative(),
  }),
  chunkCount: z.number().int().positive(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export type ParsedPaperReadingArtifact = z.infer<
  typeof ParsedPaperReadingArtifactSchema
>;

function addUsage(left: Usage, right: Usage): Usage {
  return {
    input_tokens: left.input_tokens + right.input_tokens,
    output_tokens: left.output_tokens + right.output_tokens,
    total_tokens: left.total_tokens + right.total_tokens,
  };
}

function formatPage(page: ParsedPdfDocument["pages"][number]) {
  const blocks = page.blocks.length
    ? page.blocks.map((block) => `[${block.kind}] ${block.text}`).join("\n\n")
    : page.text;
  return `[PAGE ${page.pageNumber}]\n${blocks}`;
}

export function chunkParsedPdf(
  document: ParsedPdfDocument,
  maxCharacters = MAX_CHUNK_CHARACTERS,
) {
  if (maxCharacters < 1) throw new Error("Chunk size must be positive.");
  const chunks: Array<{
    startPage: number;
    endPage: number;
    content: string;
  }> = [];
  let pages: string[] = [];
  let startPage = 1;
  let endPage = 1;

  for (const page of document.pages) {
    const formatted = formatPage(page);
    const projected = pages.length
      ? pages.join("\n\n").length + 2 + formatted.length
      : formatted.length;
    if (pages.length && projected > maxCharacters) {
      chunks.push({
        startPage,
        endPage,
        content: pages.join("\n\n"),
      });
      pages = [];
      startPage = page.pageNumber;
    }
    pages.push(formatted);
    endPage = page.pageNumber;
  }
  if (pages.length) {
    chunks.push({ startPage, endPage, content: pages.join("\n\n") });
  }
  return chunks;
}

function normalizedEvidence(value: string) {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function isEvidencePresent(
  item: Pick<
    z.infer<typeof ChunkObservationSchema>,
    "pageNumber" | "evidenceExcerpt"
  >,
  document: ParsedPdfDocument,
) {
  const page = document.pages[item.pageNumber - 1];
  if (!page || page.pageNumber !== item.pageNumber) return false;
  const excerpt = normalizedEvidence(item.evidenceExcerpt);
  return Boolean(
    excerpt && normalizedEvidence(page.text).includes(excerpt),
  );
}

export function partitionGroundedObservations<
  T extends z.infer<typeof ChunkObservationSchema>,
>(observations: T[], document: ParsedPdfDocument) {
  const grounded: T[] = [];
  const rejected: T[] = [];
  for (const observation of observations) {
    (isEvidencePresent(observation, document) ? grounded : rejected).push(
      observation,
    );
  }
  return { grounded, rejected };
}

export function validateReadingAgainstParsedPdf(
  reading: z.infer<typeof PaperReadingResultSchema>,
  document: ParsedPdfDocument,
) {
  validatePaperReading(reading);
  for (const item of reading.evidence) {
    const page = document.pages[item.pageNumber - 1];
    if (!page || page.pageNumber !== item.pageNumber) {
      throw new Error(`Evidence references missing page ${item.pageNumber}.`);
    }
    if (!isEvidencePresent(item, document)) {
      throw new Error(
        `Evidence excerpt is not present on page ${item.pageNumber}.`,
      );
    }
  }
  return reading;
}

type IdentifiedObservation = z.infer<typeof ChunkObservationSchema> & {
  id: string;
};

export function resolveEvidenceReferences(
  ids: string[],
  observations: IdentifiedObservation[],
) {
  const byId = new Map(observations.map((item) => [item.id, item]));
  return [...new Set(ids)].map((id) => {
    const item = byId.get(id);
    if (!item) throw new Error(`Paper synthesis referenced unknown evidence: ${id}`);
    return {
      claimType: item.claimType,
      claimText: item.claimText,
      pageNumber: item.pageNumber,
      section: item.section,
      locator: `observation:${id}`,
      evidenceExcerpt: item.evidenceExcerpt,
      confidence: item.confidence,
    };
  });
}

export async function analyzeParsedPaper(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  model: string;
  enableThinking?: boolean;
  title: string;
  document: ParsedPdfDocument;
  transport?: StructuredJsonTransport;
}) {
  const document = validateParsedPdfDocument(options.document);
  const chunks = chunkParsedPdf(document);
  const analyses: Array<{
    pageRange: string;
    summary: string;
    observations: IdentifiedObservation[];
    uncertainties: string[];
  }> = [];
  const allObservations: IdentifiedObservation[] = [];
  let usage: Usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };

  for (const chunk of chunks) {
    const result = await generateStructuredJson({
      apiKey: options.apiKey,
      baseURL: options.baseURL,
      provider: options.provider,
      model: options.model,
      enableThinking: options.enableThinking,
      schema: PaperChunkAnalysisSchema,
      schemaName: "paper_chunk_analysis",
      system:
        "你是严谨的论文证据提取员。只能使用提供的页面内容。事实、分析和不确定性必须分开。evidenceExcerpt必须从对应页面的单个文本块中逐字复制一个简短、连续的原文片段，保留原语言、大小写和标点，不得翻译、改写或拼接。不得引用当前页码范围外的内容。",
      user: `论文：${options.title}\n页码范围：${chunk.startPage}-${chunk.endPage}\n提取研究问题、方法、实验、结果、贡献、局限和未来工作候选证据。找不到的类别不要编造。\n\n${chunk.content}`,
      transport: options.transport,
    });
    const identified = result.value.observations.map((item, index) => ({
      id: `chunk-${analyses.length + 1}-observation-${index + 1}`,
      ...item,
    }));
    const { grounded, rejected } = partitionGroundedObservations(
      identified,
      document,
    );
    if (!grounded.length) {
      throw new Error(
        `Chunk pages ${chunk.startPage}-${chunk.endPage} produced no verbatim evidence after rejecting ${rejected.length} observation(s).`,
      );
    }
    allObservations.push(...grounded);
    analyses.push({
      pageRange: `${chunk.startPage}-${chunk.endPage}`,
      summary: result.value.summary,
      observations: grounded,
      uncertainties: rejected.length
        ? [
            ...result.value.uncertainties,
            `${rejected.length} observation(s) were excluded because their excerpts were not verbatim on the cited page.`,
          ]
        : result.value.uncertainties,
    });
    usage = addUsage(usage, result.usage);
  }

  const finalResult = await generateStructuredJson({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    model: options.model,
    enableThinking: options.enableThinking,
    schema: PaperSynthesisSchema,
    schemaName: "paper_synthesis",
    system:
      "你是论文精读研究员。根据分段阅读结果生成完整论文卡片。不得补充输入中没有的事实。事实、分析与不确定性必须分开。不要重写证据原文；只在evidenceObservationIds中选择输入里真实存在的证据ID。至少选择research_problem、method和result三种证据。",
    user: `论文：${options.title}\n全文解析页数：${document.pageCount}\n带不可变ID的分段证据：${JSON.stringify(analyses)}`,
    transport: options.transport,
  });
  usage = addUsage(usage, finalResult.usage);

  const { evidenceObservationIds, ...synthesis } = finalResult.value;
  const reading = {
    ...synthesis,
    evidence: resolveEvidenceReferences(
      evidenceObservationIds,
      allObservations,
    ),
  };

  return ParsedPaperReadingArtifactSchema.parse({
    model: options.model,
    promptVersion: PARSED_PAPER_READING_PROMPT_VERSION,
    reading: validateReadingAgainstParsedPdf(reading, document),
    usage,
    chunkCount: chunks.length,
    sourceSha256: document.sourceSha256,
  });
}
