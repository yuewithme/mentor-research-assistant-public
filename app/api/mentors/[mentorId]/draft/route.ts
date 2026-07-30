import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  evidence,
  emailDraftRevisions,
  emailDrafts,
  emailTemplates,
  mentors,
  paperReadings,
  papers,
  questions,
  researchProfiles,
  userProfiles,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  deriveChineseMentorSalutation,
  generateEmailDraft,
  selectSingleQuestionForDraft,
  validateDraftGrounding,
} from "@/lib/ai/email-draft";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
  thinkingForWorkflow,
} from "@/lib/ai/llm-runtime";
import { BUILTIN_EMAIL_TEMPLATE } from "@/lib/email-template";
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
      .from(emailDrafts)
      .where(eq(emailDrafts.mentorId, mentorId))
      .orderBy(desc(emailDrafts.updatedAt));
    return Response.json({ drafts: rows });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      templateId?: string;
    };
    const db = getDb();
    const [[mentor], [profile], [userProfile], selectedQuestions] =
      await Promise.all([
        db.select().from(mentors).where(eq(mentors.id, mentorId)).limit(1),
        db
          .select()
          .from(researchProfiles)
          .where(eq(researchProfiles.mentorId, mentorId))
          .limit(1),
        db.select().from(userProfiles).limit(1),
        db
          .select()
          .from(questions)
          .where(eq(questions.mentorId, mentorId)),
      ]);
    if (!mentor || !profile) {
      return Response.json(
        { error: "mentor_profile_required", message: "请先完成导师研究画像。" },
        { status: 409 },
      );
    }
    if (!userProfile) {
      return Response.json(
        { error: "user_profile_required", message: "请先保存你的学习资料。" },
        { status: 409 },
      );
    }
    let question: (typeof selectedQuestions)[number];
    try {
      question = selectSingleQuestionForDraft(selectedQuestions);
    } catch {
      return Response.json(
        {
          error: "one_question_required",
          message: "必须且只能选择一个已审核问题用于首封邮件。",
        },
        { status: 409 },
      );
    }

    let [template] = body.templateId
      ? await db
          .select()
          .from(emailTemplates)
          .where(eq(emailTemplates.id, body.templateId))
          .limit(1)
      : [];
    if (!template && (!body.templateId || body.templateId === BUILTIN_EMAIL_TEMPLATE.id)) {
      [template] = await db
        .insert(emailTemplates)
        .values({
          ...BUILTIN_EMAIL_TEMPLATE,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
        .onConflictDoNothing()
        .returning();
      if (!template) {
        [template] = await db
          .select()
          .from(emailTemplates)
          .where(eq(emailTemplates.id, BUILTIN_EMAIL_TEMPLATE.id))
          .limit(1);
      }
    }
    if (!template) {
      return Response.json({ error: "template_not_found" }, { status: 404 });
    }

    const paperRows = await db
      .select({
        id: papers.id,
        title: papers.title,
        year: papers.publicationYear,
        venue: papers.venue,
      })
      .from(papers)
      .where(inArray(papers.id, question.sourcePaperIds));
    const readingRows = await db
      .select({
        id: paperReadings.id,
        paperId: paperReadings.paperId,
        researchProblem: paperReadings.researchProblem,
        methodSummary: paperReadings.methodSummary,
        mainResults: paperReadings.mainResults,
        claimedContributions: paperReadings.claimedContributions,
        assumptions: paperReadings.assumptions,
        limitations: paperReadings.limitations,
        plainSummary: paperReadings.plainSummary,
        technicalSummary: paperReadings.technicalSummary,
        uncertainties: paperReadings.uncertainties,
        sourceScope: paperReadings.sourceScope,
        updatedAt: paperReadings.updatedAt,
      })
      .from(paperReadings)
      .where(inArray(paperReadings.paperId, question.sourcePaperIds))
      .orderBy(desc(paperReadings.updatedAt));
    const latestReadingByPaper = new Map<string, (typeof readingRows)[number]>();
    for (const reading of readingRows) {
      if (!latestReadingByPaper.has(reading.paperId)) {
        latestReadingByPaper.set(reading.paperId, reading);
      }
    }
    const evidenceRows = question.evidenceIds.length
      ? await db
          .select({
            id: evidence.id,
            paperReadingId: evidence.paperReadingId,
            claimType: evidence.claimType,
            claimText: evidence.claimText,
            pageNumber: evidence.pageNumber,
            section: evidence.section,
            evidenceExcerpt: evidence.evidenceExcerpt,
            confidence: evidence.confidence,
          })
          .from(evidence)
          .where(inArray(evidence.id, question.evidenceIds))
      : [];
    const groundedPaperRows = paperRows.map((paper) => {
      const reading = latestReadingByPaper.get(paper.id);
      return {
        ...paper,
        reading: reading
          ? {
              researchProblem: reading.researchProblem,
              methodSummary: reading.methodSummary,
              mainResults: reading.mainResults,
              claimedContributions: reading.claimedContributions,
              assumptions: reading.assumptions,
              limitations: reading.limitations,
              plainSummary: reading.plainSummary,
              technicalSummary: reading.technicalSummary,
              uncertainties: reading.uncertainties,
              sourceScope: reading.sourceScope,
            }
          : null,
        selectedEvidence: reading
          ? evidenceRows
              .filter((item) => item.paperReadingId === reading.id)
              .map((item) => ({
                id: item.id,
                claimType: item.claimType,
                claimText: item.claimText,
                pageNumber: item.pageNumber,
                section: item.section,
                evidenceExcerpt: item.evidenceExcerpt,
                confidence: item.confidence,
              }))
          : [],
      };
    });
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
      "email_draft",
      llm.model,
    );
    const preferredSalutation = deriveChineseMentorSalutation(
      mentor.name,
      mentor.aliases,
    );
    const modelStartedAt = Date.now();
    const generated = await generateEmailDraft({
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      provider: llm.provider,
      enableThinking: thinkingForWorkflow(llm, "email_draft"),
      model: configuration.modelName,
      mentor: {
        id: mentor.id,
        name: mentor.name,
        aliases: mentor.aliases,
        preferredSalutation,
        institution: mentor.institution,
        department: mentor.department,
      },
      mentorProfile: {
        id: profile.id,
        overallSummary: profile.overallSummary,
        currentFocus: profile.currentFocus,
        researchStyle: profile.researchStyle,
      },
      userProfile,
      selectedQuestion: {
        id: question.id,
        text: question.userEditedText ?? question.questionText,
        initialReasoning: question.initialReasoning,
      },
      papers: groundedPaperRows,
      template,
    });
    const validation = validateDraftGrounding(generated.draft, {
      user_profile: new Set([userProfile.id]),
      mentor_profile: new Set([profile.id]),
      paper: new Set(paperRows.map((paper) => paper.id)),
      question: new Set([question.id]),
      template: new Set([template.id]),
    }, {
      expectedSalutation: preferredSalutation,
      requireResearchReflection: true,
    });
    if (!validation.valid) {
      return Response.json(
        {
          error: "ungrounded_draft",
          message: "生成结果未通过事实核查，未保存草稿。",
          ...validation,
        },
        { status: 422 },
      );
    }

    const draftId = crypto.randomUUID();
    const now = new Date().toISOString();
    const [draft] = await db
      .insert(emailDrafts)
      .values({
        id: draftId,
        mentorId,
        questionId: question.id,
        userProfileId: userProfile.id,
        templateId: template.id,
        subject: generated.draft.subject,
        body: generated.draft.body,
        sentenceBases: generated.draft.sentenceBases,
        factualWarnings: [],
        firstPersonWarnings: [],
        modelName: generated.model,
        promptVersion: generated.promptVersion,
        inputTokens: generated.usage?.input_tokens ?? 0,
        outputTokens: generated.usage?.output_tokens ?? 0,
        totalTokens: generated.usage?.total_tokens ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await db.insert(emailDraftRevisions).values({
      id: crypto.randomUUID(),
      draftId,
      revisionNumber: 1,
      subject: draft.subject,
      body: draft.body,
      editedBy: "ai",
      changeNote: "初始AI草稿，通过事实与第一人称检查。",
      createdAt: now,
      updatedAt: now,
    });
    const usage = {
      inputTokens: generated.usage?.input_tokens ?? 0,
      outputTokens: generated.usage?.output_tokens ?? 0,
      totalTokens: generated.usage?.total_tokens ?? 0,
    };
    await recordModelCall({
      workflow: "email_draft",
      entityType: "mentor",
      entityId: mentorId,
      modelName: generated.model,
      promptVersion: generated.promptVersion,
      ...usage,
      estimatedCostUsdMicros: estimateModelCostUsdMicros(
        usage,
        configuration,
      ),
      cacheHit: false,
      status: "completed",
      durationMs: Date.now() - modelStartedAt,
    });
    return Response.json({ draft }, { status: 201 });
  } catch (error) {
    return databaseError(error);
  }
}
