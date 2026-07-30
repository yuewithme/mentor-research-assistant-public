import { z } from "zod";
import type { LlmProvider } from "./llm-runtime.ts";
import { generateStructuredJson } from "./structured-json.ts";

export const RESEARCH_PROFILE_PROMPT_VERSION = "research-profile-v2";
export const MAX_PAPERS_PER_PROFILE_PASS = 30;

const ThemeSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  startYear: z.number().int().min(1800).max(2200),
  lastActiveYear: z.number().int().min(1800).max(2200),
  trend: z.enum(["emerging", "growing", "stable", "declining", "historical"]),
  confidence: z.number().int().min(0).max(100),
  paperIds: z.array(z.string().min(1)).min(1),
});

export const ResearchProfileSchema = z.object({
  overallSummary: z.string().min(1),
  currentFocus: z.string().min(1),
  researchStyle: z.string().min(1),
  facts: z.array(z.string().min(1)),
  analyses: z.array(z.string().min(1)),
  inferences: z.array(z.string().min(1)),
  opportunities: z.array(z.string().min(1)),
  uncertainties: z.array(z.string().min(1)),
  themes: z.array(ThemeSchema).min(1),
  timeline: z.array(
    z.object({
      year: z.number().int().min(1800).max(2200),
      event: z.string().min(1),
      paperIds: z.array(z.string().min(1)).min(1),
    }),
  ),
});

export type ResearchProfileResult = z.infer<typeof ResearchProfileSchema>;

export type ProfilePaperInput = {
  id: string;
  title: string;
  year: number | null;
  researchProblem: string;
  methodSummary: string;
  mainResults: string;
  claimedContributions: string[];
  limitations: string[];
  futureWork: string[];
};

type AliasedProfilePaperInput = Omit<ProfilePaperInput, "id"> & {
  paperId: string;
};

type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
} | null;

function sumUsage(values: Usage[]) {
  return values.reduce(
    (result, usage) => ({
      input_tokens: result.input_tokens + (usage?.input_tokens ?? 0),
      output_tokens: result.output_tokens + (usage?.output_tokens ?? 0),
      total_tokens: result.total_tokens + (usage?.total_tokens ?? 0),
    }),
    { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  );
}

export function validateProfileReferences(
  profile: ResearchProfileResult,
  availablePaperIds: Set<string>,
) {
  for (const theme of profile.themes) {
    if (theme.startYear > theme.lastActiveYear) {
      throw new Error(`Theme has an invalid year range: ${theme.name}`);
    }
    for (const paperId of theme.paperIds) {
      if (!availablePaperIds.has(paperId)) {
        throw new Error(`Profile referenced unknown paper: ${paperId}`);
      }
    }
  }
  for (const item of profile.timeline) {
    for (const paperId of item.paperIds) {
      if (!availablePaperIds.has(paperId)) {
        throw new Error(`Timeline referenced unknown paper: ${paperId}`);
      }
    }
  }
  return profile;
}

export function restoreProfilePaperReferences(
  profile: ResearchProfileResult,
  paperIdByAlias: Map<string, string>,
) {
  const restore = (alias: string) => {
    const paperId = paperIdByAlias.get(alias);
    if (!paperId) {
      throw new Error(`Profile referenced unknown paper alias: ${alias}`);
    }
    return paperId;
  };
  return {
    ...profile,
    themes: profile.themes.map((theme) => ({
      ...theme,
      paperIds: theme.paperIds.map(restore),
    })),
    timeline: profile.timeline.map((item) => ({
      ...item,
      paperIds: item.paperIds.map(restore),
    })),
  };
}

async function profilePass(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  enableThinking?: boolean;
  model: string;
  mentorName: string;
  content: unknown;
  instruction: string;
}) {
  const response = await generateStructuredJson({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    model: options.model,
    enableThinking: options.enableThinking,
    schema: ResearchProfileSchema,
    schemaName: "research_profile",
    system:
      "你是研究情报分析师。必须把论文事实、跨论文分析和推测分开。输入中的paperId是P1、P2这类短别名；所有主题与时间线事件只能逐字复制这些短别名，不得输出UUID、不得编造论文或导师个性。",
    user: `${options.instruction}\n导师：${options.mentorName}\n输入JSON：${JSON.stringify(options.content)}`,
  });
  return { profile: response.value, usage: response.usage };
}

export async function generateResearchProfile(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  enableThinking?: boolean;
  model?: string;
  mentorName: string;
  papers: ProfilePaperInput[];
}) {
  if (!options.papers.length) throw new Error("No completed paper readings.");
  const model = options.model ?? "gpt-5.6";
  const availablePaperIds = new Set(options.papers.map((paper) => paper.id));
  const paperIdByAlias = new Map<string, string>();
  const aliasedPapers: AliasedProfilePaperInput[] = options.papers.map(
    (paper, index) => {
      const paperId = `P${index + 1}`;
      paperIdByAlias.set(paperId, paper.id);
      return {
        paperId,
        title: paper.title,
        year: paper.year,
        researchProblem: paper.researchProblem,
        methodSummary: paper.methodSummary,
        mainResults: paper.mainResults,
        claimedContributions: paper.claimedContributions,
        limitations: paper.limitations,
        futureWork: paper.futureWork,
      };
    },
  );
  const availableAliases = new Set(paperIdByAlias.keys());
  const usages: Usage[] = [];

  if (options.papers.length <= MAX_PAPERS_PER_PROFILE_PASS) {
    const result = await profilePass({
      apiKey: options.apiKey,
      baseURL: options.baseURL,
      provider: options.provider,
      enableThinking: options.enableThinking,
      model,
      mentorName: options.mentorName,
      content: aliasedPapers,
      instruction:
        "基于全部论文卡片，聚类研究主题，生成研究时间线和导师研究画像。当前重点必须由最近论文支持。",
    });
    usages.push(result.usage);
    const aliasedProfile = validateProfileReferences(
      result.profile,
      availableAliases,
    );
    return {
      profile: validateProfileReferences(
        restoreProfilePaperReferences(aliasedProfile, paperIdByAlias),
        availablePaperIds,
      ),
      model,
      promptVersion: RESEARCH_PROFILE_PROMPT_VERSION,
      usage: sumUsage(usages),
      passCount: 1,
    };
  }

  const batchProfiles: ResearchProfileResult[] = [];
  for (
    let index = 0;
    index < aliasedPapers.length;
    index += MAX_PAPERS_PER_PROFILE_PASS
  ) {
    const batch = aliasedPapers.slice(
      index,
      index + MAX_PAPERS_PER_PROFILE_PASS,
    );
    const result = await profilePass({
      apiKey: options.apiKey,
      baseURL: options.baseURL,
      provider: options.provider,
      enableThinking: options.enableThinking,
      model,
      mentorName: options.mentorName,
      content: batch,
      instruction:
        "这是论文全集的一部分。生成局部主题和时间线，保留每个结论的paperId，供最终合并使用。",
    });
    batchProfiles.push(
      validateProfileReferences(
        result.profile,
        new Set(batch.map((paper) => paper.paperId)),
      ),
    );
    usages.push(result.usage);
  }

  const finalResult = await profilePass({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    enableThinking: options.enableThinking,
    model,
    mentorName: options.mentorName,
    content: batchProfiles,
    instruction:
      "合并所有分批画像，消除重复主题，保留研究方向的时间演进，并确保所有paperId原样来自输入。",
  });
  usages.push(finalResult.usage);
  const aliasedProfile = validateProfileReferences(
    finalResult.profile,
    availableAliases,
  );

  return {
    profile: validateProfileReferences(
      restoreProfilePaperReferences(aliasedProfile, paperIdByAlias),
      availablePaperIds,
    ),
    model,
    promptVersion: RESEARCH_PROFILE_PROMPT_VERSION,
    usage: sumUsage(usages),
    passCount: batchProfiles.length + 1,
  };
}
