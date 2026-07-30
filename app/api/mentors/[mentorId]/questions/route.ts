import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  evidence,
  mentors,
  paperReadings,
  papers,
  questions,
  researchProfiles,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  generateQuestionCandidates,
  isFirstEmailEligible,
  selectFirstEmailQuestion,
} from "@/lib/ai/question-generator";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
  thinkingForWorkflow,
} from "@/lib/ai/llm-runtime";
import { getRuntimeEnv } from "@/lib/runtime-env";
import {
  estimateModelCostUsdMicros,
  getModelConfiguration,
  recordModelCall,
} from "@/lib/model-config";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const rows = await db
      .select()
      .from(questions)
      .where(eq(questions.mentorId, mentorId))
      .orderBy(desc(questions.firstEmailScore), desc(questions.createdAt));
    const paperIds = [...new Set(rows.flatMap((row) => row.sourcePaperIds))];
    const paperRows = paperIds.length
      ? await db
          .select({ id: papers.id, title: papers.title, year: papers.publicationYear })
          .from(papers)
          .where(inArray(papers.id, paperIds))
      : [];
    const paperById = new Map(paperRows.map((paper) => [paper.id, paper]));

    return Response.json({
      questions: rows.map((question) => ({
        ...question,
        firstEmailEligible: isFirstEmailEligible({
          ...question,
          alreadyAnsweredEvidenceIds: question.alreadyAnsweredEvidenceIds,
          answerStatus: question.answerStatus as
            | "not_answered"
            | "partially_answered"
            | "answered",
          answerEffort: question.answerEffort as "low" | "medium" | "high",
          questionType: question.questionType as
            | "clarification"
            | "method_choice"
            | "experiment_design"
            | "limitation"
            | "cross_paper"
            | "future_research"
            | "participation",
        }),
        sourcePapers: question.sourcePaperIds
          .map((paperId) => paperById.get(paperId))
          .filter(Boolean),
      })),
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const [mentor] = await db
      .select()
      .from(mentors)
      .where(eq(mentors.id, mentorId))
      .limit(1);
    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }
    const [profile] = await db
      .select()
      .from(researchProfiles)
      .where(eq(researchProfiles.mentorId, mentorId))
      .limit(1);
    if (!profile) {
      return Response.json(
        { error: "profile_required", message: "请先生成导师研究画像。" },
        { status: 409 },
      );
    }

    const readings = await db
      .select({
        readingId: paperReadings.id,
        id: papers.id,
        title: papers.title,
        year: papers.publicationYear,
        researchProblem: paperReadings.researchProblem,
        methodSummary: paperReadings.methodSummary,
        mainResults: paperReadings.mainResults,
        limitations: paperReadings.limitations,
        futureWork: paperReadings.futureWork,
      })
      .from(paperReadings)
      .innerJoin(papers, eq(paperReadings.paperId, papers.id))
      .where(
        and(
          eq(papers.mentorId, mentorId),
          eq(papers.readingStatus, "completed"),
        ),
      );
    if (!readings.length) {
      return Response.json(
        { error: "readings_required", message: "没有可用于提问的论文精读。" },
        { status: 409 },
      );
    }

    const evidenceRows = await db
      .select()
      .from(evidence)
      .where(
        inArray(
          evidence.paperReadingId,
          readings.map((reading) => reading.readingId),
        ),
      );
    const llm = resolveLlmRuntimeConfig(getRuntimeEnv());
    if (!isLlmConfigured(llm)) {
      return Response.json(
        {
          error: "llm_not_configured",
          message: "请先配置 LLM_API_KEY（兼容 ADVISOR_API_LLM_API_KEY 和 OPENAI_API_KEY）。",
        },
        { status: 503 },
      );
    }

    const configuration = await getModelConfiguration(
      "question_generation",
      llm.model,
    );
    const modelStartedAt = Date.now();
    const result = await generateQuestionCandidates({
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      provider: llm.provider,
      enableThinking: thinkingForWorkflow(llm, "question_generation"),
      model: configuration.modelName,
      mentorName: mentor.name,
      researchProfile: {
        overallSummary: profile.overallSummary,
        currentFocus: profile.currentFocus,
        opportunities: profile.opportunities,
        uncertainties: profile.uncertainties,
        timeline: profile.timeline,
      },
      papers: readings.map((reading) => ({
        id: reading.id,
        title: reading.title,
        year: reading.year,
        researchProblem: reading.researchProblem,
        methodSummary: reading.methodSummary,
        mainResults: reading.mainResults,
        limitations: reading.limitations,
        futureWork: reading.futureWork,
        evidence: evidenceRows
          .filter((item) => item.paperReadingId === reading.readingId)
          .map((item) => ({
            id: item.id,
            claimType: item.claimType,
            claimText: item.claimText,
            pageNumber: item.pageNumber,
            section: item.section,
            evidenceExcerpt: item.evidenceExcerpt,
          })),
      })),
    });
    const selectedCandidate = selectFirstEmailQuestion(result.questions);

    await db
      .delete(questions)
      .where(
        and(
          eq(questions.mentorId, mentorId),
          eq(questions.reviewStatus, "pending"),
        ),
      );
    await db
      .update(questions)
      .set({ selectedForEmail: false, updatedAt: new Date().toISOString() })
      .where(eq(questions.mentorId, mentorId));
    const created = [];
    for (const candidate of result.questions) {
      const [question] = await db
        .insert(questions)
        .values({
          id: crypto.randomUUID(),
          mentorId,
          ...candidate,
          reviewStatus: "pending",
          selectedForEmail: candidate === selectedCandidate,
          modelName: result.model,
          promptVersion: result.promptVersion,
        })
        .returning();
      created.push({
        ...question,
        firstEmailEligible: isFirstEmailEligible(candidate),
      });
    }
    const usage = {
      inputTokens: result.usage?.input_tokens ?? 0,
      outputTokens: result.usage?.output_tokens ?? 0,
      totalTokens: result.usage?.total_tokens ?? 0,
    };
    await recordModelCall({
      workflow: "question_generation",
      entityType: "mentor",
      entityId: mentorId,
      modelName: result.model,
      promptVersion: result.promptVersion,
      ...usage,
      estimatedCostUsdMicros: estimateModelCostUsdMicros(usage, configuration),
      cacheHit: false,
      status: "completed",
      durationMs: Date.now() - modelStartedAt,
    });

    return Response.json(
      {
        questions: created,
        summary: {
          total: created.length,
          firstEmailEligible: created.filter((item) => item.firstEmailEligible)
            .length,
          selectedQuestionId:
            created.find((item) => item.selectedForEmail)?.id ?? null,
          answered: created.filter((item) => item.answerStatus === "answered")
            .length,
        },
        usage: result.usage,
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
