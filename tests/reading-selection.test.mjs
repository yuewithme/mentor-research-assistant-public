import assert from "node:assert/strict";
import test from "node:test";
import {
  ResearchFieldPlanSchema,
  selectSixPapers,
} from "../lib/reading-selection.ts";

function paper(id, role, year, score, overrides = {}) {
  return {
    paperId: id,
    title: `Paper ${id}`,
    publicationYear: year,
    role,
    selectionScore: score,
    selectionReason:
      "This paper is representative of the selected research field.",
    impactEvidence: ["Representative method with traceable impact evidence."],
    sourceUrls: [`https://example.com/${id}`],
    citationCount: score,
    fullTextStatus: "available",
    attributionStatus: "confirmed",
    ...overrides,
  };
}

function plan(papers) {
  return ResearchFieldPlanSchema.parse({
    schemaVersion: "1",
    mentorId: "mentor-1",
    generatedBy: "codex",
    generatedAt: "2026-07-28T00:00:00.000Z",
    corpusPaperCount: papers.length,
    fields: [
      {
        id: "multimodal-agents",
        name: "Multimodal agents",
        description:
          "World models, multimodal state transitions, and agent decisions.",
        papers,
      },
    ],
  });
}

test("selects exactly three classic and three recent papers without review", () => {
  const result = selectSixPapers(
    plan([
      paper("c1", "classic", 2020, 95),
      paper("c2", "classic", 2021, 90),
      paper("c3", "classic", 2022, 85),
      paper("c4", "classic", 2019, 70),
      paper("r1", "recent", 2026, 95),
      paper("r2", "recent", 2025, 90),
      paper("r3", "recent", 2024, 85),
      paper("r4", "recent", 2025, 70),
    ]),
    "multimodal-agents",
  );

  assert.equal(result.status, "ready");
  assert.equal(result.requiresUserReview, false);
  assert.deepEqual(
    result.selectedPapers.map((item) => item.paperId),
    ["c1", "c2", "c3", "r1", "r2", "r3"],
  );
  assert.equal(
    result.selectedPapers.filter((item) => item.selectedAs === "classic")
      .length,
    3,
  );
  assert.equal(
    result.selectedPapers.filter((item) => item.selectedAs === "recent")
      .length,
    3,
  );
});

test("pauses only when the selected field cannot supply an eligible 3+3 set", () => {
  const result = selectSixPapers(
    plan([
      paper("c1", "classic", 2020, 95),
      paper("c2", "classic", 2021, 90, {
        fullTextStatus: "unavailable",
      }),
      paper("r1", "recent", 2026, 95),
      paper("r2", "recent", 2025, 90),
      paper("r3", "recent", 2024, 85, {
        attributionStatus: "uncertain",
      }),
    ]),
    "multimodal-agents",
  );

  assert.equal(result.status, "requires_intervention");
  assert.equal(result.requiresUserReview, true);
  assert.deepEqual(result.issues, [
    {
      code: "classic_candidates_insufficient",
      required: 3,
      available: 1,
    },
    {
      code: "recent_candidates_insufficient",
      required: 3,
      available: 2,
    },
  ]);
});

test("rejects duplicate paper IDs inside a field plan", () => {
  const parsed = ResearchFieldPlanSchema.safeParse({
    schemaVersion: "1",
    mentorId: "mentor-1",
    generatedBy: "codex",
    generatedAt: "2026-07-28T00:00:00.000Z",
    corpusPaperCount: 2,
    fields: [
      {
        id: "agents",
        name: "Agents",
        description: "A sufficiently detailed description of the field.",
        papers: [
          paper("same", "classic", 2020, 90),
          paper("same", "recent", 2026, 90),
        ],
      },
    ],
  });

  assert.equal(parsed.success, false);
});
