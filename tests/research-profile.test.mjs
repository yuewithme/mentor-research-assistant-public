import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PAPERS_PER_PROFILE_PASS,
  restoreProfilePaperReferences,
  validateProfileReferences,
} from "../lib/ai/research-profile.ts";

function profile(overrides = {}) {
  return {
    overallSummary: "summary",
    currentFocus: "focus",
    researchStyle: "style",
    facts: [],
    analyses: [],
    inferences: [],
    opportunities: [],
    uncertainties: [],
    themes: [
      {
        name: "Theme",
        description: "Description",
        startYear: 2022,
        lastActiveYear: 2026,
        trend: "growing",
        confidence: 90,
        paperIds: ["paper-1"],
      },
    ],
    timeline: [{ year: 2022, event: "Started", paperIds: ["paper-1"] }],
    ...overrides,
  };
}

test("uses hierarchical aggregation after thirty papers", () => {
  assert.equal(MAX_PAPERS_PER_PROFILE_PASS, 30);
});

test("accepts only profile references from the completed corpus", () => {
  const value = profile();
  assert.equal(
    validateProfileReferences(value, new Set(["paper-1"])),
    value,
  );
  assert.throws(
    () => validateProfileReferences(value, new Set(["paper-2"])),
    /unknown paper/,
  );
});

test("rejects impossible theme year ranges", () => {
  const value = profile({
    themes: [
      {
        ...profile().themes[0],
        startYear: 2027,
        lastActiveYear: 2020,
      },
    ],
  });
  assert.throws(
    () => validateProfileReferences(value, new Set(["paper-1"])),
    /invalid year range/,
  );
});

test("restores short model aliases to exact paper IDs", () => {
  const value = profile({
    themes: [{ ...profile().themes[0], paperIds: ["P1"] }],
    timeline: [{ year: 2022, event: "Started", paperIds: ["P1"] }],
  });
  const restored = restoreProfilePaperReferences(
    value,
    new Map([["P1", "7e35bbbf-36bb-4315-b4e4-ab10d45716d8"]]),
  );
  assert.deepEqual(restored.themes[0].paperIds, [
    "7e35bbbf-36bb-4315-b4e4-ab10d45716d8",
  ]);
  assert.deepEqual(restored.timeline[0].paperIds, [
    "7e35bbbf-36bb-4315-b4e4-ab10d45716d8",
  ]);
});
