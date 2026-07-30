import assert from "node:assert/strict";
import test from "node:test";
import {
  isFirstEmailEligible,
  restoreQuestionReferences,
  selectFirstEmailQuestion,
  validateGeneratedQuestions,
} from "../lib/ai/question-generator.ts";

function question(overrides = {}) {
  return {
    questionType: "method_choice",
    questionText: "在资源受限场景下，为什么选择这种训练目标？",
    initialReasoning: "我的理解是该目标减少了额外标注需求。",
    sourcePaperIds: ["paper-1"],
    evidenceIds: ["evidence-1"],
    answerStatus: "not_answered",
    alreadyAnsweredEvidenceIds: [],
    alreadyAnsweredRisk: 20,
    understandingErrorRisk: 20,
    answerEffort: "medium",
    firstEmailScore: 85,
    ...overrides,
  };
}

test("only recommends grounded low-risk questions for a first email", () => {
  assert.equal(isFirstEmailEligible(question()), true);
  assert.equal(
    isFirstEmailEligible(question({ answerStatus: "answered" })),
    false,
  );
  assert.equal(
    isFirstEmailEligible(question({ alreadyAnsweredRisk: 40 })),
    false,
  );
  assert.equal(
    isFirstEmailEligible(question({ understandingErrorRisk: 40 })),
    false,
  );
  assert.equal(isFirstEmailEligible(question({ answerEffort: "high" })), false);
  assert.equal(isFirstEmailEligible(question({ firstEmailScore: 74 })), false);
});

test("automatically selects the strongest eligible first-email question", () => {
  const selected = selectFirstEmailQuestion([
    question({ questionText: "low score", firstEmailScore: 78 }),
    question({
      questionText: "high risk",
      firstEmailScore: 99,
      understandingErrorRisk: 50,
    }),
    question({
      questionText: "best eligible",
      firstEmailScore: 92,
      understandingErrorRisk: 15,
    }),
  ]);

  assert.equal(selected?.questionText, "best eligible");
  assert.equal(
    selectFirstEmailQuestion([
      question({ answerStatus: "answered" }),
      question({ answerEffort: "high" }),
    ]),
    null,
  );
});

test("accepts only paper and evidence references from the analyzed corpus", () => {
  const value = question();
  assert.deepEqual(
    validateGeneratedQuestions(
      [value],
      new Set(["paper-1"]),
      new Set(["evidence-1"]),
    ),
    [value],
  );
  assert.throws(
    () =>
      validateGeneratedQuestions(
        [question({ sourcePaperIds: ["missing-paper"] })],
        new Set(["paper-1"]),
        new Set(["evidence-1"]),
      ),
    /unknown paper/,
  );
  assert.throws(
    () =>
      validateGeneratedQuestions(
        [question({ evidenceIds: ["missing-evidence"] })],
        new Set(["paper-1"]),
        new Set(["evidence-1"]),
      ),
    /unknown evidence/,
  );
});

test("rejects contradictory answered-status assessments", () => {
  assert.throws(
    () =>
      validateGeneratedQuestions(
        [
          question({
            answerStatus: "not_answered",
            alreadyAnsweredEvidenceIds: ["evidence-1"],
          }),
        ],
        new Set(["paper-1"]),
        new Set(["evidence-1"]),
      ),
    /cannot include answer evidence/,
  );
  assert.throws(
    () =>
      validateGeneratedQuestions(
        [question({ answerStatus: "answered", firstEmailScore: 31 })],
        new Set(["paper-1"]),
        new Set(["evidence-1"]),
      ),
    /cannot receive a high email score/,
  );
});

test("restores short model aliases to exact paper and evidence IDs", () => {
  const restored = restoreQuestionReferences(
    [
      question({
        sourcePaperIds: ["P1"],
        evidenceIds: ["E1"],
        alreadyAnsweredEvidenceIds: ["E2"],
        answerStatus: "partially_answered",
      }),
    ],
    new Map([["P1", "paper-uuid-with-many-segments"]]),
    new Map([
      ["E1", "evidence-uuid-1"],
      ["E2", "evidence-uuid-2"],
    ]),
  );

  assert.deepEqual(restored[0].sourcePaperIds, [
    "paper-uuid-with-many-segments",
  ]);
  assert.deepEqual(restored[0].evidenceIds, ["evidence-uuid-1"]);
  assert.deepEqual(restored[0].alreadyAnsweredEvidenceIds, [
    "evidence-uuid-2",
  ]);
  assert.throws(
    () =>
      restoreQuestionReferences(
        [question({ sourcePaperIds: ["P404"] })],
        new Map([["P1", "paper-1"]]),
        new Map([["E1", "evidence-1"]]),
      ),
    /unknown paper alias/,
  );
});
