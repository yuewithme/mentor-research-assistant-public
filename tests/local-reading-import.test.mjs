import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ParsedPaperReadingArtifactSchema } from "../lib/ai/parsed-paper-reading.ts";

test("local reading artifact binds the reading to one PDF hash", () => {
  const artifact = {
    model: "qwen3.7-plus",
    promptVersion: "parsed-paper-reading-v1",
    reading: {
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
          locator: "observation:1",
          evidenceExcerpt: "exact",
          confidence: 90,
        },
        {
          claimType: "method",
          claimText: "method",
          pageNumber: 2,
          section: "Method",
          locator: "observation:2",
          evidenceExcerpt: "exact",
          confidence: 90,
        },
        {
          claimType: "result",
          claimText: "result",
          pageNumber: 3,
          section: "Results",
          locator: "observation:3",
          evidenceExcerpt: "exact",
          confidence: 90,
        },
      ],
    },
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    chunkCount: 1,
    sourceSha256: "a".repeat(64),
  };
  assert.equal(
    ParsedPaperReadingArtifactSchema.parse(artifact).sourceSha256,
    "a".repeat(64),
  );
  assert.throws(
    () =>
      ParsedPaperReadingArtifactSchema.parse({
        ...artifact,
        sourceSha256: "not-a-hash",
      }),
    /Invalid string/,
  );
});

test("reading import route revalidates evidence and starts no downstream action", async () => {
  const route = await readFile(
    new URL(
      "../app/api/papers/[paperId]/reading/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(route, /artifact\.sourceSha256 !== document\.sourceSha256/);
  assert.match(route, /validateReadingAgainstParsedPdf/);
  assert.match(route, /registered_pdf_hash_mismatch/);
  assert.match(route, /EVIDENCE_INSERT_BATCH_SIZE = 10/);
  assert.match(route, /await db\.batch/);
  assert.match(route, /downstreamStarted:\s*false/);
  assert.match(route, /requiresHumanReview:\s*true/);
  assert.doesNotMatch(route, /generateResearchProfile|generateQuestion|generateEmail/);
});
