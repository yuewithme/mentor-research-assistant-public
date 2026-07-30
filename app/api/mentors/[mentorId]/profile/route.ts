import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  mentors,
  paperReadings,
  papers,
  researchProfiles,
  researchThemePapers,
  researchThemes,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { generateResearchProfile } from "@/lib/ai/research-profile";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
  thinkingForWorkflow,
} from "@/lib/ai/llm-runtime";
import {
  estimateModelCostUsdMicros,
  getModelConfiguration,
  recordModelCall,
} from "@/lib/model-config";
import { getRuntimeEnv } from "@/lib/runtime-env";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

async function completedPaperCount(mentorId: string) {
  const rows = await getDb()
    .select({ id: papers.id })
    .from(papers)
    .where(
      and(
        eq(papers.mentorId, mentorId),
        eq(papers.readingStatus, "completed"),
      ),
    );
  return rows.length;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const [profile] = await db
      .select()
      .from(researchProfiles)
      .where(eq(researchProfiles.mentorId, mentorId))
      .limit(1);
    const currentCompletedPaperCount = await completedPaperCount(mentorId);

    if (!profile) {
      return Response.json({
        profile: null,
        themes: [],
        currentCompletedPaperCount,
        stale: false,
      });
    }

    const themes = await db
      .select()
      .from(researchThemes)
      .where(eq(researchThemes.profileId, profile.id));
    const themeIds = themes.map((theme) => theme.id);
    const links = themeIds.length
      ? await db
          .select()
          .from(researchThemePapers)
          .where(inArray(researchThemePapers.themeId, themeIds))
      : [];
    const paperIds = [...new Set(links.map((link) => link.paperId))];
    const paperRows = paperIds.length
      ? await db
          .select({ id: papers.id, title: papers.title, year: papers.publicationYear })
          .from(papers)
          .where(inArray(papers.id, paperIds))
      : [];
    const paperById = new Map(paperRows.map((paper) => [paper.id, paper]));

    return Response.json({
      profile,
      themes: themes.map((theme) => ({
        ...theme,
        papers: links
          .filter((link) => link.themeId === theme.id)
          .map((link) => paperById.get(link.paperId))
          .filter(Boolean),
      })),
      paperIndex: Object.fromEntries(
        paperRows.map((paper) => [paper.id, paper]),
      ),
      currentCompletedPaperCount,
      stale: currentCompletedPaperCount > profile.completedPaperCount,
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

    const readingRows = await db
      .select({
        id: papers.id,
        title: papers.title,
        year: papers.publicationYear,
        researchProblem: paperReadings.researchProblem,
        methodSummary: paperReadings.methodSummary,
        mainResults: paperReadings.mainResults,
        claimedContributions: paperReadings.claimedContributions,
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
    if (readingRows.length < 2) {
      return Response.json(
        {
          error: "insufficient_readings",
          message: "至少完成2篇论文精读后才能生成研究画像。",
        },
        { status: 409 },
      );
    }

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
      "research_profile",
      llm.model,
    );
    const modelStartedAt = Date.now();
    const result = await generateResearchProfile({
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      provider: llm.provider,
      enableThinking: thinkingForWorkflow(llm, "research_profile"),
      model: configuration.modelName,
      mentorName: mentor.name,
      papers: readingRows,
    });
    const [existing] = await db
      .select()
      .from(researchProfiles)
      .where(eq(researchProfiles.mentorId, mentorId))
      .limit(1);
    const profileId = existing?.id ?? crypto.randomUUID();
    const usage = {
      inputTokens: result.usage.input_tokens,
      outputTokens: result.usage.output_tokens,
      totalTokens: result.usage.total_tokens,
    };
    const values = {
      overallSummary: result.profile.overallSummary,
      currentFocus: result.profile.currentFocus,
      researchStyle: result.profile.researchStyle,
      facts: result.profile.facts,
      analyses: result.profile.analyses,
      inferences: result.profile.inferences,
      opportunities: result.profile.opportunities,
      uncertainties: result.profile.uncertainties,
      timeline: result.profile.timeline,
      completedPaperCount: readingRows.length,
      modelName: result.model,
      promptVersion: result.promptVersion,
      ...usage,
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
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
        .set(values)
        .where(eq(researchProfiles.id, profileId));
    } else {
      await db.insert(researchProfiles).values({
        id: profileId,
        mentorId,
        ...values,
      });
    }

    for (const theme of result.profile.themes) {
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
      });
      await db.insert(researchThemePapers).values(
        theme.paperIds.map((paperId) => ({
          id: crypto.randomUUID(),
          themeId,
          paperId,
        })),
      );
    }

    await db
      .update(mentors)
      .set({ profileStatus: "completed", updatedAt: new Date().toISOString() })
      .where(eq(mentors.id, mentorId));
    await recordModelCall({
      workflow: "research_profile",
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
        profileId,
        completedPaperCount: readingRows.length,
        themeCount: result.profile.themes.length,
        passCount: result.passCount,
        usage,
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
