import { z } from "zod";
import type { LlmProvider } from "./llm-runtime.ts";
import { generateStructuredJson } from "./structured-json.ts";

export const EMAIL_DRAFT_PROMPT_VERSION = "email-draft-v12";

export const EMAIL_DRAFT_SELF_INTRO_PATTERN =
  "自我介绍默认采用以下信息顺序：姓名与本科院校年级→当前城市及实习或学习状态→真实技术实践与克制的能力表述→结合导师当前方向调整的兴趣领域→如实说明AI辅助发现论文并由本人进一步学习整理。姓名、学校、年级、城市、实习、真实经历和能力表述在事实未变化时保持稳定；仅称谓、兴趣方向、论文、技术理解、假设、风险和问题随导师调整。推荐句式为“我叫{姓名}，目前是{学校}{年级}学生，正在{城市}{实习或学习状态}。我有一些{真实技术经历}实践，也接触并使用过{真实工具或模型范围}，具备一定的{相关能力}基础。我对{导师相关兴趣领域}很感兴趣。在利用AI辅助检索相关前沿论文时，我关注到您团队的研究，并进一步学习和整理了相关工作。”只能填入输入中已核实的信息，缺失字段应自然省略，不能补写。";

export const EMAIL_DRAFT_RHETORICAL_SPINE =
  "研究段必须采用“论文理解→具体疑问→我的思考→请老师指正”的顺序。围绕一篇与问题最相关的主论文展开，最多关联另一篇论文形成跨论文思考，不得罗列六篇摘要。用普通语言准确解释论文要解决的问题、关键机制和意义，再收束到一个具体疑问；随后给出自己的暂定答案、可验证假设或对照实验，同时说明预期收益和一种可能使判断失效的机制；最后把已审核问题的核心含义放入全文唯一的疑问句，并以“不知这样的理解是否准确”请老师指正。必须先给出自己的思考，再提出最终疑问，不能只把问题抛给导师。若用户资料没有本人阅读证据，不得把AI阅读冒充为本人经历，可用“我近期重点关注了……”引出论文。";

const SentenceBasisSchema = z.object({
  sentence: z.string().min(1),
  sourceType: z.enum([
    "user_profile",
    "mentor_profile",
    "paper",
    "question",
    "template",
  ]),
  sourceIds: z.array(z.string().min(1)).min(1),
  explanation: z.string().min(1),
});

export const EmailDraftSchema = z.object({
  subject: z.string().min(1).max(160),
  body: z.string().min(1).max(6000),
  sentenceBases: z.array(SentenceBasisSchema).min(1),
});

export type GeneratedEmailDraft = z.infer<typeof EmailDraftSchema>;
export type DraftSourceType = GeneratedEmailDraft["sentenceBases"][number]["sourceType"];
type DraftEntity = { id: string; [key: string]: unknown };
type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
} | null;

const firstPersonAchievementPattern =
  /我(?:已经|曾经|此前|目前)?(?:完成|开发|发表|构建|实现|参与|负责|掌握|熟练|拥有|带领|获得|阅读|精读|通读|研读)/;

const compoundChineseSurnames = [
  "欧阳",
  "司马",
  "上官",
  "诸葛",
  "夏侯",
  "东方",
  "皇甫",
  "尉迟",
  "公孙",
  "慕容",
];

function sumUsage(...values: Usage[]) {
  return values.reduce(
    (total, usage) => ({
      input_tokens: total.input_tokens + (usage?.input_tokens ?? 0),
      output_tokens: total.output_tokens + (usage?.output_tokens ?? 0),
      total_tokens: total.total_tokens + (usage?.total_tokens ?? 0),
    }),
    { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  );
}

export function deriveChineseMentorSalutation(
  name: string,
  aliases: string[],
) {
  const chineseName = [...aliases, name].find((value) =>
    /^[\p{Script=Han}]{2,4}$/u.test(value.trim()),
  );
  if (!chineseName) return null;
  const normalized = chineseName.trim();
  const compoundSurname = compoundChineseSurnames.find((surname) =>
    normalized.startsWith(surname),
  );
  return `${compoundSurname ?? normalized[0]}老师`;
}

export function selectSingleQuestionForDraft<
  T extends { selectedForEmail: boolean; reviewStatus: string },
>(questions: T[]) {
  const selected = questions.filter(
    (question) =>
      question.selectedForEmail && question.reviewStatus !== "rejected",
  );
  if (selected.length !== 1) {
    throw new Error("Exactly one reviewed question must be selected.");
  }
  return selected[0];
}

export function canMarkManuallySent(reviewStatus: string) {
  return reviewStatus === "reviewed";
}

export function canMarkReplied(contactStatus: string) {
  return contactStatus === "sent_manual" || contactStatus === "replied";
}

export function splitDraftSentences(body: string) {
  return body
    .split(/(?<=[。！？!?])|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function validateDraftGrounding(
  draft: GeneratedEmailDraft,
  allowedSources: Record<DraftSourceType, Set<string>>,
  options: {
    expectedSalutation?: string | null;
    requireResearchReflection?: boolean;
  } = {},
) {
  const bodySentences = splitDraftSentences(draft.body);
  const factualWarnings: string[] = [];
  const firstPersonWarnings: string[] = [];

  for (const basis of draft.sentenceBases) {
    if (!draft.body.includes(basis.sentence)) {
      factualWarnings.push(`依据中的句子不在正文中：${basis.sentence}`);
    }
    for (const sourceId of basis.sourceIds) {
      if (!allowedSources[basis.sourceType].has(sourceId)) {
        factualWarnings.push(
          `句子引用了未知${basis.sourceType}来源：${sourceId}`,
        );
      }
    }
    if (
      firstPersonAchievementPattern.test(basis.sentence) &&
      basis.sourceType !== "user_profile"
    ) {
      firstPersonWarnings.push(
        `第一人称经历没有用户资料依据：${basis.sentence}`,
      );
    }
  }

  for (const sentence of bodySentences) {
    if (!draft.sentenceBases.some((basis) => basis.sentence === sentence)) {
      factualWarnings.push(`句子缺少生成依据：${sentence}`);
    }
  }

  if (
    !draft.sentenceBases.some(
      (basis) =>
        basis.sourceType === "paper" &&
        basis.sourceIds.some((id) => allowedSources.paper.has(id)),
    )
  ) {
    factualWarnings.push("草稿没有引用导师的具体论文。");
  }
  if (
    !draft.sentenceBases.some(
      (basis) =>
        basis.sourceType === "question" &&
        basis.sourceIds.some((id) => allowedSources.question.has(id)),
    )
  ) {
    factualWarnings.push("草稿没有引用已选择的问题。");
  }
  const questionMarkCount = (draft.body.match(/[？?]/gu) ?? []).length;
  if (questionMarkCount !== 1) {
    factualWarnings.push(
      `首封邮件必须且只能包含一个问句，当前检测到${questionMarkCount}个问号。`,
    );
  }
  if (
    options.expectedSalutation &&
    !draft.body.startsWith(`${options.expectedSalutation}您好`)
  ) {
    factualWarnings.push(
      `称谓必须以“${options.expectedSalutation}您好”开头。`,
    );
  }
  if (
    options.requireResearchReflection &&
    !/(?:我在想|我的思考是|我的初步思考是|我的初步判断是|我不确定的是|一个可能的解释是|这让我想到)/u.test(
      draft.body,
    )
  ) {
    factualWarnings.push(
      "草稿缺少由论文事实自然引出的个人研究思考或不确定性。",
    );
  }

  return {
    factualWarnings: [...new Set(factualWarnings)],
    firstPersonWarnings: [...new Set(firstPersonWarnings)],
    valid: factualWarnings.length === 0 && firstPersonWarnings.length === 0,
  };
}

export function restoreDraftSourceReferences(
  draft: GeneratedEmailDraft,
  sourceIdByAlias: Record<DraftSourceType, Map<string, string>>,
) {
  return {
    ...draft,
    sentenceBases: draft.sentenceBases.map((basis) => ({
      ...basis,
      sourceIds: basis.sourceIds.map((alias) => {
        const sourceId = sourceIdByAlias[basis.sourceType].get(alias);
        if (!sourceId) {
          throw new Error(
            `Draft referenced unknown ${basis.sourceType} alias: ${alias}`,
          );
        }
        return sourceId;
      }),
    })),
  };
}

export async function generateEmailDraft(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  enableThinking?: boolean;
  model?: string;
  mentor: DraftEntity;
  mentorProfile: DraftEntity;
  userProfile: DraftEntity;
  selectedQuestion: DraftEntity;
  papers: DraftEntity[];
  template: {
    id: string;
    language: string;
    subjectInstructions: string;
    bodyInstructions: string;
  };
}) {
  const model = options.model ?? "gpt-5.6";
  const sourceIdByAlias: Record<
    DraftSourceType,
    Map<string, string>
  > = {
    user_profile: new Map([["U1", options.userProfile.id]]),
    mentor_profile: new Map([["M1", options.mentorProfile.id]]),
    paper: new Map(
      options.papers.map((paper, index) => [`P${index + 1}`, paper.id]),
    ),
    question: new Map([["Q1", options.selectedQuestion.id]]),
    template: new Map([["T1", options.template.id]]),
  };
  const aliasedPapers = options.papers.map((paper, index) => ({
    ...paper,
    id: `P${index + 1}`,
  }));
  const aliasedInput = {
    template: { ...options.template, id: "T1" },
    mentor: { ...options.mentor, id: "X1" },
    mentorProfile: { ...options.mentorProfile, id: "M1" },
    userProfile: { ...options.userProfile, id: "U1" },
    selectedQuestion: { ...options.selectedQuestion, id: "Q1" },
    papers: aliasedPapers,
  };
  const response = await generateStructuredJson({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    model,
    enableThinking: options.enableThinking,
    messages: [
      {
        role: "system",
        content:
          "你是中文学术联系邮件编辑。邮件由本科生写给资深导师，语气应尊敬、真诚、谦逊而不卑微。主题默认采用“一位本科生关于{具体研究方向}的请教”，方向必须具体且与唯一问题一致。若导师输入包含preferredSalutation，正文必须逐字以“preferredSalutation+您好！冒昧发信打扰了。”开头，不得使用导师全名加老师。说明自己仍在学习，并保留用户资料中的姓名占位符；请求解答时必须加“若您方便”等低压力措辞，不得暗示导师有义务回复。只生成待用户审核的草稿，绝不声称已经发送。只能使用输入中的事实，尤其不能编造学校、专业、年级、项目、技能或成果。论文由AI分析；除非用户资料明确写明本人阅读经历，否则禁止写“我阅读了”“我精读了”“我研读了”“我认真研读了”，应写“我近期重点关注了……”或“我目前对……的理解是”。论文事实必须来自papers中的reading与selectedEvidence；selectedEvidence是优先依据，不得仅凭标题、常识或mentorProfile补写技术细节。必须保持术语边界，例如multi-view不等于multi-modal；若证据不足就降低表述强度。不要根据少量论文概括导师的整个职业轨迹，禁用“您的研究从……转向……”“研究轨迹”“工作重点转向”等判断；不写空泛吹捧、简历式研究总结或堆砌术语。研究内容必须有实质深度，个人思考不能只是重复摘要，不得把推测写成论文结论。结尾应表达愿意从论文复现或小规模对比实验开始，并说明自己仍在学习；只有输入支持时才可这样写。正文必须每个非空行恰好一个完整句子；sentenceBases 必须与正文按行一一对应、顺序一致，且每个 sentence 必须逐字等于对应正文行（包括标点），不得合并或改写。每句只标注唯一主要依据；跨论文思考可以引用两个P别名，但不得把推测写成论文结论。至少两个论文理解句必须使用 sourceType=paper 和对应 P 别名；唯一提问句必须使用 sourceType=question 和 Q1。sentenceBases的来源映射是硬规则：sourceType=user_profile只能使用U1，mentor_profile只能使用M1，paper只能使用P开头的别名，question只能使用Q1，template只能使用T1；不得跨类型引用。sourceIds只能逐字复制这些短别名，不得生成或复制UUID。" +
          EMAIL_DRAFT_SELF_INTRO_PATTERN +
          EMAIL_DRAFT_RHETORICAL_SPINE,
      },
      {
        role: "user",
        content: `生成${options.template.language}邮件草稿。主题要求：${options.template.subjectInstructions}\n正文要求：${options.template.bodyInstructions}\n输入JSON：${JSON.stringify(aliasedInput)}`,
      },
    ],
    schema: EmailDraftSchema,
    schemaName: "email_draft",
  });
  const reviewed = await generateStructuredJson({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    provider: options.provider,
    model,
    enableThinking: options.enableThinking,
    messages: [
      {
        role: "system",
        content:
          "你是学术邮件的最终事实审校员。对照输入中的paper.reading和selectedEvidence逐句检查初稿并输出一份完整修订稿。来源ID存在不代表句子正确：必须核对机制、结论、术语范围和比较对象。优先采用technicalSummary中更精确的表述；例如不要把“某方法是另一方法的特例或推广”粗略改写成简单替换。严格区分multi-view与multi-modal。个人思考必须明确为推测，且不得与mainResults或selectedEvidence冲突；若论文报告参数或计算开销相当，不得再把未经证据支持的计算开销写成首要风险，应选择方法接口、表征假设、数据分布或任务目标上的真实不确定性。保留尊敬、低压力、一个问号和研究深度。不得新增输入中没有的用户经历或论文事实。sentenceBases必须逐句对应修订后的正文。来源映射是硬规则：user_profile只能用U1，mentor_profile只能用M1，paper只能用P开头别名，question只能用Q1，template只能用T1。审校时还必须检查研究段严格遵循“论文理解→具体疑问→我的思考→请老师指正”，自己的思考出现在最终疑问之前，唯一疑问句包含已审核问题的核心含义并以“不知这样的理解是否准确”或同等谦逊表达收束；若用户没有本人阅读证据，删除“我认真研读了”等虚假第一人称经历。",
      },
      {
        role: "user",
        content: `输入JSON：${JSON.stringify(aliasedInput)}\n待审校初稿：${JSON.stringify(response.value)}`,
      },
    ],
    schema: EmailDraftSchema,
    schemaName: "email_draft_fact_checked",
  });
  return {
    draft: restoreDraftSourceReferences(reviewed.value, sourceIdByAlias),
    model,
    promptVersion: EMAIL_DRAFT_PROMPT_VERSION,
    usage: sumUsage(response.usage, reviewed.usage),
  };
}
