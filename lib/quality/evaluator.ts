import type { QualityMetric } from "@/db/schema";

type QualityInput = {
  readingIds: string[];
  evidenceReadingIds: string[];
  knownPaperIds: string[];
  knownEvidenceIds: string[];
  questions: Array<{
    sourcePaperIds: string[];
    evidenceIds: string[];
    answerStatus: string;
    selectedForEmail: boolean;
  }>;
  drafts: Array<{
    sentenceBases: unknown[];
    factualWarnings: string[];
    firstPersonWarnings: string[];
  }>;
  candidates: Array<{ sourceCount: number }>;
};

function metric(
  key: string,
  label: string,
  numerator: number,
  denominator: number,
  threshold: number,
): QualityMetric {
  const percentage = denominator
    ? Math.round((numerator / denominator) * 100)
    : 0;
  return {
    key,
    label,
    numerator,
    denominator,
    percentage,
    threshold,
    passed: denominator > 0 && percentage >= threshold,
  };
}

export function evaluateQuality(input: QualityInput) {
  const evidenceReadings = new Set(input.evidenceReadingIds);
  const paperIds = new Set(input.knownPaperIds);
  const evidenceIds = new Set(input.knownEvidenceIds);
  const groundedQuestions = input.questions.filter(
    (question) =>
      question.sourcePaperIds.length > 0 &&
      question.evidenceIds.length > 0 &&
      question.sourcePaperIds.every((id) => paperIds.has(id)) &&
      question.evidenceIds.every((id) => evidenceIds.has(id)),
  ).length;
  const selectedQuestions = input.questions.filter(
    (question) => question.selectedForEmail,
  );
  const selectedNotAnswered = selectedQuestions.filter(
    (question) => question.answerStatus !== "answered",
  ).length;
  const cleanDrafts = input.drafts.filter(
    (draft) =>
      draft.sentenceBases.length > 0 &&
      draft.factualWarnings.length === 0 &&
      draft.firstPersonWarnings.length === 0,
  ).length;
  const sourcedCandidates = input.candidates.filter(
    (candidate) => candidate.sourceCount > 0,
  ).length;

  const metrics = [
    metric(
      "reading_evidence_coverage",
      "精读证据覆盖",
      input.readingIds.filter((id) => evidenceReadings.has(id)).length,
      input.readingIds.length,
      100,
    ),
    metric(
      "question_grounding",
      "问题引用有效",
      groundedQuestions,
      input.questions.length,
      100,
    ),
    metric(
      "selected_question_not_answered",
      "邮件问题未被正文回答",
      selectedNotAnswered,
      selectedQuestions.length,
      100,
    ),
    metric(
      "draft_claim_safety",
      "草稿事实与第一人称安全",
      cleanDrafts,
      input.drafts.length,
      100,
    ),
    metric(
      "candidate_provenance",
      "候选来源覆盖",
      sourcedCandidates,
      input.candidates.length,
      100,
    ),
  ];
  const populated = metrics.filter((item) => item.denominator > 0);
  const overallScore = populated.length
    ? Math.round(
        populated.reduce((sum, item) => sum + item.percentage, 0) /
          populated.length,
      )
    : 0;
  return {
    metrics,
    overallScore,
    passedCount: metrics.filter((item) => item.passed).length,
    totalCount: metrics.length,
    notes: metrics
      .filter((item) => item.denominator === 0)
      .map((item) => `${item.label}暂无样本。`),
  };
}
