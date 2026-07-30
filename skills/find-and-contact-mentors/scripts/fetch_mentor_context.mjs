#!/usr/bin/env node

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) fail(`Missing value for ${name}.`);
  return value;
}

const mentorId = option("--mentor-id");
const questionId = option("--question-id");
const baseUrl = option("--base-url", "http://127.0.0.1:3000");
if (!mentorId) fail("--mentor-id is required.");

let root;
try {
  const parsed = new URL(baseUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    fail("--base-url must use http or https.");
  }
  root = parsed.toString().replace(/\/$/, "");
} catch {
  fail("--base-url must be a valid URL.");
}

async function getJson(path) {
  let response;
  try {
    response = await fetch(`${root}${path}`, {
      headers: { accept: "application/json" },
    });
  } catch {
    fail(`Could not reach ${root}.`);
  }
  if (!response.ok) fail(`${path} returned HTTP ${response.status}.`);
  return response.json();
}

const [exported, user] = await Promise.all([
  getJson(`/api/export/mentors/${encodeURIComponent(mentorId)}`),
  getJson("/api/user-profile"),
]);

const selected = exported.questions.filter(
  (question) =>
    question.reviewStatus !== "rejected" &&
    (questionId
      ? question.id === questionId
      : question.selectedForEmail === true),
);
if (selected.length !== 1) {
  fail(`Expected exactly one usable selected question, found ${selected.length}.`);
}

const question = selected[0];
const paperIds = new Set(question.sourcePaperIds);
const papers = exported.papers.filter((paper) => paperIds.has(paper.id));
const readings = exported.readings
  .filter((reading) => paperIds.has(reading.paperId))
  .sort((left, right) =>
    String(right.updatedAt).localeCompare(String(left.updatedAt)),
  );
const latestReadingByPaper = new Map();
for (const reading of readings) {
  if (!latestReadingByPaper.has(reading.paperId)) {
    latestReadingByPaper.set(reading.paperId, reading);
  }
}
const readingIds = new Set(
  [...latestReadingByPaper.values()].map((reading) => reading.id),
);
const evidence = exported.evidence.filter((item) =>
  readingIds.has(item.paperReadingId),
);

const packet = {
  generatedAt: new Date().toISOString(),
  coverage: {
    selectedPaperCount: papers.length,
    completedReadingCount: latestReadingByPaper.size,
    evidenceCount: evidence.length,
    warning:
      papers.length === latestReadingByPaper.size
        ? null
        : "At least one selected paper lacks a completed full-text reading.",
  },
  mentor: exported.mentor,
  userProfile: user.profile,
  researchProfile: exported.researchProfiles.at(-1) ?? null,
  selectedQuestion: question,
  papers: papers.map((paper) => {
    const reading = latestReadingByPaper.get(paper.id) ?? null;
    return {
      ...paper,
      reading,
      evidence: reading
        ? evidence.filter((item) => item.paperReadingId === reading.id)
        : [],
    };
  }),
  latestDraft:
    exported.emailDrafts
      .sort((left, right) =>
        String(right.updatedAt).localeCompare(String(left.updatedAt)),
      )
      .at(0) ?? null,
};

process.stdout.write(`${JSON.stringify(packet, null, 2)}\n`);
