import assert from "node:assert/strict";
import test from "node:test";
import {
  chunkParsedPdf,
  partitionGroundedObservations,
  resolveEvidenceReferences,
  validateReadingAgainstParsedPdf,
} from "../lib/ai/parsed-paper-reading.ts";

function document() {
  return {
    schemaVersion: "1",
    parser: "paddleocr-ppstructurev3",
    parserVersion: "3.7.0",
    sourceSha256: "a".repeat(64),
    fileName: "paper.pdf",
    pageCount: 3,
    pages: [1, 2, 3].map((pageNumber) => ({
      pageNumber,
      text: `Page ${pageNumber} exact evidence text.`,
      blocks: [
        {
          kind: "text",
          text: `Page ${pageNumber} exact evidence text.`,
          bbox: null,
        },
      ],
    })),
    warnings: [],
  };
}

function reading(overrides = {}) {
  return {
    researchProblem: "problem",
    motivation: "motivation",
    priorLimitations: "prior",
    methodSummary: "method",
    experimentSummary: "experiment",
    mainResults: "result",
    claimedContributions: ["contribution"],
    assumptions: ["assumption"],
    limitations: ["limitation"],
    futureWork: ["future"],
    plainSummary: "plain",
    technicalSummary: "technical",
    uncertainties: [],
    evidence: [
      {
        claimType: "research_problem",
        claimText: "problem",
        pageNumber: 1,
        section: "Introduction",
        locator: "",
        evidenceExcerpt: "Page 1 exact evidence text.",
        confidence: 90,
      },
      {
        claimType: "method",
        claimText: "method",
        pageNumber: 2,
        section: "Method",
        locator: "",
        evidenceExcerpt: "Page 2 exact evidence text.",
        confidence: 90,
      },
      {
        claimType: "result",
        claimText: "result",
        pageNumber: 3,
        section: "Results",
        locator: "",
        evidenceExcerpt: "Page 3 exact evidence text.",
        confidence: 90,
      },
    ],
    ...overrides,
  };
}

test("chunks only at page boundaries and preserves page markers", () => {
  const chunks = chunkParsedPdf(document(), 70);
  assert.equal(chunks.length, 3);
  assert.deepEqual(
    chunks.map((chunk) => [chunk.startPage, chunk.endPage]),
    [
      [1, 1],
      [2, 2],
      [3, 3],
    ],
  );
  assert.match(chunks[1].content, /\[PAGE 2\]/);
});

test("accepts only verbatim evidence from the referenced page", () => {
  const value = reading();
  assert.equal(validateReadingAgainstParsedPdf(value, document()), value);
  assert.throws(
    () =>
      validateReadingAgainstParsedPdf(
        reading({
          evidence: reading().evidence.map((item, index) =>
            index === 0
              ? { ...item, evidenceExcerpt: "paraphrased evidence" }
              : item,
          ),
        }),
        document(),
      ),
    /not present on page 1/,
  );
});

test("rejects evidence for a page outside the parsed document", () => {
  assert.throws(
    () =>
      validateReadingAgainstParsedPdf(
        reading({
          evidence: reading().evidence.map((item, index) =>
            index === 2 ? { ...item, pageNumber: 4 } : item,
          ),
        }),
        document(),
      ),
    /missing page 4/,
  );
});

test("hydrates immutable excerpts from selected evidence IDs", () => {
  const observations = [
    {
      id: "observation-1",
      claimType: "method",
      claimText: "method",
      pageNumber: 2,
      section: "Method",
      evidenceExcerpt: "Page 2 exact evidence text.",
      confidence: 90,
    },
  ];
  assert.deepEqual(resolveEvidenceReferences(["observation-1"], observations), [
    {
      claimType: "method",
      claimText: "method",
      pageNumber: 2,
      section: "Method",
      locator: "observation:observation-1",
      evidenceExcerpt: "Page 2 exact evidence text.",
      confidence: 90,
    },
  ]);
  assert.throws(
    () => resolveEvidenceReferences(["missing"], observations),
    /unknown evidence/,
  );
});

test("removes paraphrased chunk observations before synthesis", () => {
  const observations = [
    {
      claimType: "method",
      claimText: "method",
      pageNumber: 2,
      section: "Method",
      evidenceExcerpt: "Page 2 exact evidence text.",
      confidence: 90,
    },
    {
      claimType: "result",
      claimText: "result",
      pageNumber: 3,
      section: "Results",
      evidenceExcerpt: "a paraphrase that does not occur",
      confidence: 80,
    },
  ];
  const { grounded, rejected } = partitionGroundedObservations(
    observations,
    document(),
  );
  assert.deepEqual(grounded, [observations[0]]);
  assert.deepEqual(rejected, [observations[1]]);
});
