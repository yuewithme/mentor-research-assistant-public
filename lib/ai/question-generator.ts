import { z } from "zod";
import type { LlmProvider } from "./llm-runtime.ts";
import { generateStructuredJson } from "./structured-json.ts";

export const QUESTION_PROMPT_VERSION = "question-generator-v2";

export const QuestionSchema = z.object({
  questionType: z.enum([
    "clarification",
    "method_choice",
    "experiment_design",
    "limitation",
    "cross_paper",
    "future_research",
    "participation",
  ]),
  questionText: z.string().min(1),
  initialReasoning: z.string().min(1),
  sourcePaperIds: z.array(z.string().min(1)).min(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
  answerStatus: z.enum(["not_answered", "partially_answered", "answered"]),
  alreadyAnsweredEvidenceIds: z.array(z.string().min(1)),
  alreadyAnsweredRisk: z.number().int().min(0).max(100),
  understandingErrorRisk: z.number().int().min(0).max(100),
  answerEffort: z.enum(["low", "medium", "high"]),
  firstEmailScore: z.number().int().min(0).max(100),
});

export const QuestionSetSchema = z.object({
  questions: z.array(QuestionSchema).min(3).max(30),
});

export type GeneratedQuestion = z.infer<typeof QuestionSchema>;

export type QuestionPaperInput = {
  id: string;
  title: string;
  year: number | null;
  researchProblem: string;
  methodSummary: string;
  mainResults: string;
  limitations: string[];
  futureWork: string[];
  evidence: Array<{
    id: string;
    claimType: string;
    claimText: string;
    pageNumber: number;
    section: string;
    evidenceExcerpt: string;
  }>;
};

function restoreReference(
  alias: string,
  references: Map<string, string>,
  kind: "paper" | "evidence",
) {
  const reference = references.get(alias);
  if (!reference) {
    throw new Error(`Question referenced unknown ${kind} alias: ${alias}`);
  }
  return reference;
}

export function restoreQuestionReferences(
  values: GeneratedQuestion[],
  paperIdByAlias: Map<string, string>,
  evidenceIdByAlias: Map<string, string>,
) {
  return values.map((question) => ({
    ...question,
    sourcePaperIds: question.sourcePaperIds.map((alias) =>
      restoreReference(alias, paperIdByAlias, "paper"),
    ),
    evidenceIds: question.evidenceIds.map((alias) =>
      restoreReference(alias, evidenceIdByAlias, "evidence"),
    ),
    alreadyAnsweredEvidenceIds: question.alreadyAnsweredEvidenceIds.map(
      (alias) => restoreReference(alias, evidenceIdByAlias, "evidence"),
    ),
  }));
}

export function isFirstEmailEligible(question: GeneratedQuestion) {
  return (
    question.answerStatus !== "answered" &&
    question.alreadyAnsweredRisk < 40 &&
    question.understandingErrorRisk < 40 &&
    question.answerEffort !== "high" &&
    question.firstEmailScore >= 75
  );
}

export function selectFirstEmailQuestion<T extends GeneratedQuestion>(
  questions: T[],
) {
  return (
    [...questions]
      .filter((question) => isFirstEmailEligible(question))
      .sort(
        (left, right) =>
          right.firstEmailScore - left.firstEmailScore ||
          left.understandingErrorRisk - right.understandingErrorRisk ||
          left.alreadyAnsweredRisk - right.alreadyAnsweredRisk,
      )[0] ?? null
  );
}

export function validateGeneratedQuestions(
  values: GeneratedQuestion[],
  paperIds: Set<string>,
  evidenceIds: Set<string>,
) {
  for (const question of values) {
    for (const paperId of question.sourcePaperIds) {
      if (!paperIds.has(paperId)) {
        throw new Error(`Question referenced unknown paper: ${paperId}`);
      }
    }
    for (const evidenceId of [
      ...question.evidenceIds,
      ...question.alreadyAnsweredEvidenceIds,
    ]) {
      if (!evidenceIds.has(evidenceId)) {
        throw new Error(`Question referenced unknown evidence: ${evidenceId}`);
      }
    }
    if (
      question.answerStatus === "not_answered" &&
      question.alreadyAnsweredEvidenceIds.length
    ) {
      throw new Error("Not-answered question cannot include answer evidence.");
    }
    if (question.answerStatus === "answered" && question.firstEmailScore > 30) {
      throw new Error("Answered question cannot receive a high email score.");
    }
  }
  return values;
}

export async function generateQuestionCandidates(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  enableThinking?: boolean;
  model?: string;
  mentorName: string;
  researchProfile: unknown;
  papers: QuestionPaperInput[];
}) {
  const model = options.model ?? "gpt-5.6";
  const paperIdByAlias = new Map<string, string>();
  const paperAliasById = new Map<string, string>();
  const evidenceIdByAlias = new Map<string, string>();
  let evidenceIndex = 0;
  const aliasedPapers = options.papers.map((paper, paperIndex) => {
    const paperId = `P${paperIndex + 1}`;
    paperIdByAlias.set(paperId, paper.id);
    paperAliasById.set(paper.id, paperId);
    return {
      paperId,
      title: paper.title,
      year: paper.year,
      researchProblem: paper.researchProblem,
      methodSummary: paper.methodSummary,
      mainResults: paper.mainResults,
      limitations: paper.limitations,
      futureWork: paper.futureWork,
      evidence: paper.evidence.map((item) => {
        const evidenceId = `E${++evidenceIndex}`;
        evidenceIdByAlias.set(evidenceId, item.id);
        return {
          evidenceId,
          claimType: item.claimType,
          claimText: item.claimText,
          pageNumber: item.pageNumber,
          section: item.section,
          evidenceExcerpt: item.evidenceExcerpt,
        };
      }),
    };
  });
  const serializedProfile = JSON.stringify(
    options.researchProfile,
    (_key, value) =>
      typeof value === "string" ? (paperAliasById.get(value) ?? value) : value,
  );
  const response = await generateStructuredJson({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    model,
    enableThinking: options.enableThinking,
    schema: QuestionSetSchema,
    schemaName: "question_candidates",
    system:
      "你是严格的学术问题编辑。基于论文卡片和逐条证据生成问题。必须检查问题是否已被正文直接回答；不得为了显得深刻而虚构局限。首封邮件问题应具体、低回答成本，并带有提问者的初步理解。引用时只能逐字复制输入中的短别名（P1、P2、E1、E2 等），不得生成或复制 UUID。",
    user: `为导师${options.mentorName}生成多类型问题候选。每个问题必须引用输入中真实存在的短paperId和evidenceId，并分别评估正文已回答风险、理解错误风险、导师回答成本和首封邮件适用度。\n研究画像：${serializedProfile}\n论文与证据：${JSON.stringify(aliasedPapers)}`,
  });

  const paperIds = new Set(options.papers.map((paper) => paper.id));
  const evidenceIds = new Set(
    options.papers.flatMap((paper) => paper.evidence.map((item) => item.id)),
  );
  const restoredQuestions = restoreQuestionReferences(
    response.value.questions,
    paperIdByAlias,
    evidenceIdByAlias,
  );
  return {
    questions: validateGeneratedQuestions(
      restoredQuestions,
      paperIds,
      evidenceIds,
    ),
    model,
    promptVersion: QUESTION_PROMPT_VERSION,
    usage: response.usage,
  };
}
