import { EMAIL_DRAFT_PROMPT_VERSION } from "@/lib/ai/email-draft";
import { PAPER_READING_PROMPT_VERSION } from "@/lib/ai/paper-reading";
import { QUESTION_PROMPT_VERSION } from "@/lib/ai/question-generator";
import { RESEARCH_PROFILE_PROMPT_VERSION } from "@/lib/ai/research-profile";

export const PROMPT_REGISTRY = [
  {
    workflow: "paper_reading",
    version: PAPER_READING_PROMPT_VERSION,
    regenerateLabel: "重新精读指定论文",
  },
  {
    workflow: "research_profile",
    version: RESEARCH_PROFILE_PROMPT_VERSION,
    regenerateLabel: "重新生成导师画像",
  },
  {
    workflow: "question_generation",
    version: QUESTION_PROMPT_VERSION,
    regenerateLabel: "重新生成问题候选",
  },
  {
    workflow: "email_draft",
    version: EMAIL_DRAFT_PROMPT_VERSION,
    regenerateLabel: "生成新的邮件草稿版本",
  },
] as const;
