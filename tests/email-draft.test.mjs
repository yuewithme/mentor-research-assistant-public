import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import {
  EMAIL_DRAFT_RHETORICAL_SPINE,
  EMAIL_DRAFT_SELF_INTRO_PATTERN,
  canMarkManuallySent,
  canMarkReplied,
  deriveChineseMentorSalutation,
  restoreDraftSourceReferences,
  selectSingleQuestionForDraft,
  validateDraftGrounding,
} from "../lib/ai/email-draft.ts";
import { BUILTIN_EMAIL_TEMPLATE } from "../lib/email-template.ts";

const sourceIds = {
  user_profile: new Set(["user-1"]),
  mentor_profile: new Set(["profile-1"]),
  paper: new Set(["paper-1"]),
  question: new Set(["question-1"]),
  template: new Set(["template-1"]),
};

function draft(overrides = {}) {
  return {
    subject: "关于论文方法选择的一个请教",
    body: "老师您好。\n我理解论文使用稀疏监督是为了减少标注成本。\n我想请教这一选择在新场景中的边界？",
    sentenceBases: [
      {
        sentence: "老师您好。",
        sourceType: "template",
        sourceIds: ["template-1"],
        explanation: "模板问候语",
      },
      {
        sentence: "我理解论文使用稀疏监督是为了减少标注成本。",
        sourceType: "paper",
        sourceIds: ["paper-1"],
        explanation: "论文方法与结果",
      },
      {
        sentence: "我想请教这一选择在新场景中的边界？",
        sourceType: "question",
        sourceIds: ["question-1"],
        explanation: "用户审核的问题",
      },
    ],
    ...overrides,
  };
}

test("accepts a fully grounded one-question draft", () => {
  assert.deepEqual(validateDraftGrounding(draft(), sourceIds), {
    factualWarnings: [],
    firstPersonWarnings: [],
    valid: true,
  });
});

test("rejects unsupported first-person achievements and unknown sources", () => {
  const value = draft({
    body: "我已经发表过相关论文。\n我想请教这一选择在新场景中的边界？",
    sentenceBases: [
      {
        sentence: "我已经发表过相关论文。",
        sourceType: "paper",
        sourceIds: ["missing-paper"],
        explanation: "错误地把导师论文当成用户经历",
      },
      {
        sentence: "我想请教这一选择在新场景中的边界？",
        sourceType: "question",
        sourceIds: ["question-1"],
        explanation: "用户审核的问题",
      },
    ],
  });
  const result = validateDraftGrounding(value, sourceIds);
  assert.equal(result.valid, false);
  assert.match(result.factualWarnings.join("\n"), /未知paper来源/);
  assert.match(result.firstPersonWarnings.join("\n"), /没有用户资料依据/);
});

test("rejects a first-person paper-reading claim not backed by the user profile", () => {
  const value = draft({
    body:
      "老师您好。\n我阅读了这篇论文并理解其稀疏监督目标。\n我想请教这一选择在新场景中的边界？",
    sentenceBases: [
      draft().sentenceBases[0],
      {
        sentence: "我阅读了这篇论文并理解其稀疏监督目标。",
        sourceType: "paper",
        sourceIds: ["paper-1"],
        explanation: "AI错误地替用户声称亲自阅读",
      },
      draft().sentenceBases[2],
    ],
  });
  const result = validateDraftGrounding(value, sourceIds);
  assert.equal(result.valid, false);
  assert.match(result.firstPersonWarnings.join("\n"), /没有用户资料依据/);
});

test("derives a verified Chinese surname salutation", () => {
  assert.equal(
    deriveChineseMentorSalutation("Xi Li", ["李玺", "Li Xi"]),
    "李老师",
  );
  assert.equal(
    deriveChineseMentorSalutation("Ouyang Ming", ["欧阳明"]),
    "欧阳老师",
  );
  assert.equal(deriveChineseMentorSalutation("Jane Smith", []), null);
});

test("requires exactly one question in a first-contact draft", () => {
  const value = draft({
    body:
      "老师您好。\n我理解论文使用稀疏监督是为了减少标注成本。\n这一选择在新场景中的边界是什么？\n您是否方便再推荐一篇论文？",
    sentenceBases: [
      ...draft().sentenceBases,
      {
        sentence: "您是否方便再推荐一篇论文？",
        sourceType: "question",
        sourceIds: ["question-1"],
        explanation: "不应加入的第二个问题",
      },
    ],
  });
  const result = validateDraftGrounding(value, sourceIds);
  assert.equal(result.valid, false);
  assert.match(result.factualWarnings.join("\n"), /只能包含一个问句/);
});

test("can require an explicit research reflection beyond paper summary", () => {
  const missing = validateDraftGrounding(draft(), sourceIds, {
    requireResearchReflection: true,
  });
  assert.equal(missing.valid, false);
  assert.match(missing.factualWarnings.join("\n"), /缺少.*研究思考/);

  const reflected = draft({
    body:
      "老师您好。\n我理解论文使用稀疏监督是为了减少标注成本。\n我的初步思考是，这种目标可能在跨域场景中受到标注分布变化的影响。\n我想请教这一选择在新场景中的边界？",
    sentenceBases: [
      draft().sentenceBases[0],
      draft().sentenceBases[1],
      {
        sentence:
          "我的初步思考是，这种目标可能在跨域场景中受到标注分布变化的影响。",
        sourceType: "paper",
        sourceIds: ["paper-1"],
        explanation: "由论文方法自然引出的待验证思考",
      },
      draft().sentenceBases[2],
    ],
  });
  assert.equal(
    validateDraftGrounding(reflected, sourceIds, {
      requireResearchReflection: true,
    }).valid,
    true,
  );
});

test("built-in student template encodes respectful low-pressure etiquette", () => {
  assert.equal(BUILTIN_EMAIL_TEMPLATE.id, "builtin-first-contact-v7");
  assert.match(
    BUILTIN_EMAIL_TEMPLATE.subjectInstructions,
    /一位本科生关于.*具体研究方向.*的请教/,
  );
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /本科生/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /若您方便/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /您的研究从A转向B/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /不要重复摘要/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /跨论文思考/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /工作重点转向/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /只有一个问号/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /不使用.*期待您的回复/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /preferredSalutation/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /我阅读了/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /420至680/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /可验证假设/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /失效原因/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /一篇.*主论文/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /我目前对.*理解是/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /不知这样的理解是否准确/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /先写自己的思考/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /我认真研读了/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /姓名、学校、年级、城市/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /AI辅助检索/);
  assert.match(BUILTIN_EMAIL_TEMPLATE.bodyInstructions, /小规模对比实验/);
});

test("email prompt follows understanding-question-thinking-correction order", () => {
  const understanding = EMAIL_DRAFT_RHETORICAL_SPINE.indexOf("论文理解");
  const question = EMAIL_DRAFT_RHETORICAL_SPINE.indexOf("具体疑问");
  const thinking = EMAIL_DRAFT_RHETORICAL_SPINE.indexOf("我的思考");
  const correction = EMAIL_DRAFT_RHETORICAL_SPINE.indexOf("请老师指正");
  assert.ok(understanding >= 0);
  assert.ok(understanding < question);
  assert.ok(question < thinking);
  assert.ok(thinking < correction);
  assert.match(EMAIL_DRAFT_RHETORICAL_SPINE, /不能只把问题抛给导师/);
  assert.match(EMAIL_DRAFT_RHETORICAL_SPINE, /不得把AI阅读冒充为本人经历/);
});

test("email prompt preserves the approved self-introduction across mentors", () => {
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /姓名与本科院校年级/);
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /当前城市/);
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /真实技术实践/);
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /AI辅助发现论文/);
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /事实未变化时保持稳定/);
  assert.match(EMAIL_DRAFT_SELF_INTRO_PATTERN, /兴趣方向.*随导师调整/);
});

test("requires exactly one selected non-rejected question", () => {
  const selected = {
    id: "question-1",
    selectedForEmail: true,
    reviewStatus: "kept",
  };
  assert.equal(selectSingleQuestionForDraft([selected]), selected);
  assert.throws(() => selectSingleQuestionForDraft([]), /Exactly one/);
  assert.throws(
    () => selectSingleQuestionForDraft([selected, { ...selected, id: "question-2" }]),
    /Exactly one/,
  );
  assert.throws(
    () =>
      selectSingleQuestionForDraft([
        { ...selected, reviewStatus: "rejected" },
      ]),
    /Exactly one/,
  );
});

test("manual sent status requires prior human review", () => {
  assert.equal(canMarkManuallySent("draft"), false);
  assert.equal(canMarkManuallySent("rejected"), false);
  assert.equal(canMarkManuallySent("reviewed"), true);
  assert.equal(canMarkReplied("not_contacted"), false);
  assert.equal(canMarkReplied("sent_manual"), true);
});

test("restores short draft source aliases to exact IDs", () => {
  const value = draft({
    sentenceBases: [
      {
        sentence: "老师您好。",
        sourceType: "template",
        sourceIds: ["T1"],
        explanation: "模板问候语",
      },
      {
        sentence: "我理解论文使用稀疏监督是为了减少标注成本。",
        sourceType: "paper",
        sourceIds: ["P1"],
        explanation: "论文方法与结果",
      },
      {
        sentence: "我想请教这一选择在新场景中的边界？",
        sourceType: "question",
        sourceIds: ["Q1"],
        explanation: "用户审核的问题",
      },
    ],
  });
  const restored = restoreDraftSourceReferences(value, {
    user_profile: new Map([["U1", "user-1"]]),
    mentor_profile: new Map([["M1", "profile-1"]]),
    paper: new Map([["P1", "paper-1"]]),
    question: new Map([["Q1", "question-1"]]),
    template: new Map([["T1", "template-1"]]),
  });
  assert.deepEqual(restored.sentenceBases.map((basis) => basis.sourceIds), [
    ["template-1"],
    ["paper-1"],
    ["question-1"],
  ]);
  assert.throws(
    () =>
      restoreDraftSourceReferences(value, {
        user_profile: new Map(),
        mentor_profile: new Map(),
        paper: new Map(),
        question: new Map(),
        template: new Map(),
      }),
    /unknown template alias/,
  );
});

test("contains no email delivery endpoint or dependency", async () => {
  const apiRoot = new URL("../app/api/", import.meta.url);
  const entries = await readdir(apiRoot, { recursive: true, withFileTypes: true });
  const routeFiles = entries
    .filter((entry) => entry.isFile() && entry.name === "route.ts")
    .map((entry) => join(entry.parentPath, entry.name));
  const packageJson = await readFile(
    new URL("../package.json", import.meta.url),
    "utf8",
  );
  const routeSources = await Promise.all(
    routeFiles.map((path) => readFile(path, "utf8")),
  );
  const deliveryPattern =
    /nodemailer|sendgrid|mailgun|postmark|resend\.(?:emails|messages)|transport\.send|smtp/i;
  assert.doesNotMatch(packageJson, deliveryPattern);
  assert.doesNotMatch(routeSources.join("\n"), deliveryPattern);
});

test("draft generation hydrates selected papers with readings and evidence", async () => {
  const routeSource = await readFile(
    new URL("../app/api/mentors/[mentorId]/draft/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(routeSource, /paperReadings\.technicalSummary/);
  assert.match(routeSource, /question\.evidenceIds/);
  assert.match(routeSource, /selectedEvidence/);
  assert.match(routeSource, /papers: groundedPaperRows/);
});

test("email generation includes a second evidence-based fact-check pass", async () => {
  const source = await readFile(
    new URL("../lib/ai/email-draft.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /最终事实审校员/);
  assert.match(source, /email_draft_fact_checked/);
  assert.match(source, /technicalSummary/);
  assert.match(source, /multi-view与multi-modal/);
  assert.match(source, /sumUsage\(response\.usage, reviewed\.usage\)/);
});
