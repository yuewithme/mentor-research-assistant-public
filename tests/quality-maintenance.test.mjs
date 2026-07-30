import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createResultCacheKey } from "../lib/cache-key.ts";
import { estimateModelCostUsdMicros } from "../lib/model-cost.ts";
import { evaluateQuality } from "../lib/quality/evaluator.ts";

test("cache identity includes PDF hash, model, and prompt version", () => {
  const base = {
    purpose: "paper_reading",
    inputHash: "ABC123",
    modelName: "gpt-5.6",
    promptVersion: "paper-reading-v1",
  };
  assert.equal(
    createResultCacheKey(base),
    "paper_reading:abc123:gpt-5.6:paper-reading-v1",
  );
  assert.notEqual(
    createResultCacheKey(base),
    createResultCacheKey({ ...base, modelName: "different-model" }),
  );
  assert.notEqual(
    createResultCacheKey(base),
    createResultCacheKey({ ...base, promptVersion: "paper-reading-v2" }),
  );
});

test("uses user-configured prices for auditable model cost estimates", () => {
  assert.equal(
    estimateModelCostUsdMicros(
      { inputTokens: 1000, outputTokens: 500 },
      {
        inputCostUsdMicrosPerMillion: 2_000_000,
        outputCostUsdMicrosPerMillion: 4_000_000,
      },
    ),
    4000,
  );
});

function regressionInput() {
  return {
    readingIds: ["reading-1"],
    evidenceReadingIds: ["reading-1"],
    knownPaperIds: ["paper-1"],
    knownEvidenceIds: ["evidence-1"],
    questions: [
      {
        sourcePaperIds: ["paper-1"],
        evidenceIds: ["evidence-1"],
        answerStatus: "not_answered",
        selectedForEmail: true,
      },
    ],
    drafts: [
      {
        sentenceBases: [{ sentence: "grounded" }],
        factualWarnings: [],
        firstPersonWarnings: [],
      },
    ],
    candidates: [{ sourceCount: 2 }],
  };
}

test("regression evaluator produces comparable core quality metrics", () => {
  const result = evaluateQuality(regressionInput());
  assert.equal(result.overallScore, 100);
  assert.equal(result.passedCount, 5);
  assert.deepEqual(
    result.metrics.map((metric) => metric.key),
    [
      "reading_evidence_coverage",
      "question_grounding",
      "selected_question_not_answered",
      "draft_claim_safety",
      "candidate_provenance",
    ],
  );
});

test("regression evaluator detects groundedness and safety degradation", () => {
  const input = regressionInput();
  input.questions[0].evidenceIds = ["unknown"];
  input.questions[0].answerStatus = "answered";
  input.drafts[0].firstPersonWarnings = ["unsupported claim"];
  const result = evaluateQuality(input);
  assert.ok(result.overallScore < 100);
  assert.equal(
    result.metrics.find((metric) => metric.key === "question_grounding")
      .passed,
    false,
  );
  assert.equal(
    result.metrics.find((metric) => metric.key === "draft_claim_safety")
      .passed,
    false,
  );
});

test("paper analysis checks cache before a paid model call", async () => {
  const source = await readFile(
    new URL("../lib/jobs/paper-analysis.ts", import.meta.url),
    "utf8",
  );
  assert.ok(source.indexOf("readResultCache") < source.indexOf("analyzePaperFromBytes({"));
  assert.match(source, /cacheHit \? null : result\.usage/);
  assert.match(source, /estimatedCostUsdMicros:\s*cacheHit\s*\?\s*0/);
});

test("backup omits secrets and deletion requires backup plus exact name", async () => {
  const [backup, deletion] = await Promise.all([
    readFile(
      new URL("../app/api/maintenance/backup/route.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../app/api/maintenance/mentors/[mentorId]/route.ts",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);
  assert.doesNotMatch(backup, /OPENAI_API_KEY|OPENALEX_API_KEY/);
  assert.match(backup, /不包含PDF二进制正文或任何API密钥/);
  assert.match(deletion, /backupAcknowledged:\s*z\.literal\(true\)/);
  assert.match(deletion, /confirmation !== mentor\.name/);
  assert.match(deletion, /runtime\.FILES\?\.delete/);
  assert.match(deletion, /delete\(analysisJobs\)/);
  assert.match(deletion, /delete\(sourceRecords\)/);
  assert.match(deletion, /delete\(resultCaches\)/);
});
