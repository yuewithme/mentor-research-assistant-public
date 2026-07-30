import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  discoverFromCrossref,
  discoverFromOpenAlex,
  mergeDiscoveryCandidates,
  normalizeCandidateName,
} from "../lib/discovery/academic-sources.ts";

function json(value) {
  return new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
}

test("uses current OpenAlex institution, topic, and plural-affiliation filters", async () => {
  const requested = [];
  const fetcher = async (input) => {
    const url = new URL(input);
    requested.push(url);
    if (url.pathname === "/institutions") {
      return json({
        meta: { count: 1 },
        results: [
          {
            id: "https://openalex.org/I1",
            display_name: "Zhejiang University",
            country_code: "CN",
            homepage_url: "https://www.zju.edu.cn",
            geo: { city: "Hangzhou", region: "Zhejiang" },
          },
        ],
      });
    }
    if (url.pathname === "/topics") {
      return json({
        meta: { count: 1 },
        results: [
          {
            id: `https://openalex.org/T${requested.length}`,
            display_name: url.searchParams.get("search"),
            keywords: [],
          },
        ],
      });
    }
    return json({
      meta: { count: 1 },
      results: [
        {
          id: "https://openalex.org/A1",
          orcid: "https://orcid.org/0000-0001-0000-0001",
          display_name: "Wei Zhang",
          works_count: 42,
          cited_by_count: 800,
          summary_stats: { h_index: 16 },
          last_known_institutions: [
            { id: "https://openalex.org/I1", display_name: "Zhejiang University" },
          ],
          topics: [
            { id: "https://openalex.org/T2", display_name: "Artificial Intelligence", count: 20 },
          ],
        },
      ],
    });
  };
  const result = await discoverFromOpenAlex({
    apiKey: "test-key",
    institutionQuery: "Zhejiang University",
    region: "Hangzhou",
    departmentQuery: "Computer Science",
    researchKeywords: ["Artificial Intelligence"],
    maxCandidates: 20,
    fetcher,
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].openalexId, "A1");
  const authorUrl = requested.find((url) => url.pathname === "/authors");
  assert.match(
    authorUrl.searchParams.get("filter"),
    /last_known_institutions\.id:I1,topics\.id:T/,
  );
  assert.equal(authorUrl.searchParams.get("api_key"), "test-key");
});

test("derives Crossref candidates only from matching affiliations", async () => {
  let requested;
  const result = await discoverFromCrossref({
    institutionQuery: "浙江大学",
    departmentQuery: "计算机学院",
    researchKeywords: ["人工智能"],
    maxCandidates: 20,
    mailto: "research@example.com",
    fetcher: async (input) => {
      requested = new URL(input);
      return json({
        message: {
          "total-results": 2,
          items: [
            {
              DOI: "10.1/example",
              title: ["人工智能方法"],
              author: [
                {
                  given: "Wei",
                  family: "Zhang",
                  ORCID: "https://orcid.org/0000-0001-0000-0001",
                  affiliation: [{ name: "浙江大学计算机学院" }],
                },
                {
                  given: "Other",
                  family: "Person",
                  affiliation: [{ name: "其他大学" }],
                },
              ],
            },
          ],
        },
      });
    },
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].name, "Wei Zhang");
  assert.equal(requested.searchParams.get("query.affiliation"), "浙江大学");
  assert.equal(requested.searchParams.get("mailto"), "research@example.com");
});

test("merges source records by ORCID and keeps the stronger metrics", () => {
  const sourceA = {
    name: "Wei Zhang",
    normalizedName: normalizeCandidateName("Wei Zhang"),
    institution: "Zhejiang University",
    department: "",
    researchTopics: ["Artificial Intelligence"],
    openalexId: "A1",
    orcid: "https://orcid.org/0000-0001-0000-0001",
    worksCount: 42,
    citedByCount: 800,
    hIndex: 16,
    identityConfidence: 93,
    matchScore: 85,
    sources: [
      {
        sourceName: "openalex",
        sourceId: "A1",
        sourceUrl: "https://openalex.org/A1",
        worksMatched: 42,
      },
    ],
  };
  const sourceB = {
    ...sourceA,
    institution: "浙江大学",
    openalexId: null,
    worksCount: 2,
    citedByCount: 0,
    hIndex: 0,
    identityConfidence: 70,
    matchScore: 60,
    sources: [
      {
        sourceName: "crossref",
        sourceId: sourceA.orcid,
        sourceUrl: "https://api.crossref.org/works",
        worksMatched: 2,
      },
    ],
  };
  const [merged] = mergeDiscoveryCandidates([[sourceA], [sourceB]], 10);
  assert.equal(merged.sources.length, 2);
  assert.equal(merged.worksCount, 42);
  assert.equal(merged.citedByCount, 800);
  assert.equal(merged.identityConfidence, 99);
  assert.ok(merged.sourceQualityScore > 0);
});

test("does not merge same-name candidates with conflicting ORCID values", () => {
  const base = {
    name: "Wei Zhang",
    normalizedName: normalizeCandidateName("Wei Zhang"),
    institution: "Zhejiang University",
    department: "",
    researchTopics: ["Artificial Intelligence"],
    openalexId: null,
    worksCount: 5,
    citedByCount: 0,
    hIndex: 0,
    identityConfidence: 80,
    matchScore: 70,
    sources: [
      {
        sourceName: "crossref",
        sourceId: null,
        sourceUrl: "https://api.crossref.org/works",
        worksMatched: 5,
      },
    ],
  };
  const merged = mergeDiscoveryCandidates(
    [
      [{ ...base, orcid: "https://orcid.org/0000-0001-0000-0001" }],
      [{ ...base, orcid: "https://orcid.org/0000-0002-0000-0002" }],
    ],
    10,
  );
  assert.equal(merged.length, 2);
  assert.equal(merged.every((candidate) => candidate.identityConflicts.length), true);
});

test("confirmation route never starts analysis automatically", async () => {
  const source = await readFile(
    new URL(
      "../app/api/discovery/candidates/review/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /analysisStarted:\s*false/);
  assert.doesNotMatch(source, /insert\(analysisJobs\)|jobType:\s*["']paper/i);
});

test("discovery accepts a client request ID and resumes an existing search", async () => {
  const source = await readFile(
    new URL("../app/api/discovery/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /requestId:\s*z\.string\(\)\.uuid\(\)\.optional/);
  assert.match(source, /where\(eq\(discoverySearches\.id,\s*requestId\)\)/);
  assert.match(source, /resumed:\s*true/);
});

test("mentor-wide queue control is scoped through that mentor's papers", async () => {
  const source = await readFile(
    new URL(
      "../app/api/mentors/[mentorId]/analysis-control/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /eq\(papers\.mentorId, mentorId\)/);
  assert.match(source, /inArray\(\s*analysisJobs\.entityId/);
  assert.match(source, /z\.enum\(\["pause", "resume"\]\)/);
});
