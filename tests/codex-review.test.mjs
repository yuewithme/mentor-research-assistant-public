import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  CodexMentorReviewImportSchema,
  materializeCodexDraft,
} from "../lib/codex-review.ts";

const profile = {
  overallSummary: "Summary",
  currentFocus: "Focus",
  researchStyle: "Style",
  facts: [],
  analyses: [],
  inferences: [],
  opportunities: [],
  uncertainties: [],
  themes: [
    {
      name: "Theme",
      description: "Description",
      startYear: 2024,
      lastActiveYear: 2025,
      trend: "growing",
      confidence: 90,
      paperIds: ["paper-1"],
    },
  ],
  timeline: [{ year: 2024, event: "Event", paperIds: ["paper-1"] }],
};

const question = {
  questionType: "cross_paper",
  questionText: "Question?",
  initialReasoning: "Reasoning",
  sourcePaperIds: ["paper-1"],
  evidenceIds: ["evidence-1"],
  answerStatus: "not_answered",
  alreadyAnsweredEvidenceIds: [],
  alreadyAnsweredRisk: 10,
  understandingErrorRisk: 10,
  answerEffort: "medium",
  firstEmailScore: 90,
};

test("Codex review materializes internal source IDs without accepting send state", () => {
  const parsed = CodexMentorReviewImportSchema.parse({
    profile,
    question,
    draft: {
      subject: "Subject",
      body: "Sentence.",
      sentenceBases: [
        {
          sentence: "Sentence.",
          sourceType: "paper",
          sourcePaperIds: ["paper-1"],
          explanation: "Grounded in the paper.",
        },
      ],
    },
  });
  const draft = materializeCodexDraft(parsed.draft, {
    userProfileId: "user-1",
    mentorProfileId: "profile-1",
    questionId: "question-1",
    templateId: "template-1",
  });

  assert.deepEqual(draft.sentenceBases[0].sourceIds, ["paper-1"]);
  assert.equal("reviewStatus" in parsed, false);
  assert.equal("contactStatus" in parsed, false);
  assert.equal("emailSent" in parsed, false);
});

test("Codex review rejects paper bases without paper IDs", () => {
  assert.throws(() =>
    CodexMentorReviewImportSchema.parse({
      profile,
      question,
      draft: {
        subject: "Subject",
        body: "Sentence.",
        sentenceBases: [
          {
            sentence: "Sentence.",
            sourceType: "paper",
            explanation: "Missing paper grounding.",
          },
        ],
      },
    }),
  );
});

test("Codex review route contains no email delivery capability", async () => {
  const source = await readFile(
    new URL(
      "../app/api/mentors/[mentorId]/codex-review/route.ts",
      import.meta.url,
    ),
    "utf8",
  );

  assert.doesNotMatch(source, /smtp|nodemailer|sendgrid|resend\.emails/i);
  assert.match(source, /selectedForEmail:\s*true/);
  assert.match(source, /emailSent:\s*false/);
  assert.match(source, /requiresHumanReview:\s*true/);
});
