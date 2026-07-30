import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  appLogs,
  emailDraftRevisions,
  emailDrafts,
  emailTemplates,
  evidence,
  mentors,
  paperReadings,
  papers,
  questions,
  researchProfiles,
  researchThemePapers,
  researchThemes,
  userProfiles,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  deriveChineseMentorSalutation,
  validateDraftGrounding,
} from "@/lib/ai/email-draft";
import {
  isFirstEmailEligible,
  validateGeneratedQuestions,
} from "@/lib/ai/question-generator";
import { validateProfileReferences } from "@/lib/ai/research-profile";
import {
  CodexMentorReviewImportSchema,
  materializeCodexDraft,
} from "@/lib/codex-review";
import { BUILTIN_EMAIL_TEMPLATE } from "@/lib/email-template";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = CodexMentorReviewImportSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const [[mentor], completedPapers, [userProfile], [existingProfile]] =
      await Promise.all([
        db.select().from(mentors).where(eq(mentors.id, mentorId)).limit(1),
        db
          .select({
            id: papers.id,
            readingId: paperReadings.id,
          })
          .from(paperReadings)
          .innerJoin(papers, eq(paperReadings.paperId, papers.id))
          .where(
            and(
              eq(papers.mentorId, mentorId),
              eq(papers.readingStatus, "completed"),
            ),
          ),
        db.select().from(userProfiles).limit(1),
        db
          .select()
          .from(researchProfiles)
          .where(eq(researchProfiles.mentorId, mentorId))
          .limit(1),
      ]);
    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }
    if (!userProfile) {
      return Response.json(
        {
          error: "user_profile_required",
          message: "请先保存用户学习资料，再导入 Codex 邮件草稿。",
        },
        { status: 409 },
      );
    }
    if (completedPapers.length < 2) {
      return Response.json(
        {
          error: "insufficient_readings",
          message: "至少需要两篇已验证全文精读才能导入导师画像。",
        },
        { status: 409 },
      );
    }

    const paperIds = new Set(completedPapers.map((paper) => paper.id));
    const evidenceRows = await db
      .select({ id: evidence.id })
      .from(evidence)
      .where(
        inArray(
          evidence.paperReadingId,
          completedPapers.map((paper) => paper.readingId),
        ),
      );
    const evidenceIds = new Set(evidenceRows.map((item) => item.id));
    const profile = validateProfileReferences(parsed.data.profile, paperIds);
    const [question] = validateGeneratedQuestions(
      [parsed.data.question],
      paperIds,
      evidenceIds,
    );
    if (!isFirstEmailEligible(question)) {
      return Response.json(
        {
          error: "question_not_first_email_eligible",
          message: "导入问题未通过首封邮件的回答成本与风险阈值。",
        },
        { status: 422 },
      );
    }

    const profileId = existingProfile?.id ?? crypto.randomUUID();
    const [existingQuestion] = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.mentorId, mentorId),
          eq(questions.promptVersion, parsed.data.promptVersion),
        ),
      )
      .limit(1);
    const questionId = existingQuestion?.id ?? crypto.randomUUID();
    const templateId = BUILTIN_EMAIL_TEMPLATE.id;
    const draft = materializeCodexDraft(parsed.data.draft, {
      userProfileId: userProfile.id,
      mentorProfileId: profileId,
      questionId,
      templateId,
    });
    const validation = validateDraftGrounding(
      draft,
      {
        user_profile: new Set([userProfile.id]),
        mentor_profile: new Set([profileId]),
        paper: paperIds,
        question: new Set([questionId]),
        template: new Set([templateId]),
      },
      {
        expectedSalutation: deriveChineseMentorSalutation(
          mentor.name,
          mentor.aliases,
        ),
        requireResearchReflection: true,
      },
    );
    if (!validation.valid) {
      return Response.json(
        {
          error: "ungrounded_draft",
          message: "Codex 草稿未通过逐句依据或第一人称核查，未保存。",
          ...validation,
        },
        { status: 422 },
      );
    }

    const now = new Date().toISOString();
    const profileValues = {
      overallSummary: profile.overallSummary,
      currentFocus: profile.currentFocus,
      researchStyle: profile.researchStyle,
      facts: profile.facts,
      analyses: profile.analyses,
      inferences: profile.inferences,
      opportunities: profile.opportunities,
      uncertainties: profile.uncertainties,
      timeline: profile.timeline,
      completedPaperCount: completedPapers.length,
      modelName: parsed.data.modelName,
      promptVersion: parsed.data.promptVersion,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      updatedAt: now,
    };
    if (existingProfile) {
      const oldThemes = await db
        .select({ id: researchThemes.id })
        .from(researchThemes)
        .where(eq(researchThemes.profileId, profileId));
      if (oldThemes.length) {
        await db
          .delete(researchThemePapers)
          .where(
            inArray(
              researchThemePapers.themeId,
              oldThemes.map((theme) => theme.id),
            ),
          );
      }
      await db
        .delete(researchThemes)
        .where(eq(researchThemes.profileId, profileId));
      await db
        .update(researchProfiles)
        .set(profileValues)
        .where(eq(researchProfiles.id, profileId));
    } else {
      await db.insert(researchProfiles).values({
        id: profileId,
        mentorId,
        ...profileValues,
        createdAt: now,
      });
    }
    for (const theme of profile.themes) {
      const themeId = crypto.randomUUID();
      await db.insert(researchThemes).values({
        id: themeId,
        profileId,
        mentorId,
        name: theme.name,
        description: theme.description,
        startYear: theme.startYear,
        lastActiveYear: theme.lastActiveYear,
        trend: theme.trend,
        confidence: theme.confidence,
        createdAt: now,
        updatedAt: now,
      });
      await db.insert(researchThemePapers).values(
        theme.paperIds.map((paperId) => ({
          id: crypto.randomUUID(),
          themeId,
          paperId,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }

    const questionValues = {
      ...question,
      reviewStatus: "pending",
      selectedForEmail: true,
      modelName: parsed.data.modelName,
      promptVersion: parsed.data.promptVersion,
      updatedAt: now,
    };
    await db
      .update(questions)
      .set({ selectedForEmail: false, updatedAt: now })
      .where(eq(questions.mentorId, mentorId));
    if (existingQuestion) {
      await db
        .update(questions)
        .set(questionValues)
        .where(eq(questions.id, questionId));
    } else {
      await db.insert(questions).values({
        id: questionId,
        mentorId,
        ...questionValues,
        createdAt: now,
      });
    }

    await db
      .insert(emailTemplates)
      .values({
        ...BUILTIN_EMAIL_TEMPLATE,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [existingDraft] = await db
      .select()
      .from(emailDrafts)
      .where(
        and(
          eq(emailDrafts.mentorId, mentorId),
          eq(emailDrafts.promptVersion, parsed.data.promptVersion),
        ),
      )
      .limit(1);
    const draftId = existingDraft?.id ?? crypto.randomUUID();
    const draftValues = {
      questionId,
      userProfileId: userProfile.id,
      templateId,
      subject: draft.subject,
      body: draft.body,
      sentenceBases: draft.sentenceBases,
      factualWarnings: [],
      firstPersonWarnings: [],
      reviewStatus: "draft",
      contactStatus: "not_contacted",
      modelName: parsed.data.modelName,
      promptVersion: parsed.data.promptVersion,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      updatedAt: now,
    };
    if (existingDraft) {
      await db
        .update(emailDrafts)
        .set(draftValues)
        .where(eq(emailDrafts.id, draftId));
    } else {
      await db.insert(emailDrafts).values({
        id: draftId,
        mentorId,
        ...draftValues,
        createdAt: now,
      });
      await db.insert(emailDraftRevisions).values({
        id: crypto.randomUUID(),
        draftId,
        revisionNumber: 1,
        subject: draft.subject,
        body: draft.body,
        editedBy: "codex",
        changeNote: "Codex evidence-grounded review draft; no email was sent.",
        createdAt: now,
        updatedAt: now,
      });
    }

    await Promise.all([
      db
        .update(mentors)
        .set({ profileStatus: "completed", updatedAt: now })
        .where(eq(mentors.id, mentorId)),
      db.insert(appLogs).values({
        id: crypto.randomUUID(),
        level: "info",
        event: "codex_review_artifacts_imported",
        entityType: "mentor",
        entityId: mentorId,
        message:
          "Codex profile, one grounded question, and a review-only draft were imported.",
        details: {
          profileId,
          questionId,
          draftId,
          emailSent: false,
          requiresHumanReview: true,
        },
        createdAt: now,
        updatedAt: now,
      }),
    ]);

    return Response.json(
      {
        profileId,
        questionId,
        draftId,
        themeCount: profile.themes.length,
        completedPaperCount: completedPapers.length,
        reviewStatus: "draft",
        contactStatus: "not_contacted",
        emailSent: false,
        requiresHumanReview: true,
        replaced: {
          profile: Boolean(existingProfile),
          question: Boolean(existingQuestion),
          draft: Boolean(existingDraft),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
