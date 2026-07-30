import { z } from "zod";
import { EmailDraftSchema } from "./ai/email-draft.ts";
import { QuestionSchema } from "./ai/question-generator.ts";
import { ResearchProfileSchema } from "./ai/research-profile.ts";

const CodexSentenceBasisSchema = z
  .object({
    sentence: z.string().min(1),
    sourceType: z.enum([
      "user_profile",
      "mentor_profile",
      "paper",
      "question",
      "template",
    ]),
    sourcePaperIds: z.array(z.string().min(1)).default([]),
    explanation: z.string().min(1),
  })
  .superRefine((basis, context) => {
    if (basis.sourceType === "paper" && !basis.sourcePaperIds.length) {
      context.addIssue({
        code: "custom",
        message: "Paper-grounded sentences require at least one paper ID.",
        path: ["sourcePaperIds"],
      });
    }
    if (basis.sourceType !== "paper" && basis.sourcePaperIds.length) {
      context.addIssue({
        code: "custom",
        message: "Only paper-grounded sentences may include paper IDs.",
        path: ["sourcePaperIds"],
      });
    }
  });

export const CodexMentorReviewImportSchema = z.object({
  modelName: z.string().min(1).default("codex-primary-agent"),
  promptVersion: z.string().min(1).default("codex-mentor-review-v1"),
  profile: ResearchProfileSchema,
  question: QuestionSchema,
  draft: z.object({
    subject: z.string().min(1).max(160),
    body: z.string().min(1).max(6000),
    sentenceBases: z.array(CodexSentenceBasisSchema).min(1),
  }),
});

export type CodexMentorReviewImport = z.infer<
  typeof CodexMentorReviewImportSchema
>;

export function materializeCodexDraft(
  draft: CodexMentorReviewImport["draft"],
  ids: {
    userProfileId: string;
    mentorProfileId: string;
    questionId: string;
    templateId: string;
  },
) {
  return EmailDraftSchema.parse({
    subject: draft.subject,
    body: draft.body,
    sentenceBases: draft.sentenceBases.map((basis) => ({
      sentence: basis.sentence,
      sourceType: basis.sourceType,
      sourceIds:
        basis.sourceType === "paper"
          ? basis.sourcePaperIds
          : basis.sourceType === "user_profile"
            ? [ids.userProfileId]
            : basis.sourceType === "mentor_profile"
              ? [ids.mentorProfileId]
              : basis.sourceType === "question"
                ? [ids.questionId]
                : [ids.templateId],
      explanation: basis.explanation,
    })),
  });
}
