import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  collectCrossrefPublications,
  collectDblpPublications,
  collectOpenAlexPublications,
  mergePublicationCandidates,
  publicationCoverage,
} from "../lib/publications/academic-sources.ts";
import { scoreAcademicSource } from "../lib/sources/quality.ts";

function json(value) {
  return new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
}

test("source quality rewards stable identity and penalizes ambiguity", () => {
  const strong = scoreAcademicSource({
    sourceName: "openalex",
    hasStableAuthorId: true,
    hasOrcid: true,
    exactNameMatch: true,
    institutionMatch: true,
    topicMatch: true,
    multipleWorks: true,
  });
  const ambiguous = scoreAcademicSource({
    sourceName: "dblp",
    exactNameMatch: true,
    multipleWorks: true,
    ambiguousIdentity: true,
  });
  assert.ok(strong.score > ambiguous.score);
  assert.match(strong.reasons.join(" "), /ORCID/);
  assert.equal(ambiguous.penalties, 15);
});

test("collects OpenAlex works only when the mentor is an exact author", async () => {
  let requested;
  const result = await collectOpenAlexPublications({
    apiKey: "test-key",
    authorId: "A1",
    mentorName: "Wei Zhang",
    institution: "Zhejiang University",
    fetcher: async (input) => {
      requested = new URL(input);
      return json({
        meta: { count: 2 },
        results: [
          {
            id: "https://openalex.org/W1",
            doi: "https://doi.org/10.1/example",
            title: "Grounded AI",
            publication_year: 2025,
            type: "article",
            abstract_inverted_index: {
              A: [0],
              grounded: [1],
              abstract: [2],
            },
            primary_location: {
              landing_page_url: "https://example.org/paper",
              pdf_url: "https://example.org/paper.pdf",
              source: { display_name: "AI Journal" },
            },
            authorships: [
              {
                author: {
                  id: "https://openalex.org/A1",
                  display_name: "Wei Zhang",
                  orcid: "https://orcid.org/0000-0001-0000-0001",
                },
                institutions: [{ display_name: "Zhejiang University" }],
              },
            ],
          },
          {
            id: "https://openalex.org/W2",
            title: "Wrong author",
            authorships: [
              { author: { display_name: "Wei Zhang Jr." }, institutions: [] },
            ],
          },
        ],
      });
    },
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].abstract, "A grounded abstract");
  assert.equal(result.candidates[0].fullTextStatus, "available");
  assert.equal(requested.searchParams.get("filter"), "author.id:A1");
  assert.equal(requested.searchParams.get("api_key"), "test-key");
});

test("Crossref uses ORCID and DBLP keeps only exact-name authors", async () => {
  let crossrefUrl;
  const crossref = await collectCrossrefPublications({
    mentorName: "Wei Zhang",
    institution: "Zhejiang University",
    orcid: "https://orcid.org/0000-0001-0000-0001",
    fetcher: async (input) => {
      crossrefUrl = new URL(input);
      return json({
        message: {
          "total-results": 1,
          items: [
            {
              DOI: "10.1/example",
              URL: "https://doi.org/10.1/example",
              title: ["Grounded AI"],
              type: "journal-article",
              author: [
                {
                  given: "Wei",
                  family: "Zhang",
                  ORCID: "https://orcid.org/0000-0001-0000-0001",
                },
              ],
              "container-title": ["AI Journal"],
              published: { "date-parts": [[2025, 1, 1]] },
            },
          ],
        },
      });
    },
  });
  assert.equal(
    crossrefUrl.searchParams.get("filter"),
    "orcid:0000-0001-0000-0001",
  );
  assert.equal(crossref.candidates.length, 1);

  const dblp = await collectDblpPublications({
    mentorName: "Wei Zhang",
    fetcher: async () =>
      json({
        result: {
          hits: {
            "@total": "2",
            hit: [
              {
                info: {
                  authors: { author: [{ text: "Wei Zhang" }, { text: "Ada Li" }] },
                  title: "Grounded AI",
                  venue: "AIConf",
                  year: "2025",
                  type: "Conference and Workshop Papers",
                  key: "conf/ai/zhang25",
                  doi: "10.1/example",
                  ee: "https://example.org/paper",
                  url: "db/conf/ai/zhang25",
                },
              },
              {
                info: {
                  authors: { author: { text: "Wei Zhang Jr." } },
                  title: "Wrong author",
                },
              },
            ],
          },
        },
      }),
  });
  assert.equal(dblp.candidates.length, 1);
  assert.equal(dblp.candidates[0].mentorAuthorPosition, 1);
  assert.ok(dblp.candidates[0].sourceQualityScore > 0);

  const [merged] = mergePublicationCandidates([
    crossref.candidates,
    dblp.candidates,
  ]);
  assert.equal(merged.sources.length, 2);
  assert.ok(merged.mentorIdentityConfidence > 78);
});

test("retries a transient DBLP failure without retrying forever", async () => {
  let requests = 0;
  const result = await collectDblpPublications({
    mentorName: "Wei Zhang",
    fetcher: async () => {
      requests += 1;
      if (requests === 1) return new Response("", { status: 503 });
      return json({ result: { hits: { "@total": "0", hit: [] } } });
    },
  });
  assert.equal(requests, 2);
  assert.equal(result.candidates.length, 0);
});

test("keeps same-title records separate when DOI values conflict", async () => {
  const make = (doi, sourceName) => ({
    title: "Same title",
    abstract: "",
    doi,
    publicationYear: 2025,
    venue: "",
    authors: ["Wei Zhang"],
    mentorAuthorPosition: 1,
    mentorIdentityConfidence: 80,
    versionType: "unknown",
    sourceUrl: `https://doi.org/${doi}`,
    fullTextStatus: "unknown",
    sourceQualityScore: 80,
    identityConflicts: [],
    sources: [
      {
        sourceName,
        sourceId: doi,
        sourceUrl: `https://doi.org/${doi}`,
        retrievedAt: new Date().toISOString(),
        quality: scoreAcademicSource({
          sourceName,
          exactNameMatch: true,
          hasStableAuthorId: true,
        }),
      },
    ],
  });
  const merged = mergePublicationCandidates([
    [make("10.1/a", "crossref")],
    [make("10.1/b", "openalex")],
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged.every((item) => item.identityConflicts.length === 1), true);
});

test("coverage is explicit and collection route never imports or analyzes", async () => {
  const coverage = publicationCoverage(
    [
      {
        sourceName: "dblp",
        sourceUrl: "https://dblp.org",
        candidates: [],
        requests: 1,
        scopeNotice: "limited",
      },
    ],
    [],
    ["OpenAlex skipped"],
  );
  assert.equal(coverage.sourcesQueried[0], "dblp");
  assert.match(coverage.scopeNotice, /not a claim/);

  const route = await readFile(
    new URL(
      "../app/api/mentors/[mentorId]/papers/collect/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(route, /Promise\.allSettled/);
  assert.match(route, /requiresReview:\s*true/);
  assert.match(route, /analysisStarted:\s*false/);
  assert.doesNotMatch(route, /\.insert\(papers\)|insert\(analysisJobs\)/);
});
