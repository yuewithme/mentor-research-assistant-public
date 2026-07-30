import type { DiscoverySource } from "@/db/schema";
import {
  combineSourceQuality,
  scoreAcademicSource,
} from "../sources/quality.ts";

export type DiscoveryCandidateInput = {
  name: string;
  normalizedName: string;
  institution: string;
  department: string;
  researchTopics: string[];
  openalexId: string | null;
  orcid: string | null;
  worksCount: number;
  citedByCount: number;
  hIndex: number;
  identityConfidence: number;
  matchScore: number;
  sourceQualityScore: number;
  identityConflicts: string[];
  sources: DiscoverySource[];
};

type FetchLike = typeof fetch;

function normalizeText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-_.·,，()（）'"]/g, "");
}

export function normalizeCandidateName(value: string) {
  return normalizeText(value);
}

function compactId(value: string | null | undefined) {
  return value?.split("/").filter(Boolean).at(-1) ?? null;
}

function keywordScore(topics: string[], keywords: string[]) {
  const topicText = normalizeText(topics.join(" "));
  const hits = keywords.filter((keyword) =>
    topicText.includes(normalizeText(keyword)),
  ).length;
  return keywords.length ? Math.round((hits / keywords.length) * 60) : 0;
}

function uniqueStrings(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

async function getJson<T>(fetcher: FetchLike, url: URL) {
  const response = await fetcher(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`${url.hostname} returned HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

type OpenAlexList<T> = {
  meta: { count: number; cost_usd?: number };
  results: T[];
};

type OpenAlexInstitution = {
  id: string;
  display_name: string;
  country_code: string | null;
  homepage_url: string | null;
  geo?: { city?: string | null; region?: string | null };
};

type OpenAlexTopic = {
  id: string;
  display_name: string;
  keywords?: string[];
};

type OpenAlexAuthor = {
  id: string;
  orcid: string | null;
  display_name: string;
  works_count: number;
  cited_by_count: number;
  summary_stats?: { h_index?: number };
  last_known_institutions?: Array<{ id: string; display_name: string }>;
  topics?: Array<{ id: string; display_name: string; count: number }>;
};

export async function discoverFromOpenAlex(options: {
  apiKey: string;
  institutionQuery: string;
  region: string;
  departmentQuery: string;
  researchKeywords: string[];
  maxCandidates: number;
  fetcher?: FetchLike;
}) {
  const fetcher = options.fetcher ?? fetch;
  const institutionUrl = new URL("https://api.openalex.org/institutions");
  institutionUrl.searchParams.set("api_key", options.apiKey);
  institutionUrl.searchParams.set("search", options.institutionQuery);
  institutionUrl.searchParams.set("per_page", "5");
  institutionUrl.searchParams.set(
    "select",
    "id,display_name,country_code,homepage_url,geo",
  );
  const institutionResult = await getJson<OpenAlexList<OpenAlexInstitution>>(
    fetcher,
    institutionUrl,
  );
  const queryInstitution = normalizeText(options.institutionQuery);
  const queryRegion = normalizeText(options.region);
  const institution =
    institutionResult.results.find((item) => {
      const nameMatches =
        normalizeText(item.display_name).includes(queryInstitution) ||
        queryInstitution.includes(normalizeText(item.display_name));
      const regionText = normalizeText(
        [item.geo?.city, item.geo?.region, item.country_code].join(" "),
      );
      return nameMatches && (!queryRegion || regionText.includes(queryRegion));
    }) ??
    institutionResult.results.find(
      (item) =>
        normalizeText(item.display_name).includes(queryInstitution) ||
        queryInstitution.includes(normalizeText(item.display_name)),
    ) ??
    institutionResult.results[0];
  if (!institution) {
    return { candidates: [], requests: 1, estimatedCostUsdMicros: 1000 };
  }

  const topics: OpenAlexTopic[] = [];
  for (const keyword of options.researchKeywords) {
    const topicUrl = new URL("https://api.openalex.org/topics");
    topicUrl.searchParams.set("api_key", options.apiKey);
    topicUrl.searchParams.set("search", keyword);
    topicUrl.searchParams.set("per_page", "3");
    topicUrl.searchParams.set("select", "id,display_name,keywords");
    const result = await getJson<OpenAlexList<OpenAlexTopic>>(fetcher, topicUrl);
    if (result.results[0]) topics.push(result.results[0]);
  }
  const topicIds = uniqueStrings(topics.map((topic) => compactId(topic.id)));
  if (!topicIds.length) {
    return {
      candidates: [],
      requests: 1 + options.researchKeywords.length,
      estimatedCostUsdMicros: 1000 * (1 + options.researchKeywords.length),
    };
  }

  const authorUrl = new URL("https://api.openalex.org/authors");
  authorUrl.searchParams.set("api_key", options.apiKey);
  authorUrl.searchParams.set(
    "filter",
    `last_known_institutions.id:${compactId(institution.id)},topics.id:${topicIds.join("|")}`,
  );
  authorUrl.searchParams.set("sort", "-cited_by_count");
  authorUrl.searchParams.set("per_page", String(Math.min(options.maxCandidates, 100)));
  authorUrl.searchParams.set(
    "select",
    "id,orcid,display_name,works_count,cited_by_count,summary_stats,last_known_institutions,topics",
  );
  const authorResult = await getJson<OpenAlexList<OpenAlexAuthor>>(
    fetcher,
    authorUrl,
  );
  const candidates = authorResult.results.map((author) => {
    const researchTopics = (author.topics ?? [])
      .slice(0, 10)
      .map((topic) => topic.display_name);
    const openalexId = compactId(author.id);
    const identityConfidence = Math.min(
      98,
      75 + (author.orcid ? 10 : 0) + (researchTopics.length ? 8 : 0),
    );
    const quality = scoreAcademicSource({
      sourceName: "openalex",
      hasStableAuthorId: Boolean(openalexId),
      hasOrcid: Boolean(author.orcid),
      exactNameMatch: true,
      institutionMatch: true,
      topicMatch: researchTopics.length > 0,
      multipleWorks: author.works_count > 1,
    });
    return {
      name: author.display_name,
      normalizedName: normalizeCandidateName(author.display_name),
      institution: institution.display_name,
      department: options.departmentQuery,
      researchTopics,
      openalexId,
      orcid: author.orcid,
      worksCount: author.works_count,
      citedByCount: author.cited_by_count,
      hIndex: author.summary_stats?.h_index ?? 0,
      identityConfidence,
      matchScore: Math.min(
        100,
        keywordScore(researchTopics, options.researchKeywords) +
          Math.min(20, Math.round(author.works_count / 5)) +
          (author.orcid ? 10 : 0),
      ),
      sourceQualityScore: quality.score,
      identityConflicts: [],
      sources: [
        {
          sourceName: "openalex" as const,
          sourceId: openalexId,
          sourceUrl: `https://openalex.org/${openalexId}`,
          worksMatched: author.works_count,
          quality,
        },
      ],
    };
  });
  return {
    candidates,
    requests: 2 + options.researchKeywords.length,
    estimatedCostUsdMicros:
      1000 * (1 + options.researchKeywords.length) + 100,
  };
}

type CrossrefWork = {
  title?: string[];
  author?: Array<{
    given?: string;
    family?: string;
    ORCID?: string;
    affiliation?: Array<{ name?: string }>;
  }>;
  DOI?: string;
  URL?: string;
};

type CrossrefResponse = {
  message: {
    "total-results": number;
    items: CrossrefWork[];
  };
};

export async function discoverFromCrossref(options: {
  institutionQuery: string;
  departmentQuery: string;
  researchKeywords: string[];
  maxCandidates: number;
  mailto?: string;
  fetcher?: FetchLike;
}) {
  const fetcher = options.fetcher ?? fetch;
  const url = new URL("https://api.crossref.org/works");
  url.searchParams.set("query.affiliation", options.institutionQuery);
  url.searchParams.set("query.bibliographic", options.researchKeywords.join(" "));
  url.searchParams.set("rows", "200");
  url.searchParams.set("select", "DOI,title,author,URL");
  if (options.mailto) url.searchParams.set("mailto", options.mailto);
  const result = await getJson<CrossrefResponse>(fetcher, url);
  const institutionNeedle = normalizeText(options.institutionQuery);
  const aggregates = new Map<
    string,
    {
      name: string;
      orcid: string | null;
      works: Set<string>;
      topics: Set<string>;
    }
  >();

  for (const work of result.message.items) {
    const title = work.title?.[0] ?? "";
    for (const author of work.author ?? []) {
      const affiliationNames = (author.affiliation ?? [])
        .map((item) => item.name ?? "")
        .filter(Boolean);
      if (
        !affiliationNames.some((value) =>
          normalizeText(value).includes(institutionNeedle),
        )
      ) {
        continue;
      }
      const name = [author.given, author.family].filter(Boolean).join(" ").trim();
      if (!name) continue;
      const orcid = author.ORCID ?? null;
      const key = orcid || normalizeCandidateName(name);
      const aggregate = aggregates.get(key) ?? {
        name,
        orcid,
        works: new Set<string>(),
        topics: new Set<string>(),
      };
      aggregate.works.add(work.DOI ?? title);
      for (const keyword of options.researchKeywords) {
        if (normalizeText(title).includes(normalizeText(keyword))) {
          aggregate.topics.add(keyword);
        }
      }
      aggregates.set(key, aggregate);
    }
  }

  const candidates: DiscoveryCandidateInput[] = [...aggregates.values()]
    .map((aggregate) => {
      const worksCount = aggregate.works.size;
      const researchTopics = [...aggregate.topics];
      const quality = scoreAcademicSource({
        sourceName: "crossref",
        hasOrcid: Boolean(aggregate.orcid),
        exactNameMatch: true,
        institutionMatch: true,
        topicMatch: researchTopics.length > 0,
        multipleWorks: worksCount > 1,
      });
      return {
        name: aggregate.name,
        normalizedName: normalizeCandidateName(aggregate.name),
        institution: options.institutionQuery,
        department: options.departmentQuery,
        researchTopics,
        openalexId: null,
        orcid: aggregate.orcid,
        worksCount,
        citedByCount: 0,
        hIndex: 0,
        identityConfidence: Math.min(
          90,
          58 + (aggregate.orcid ? 15 : 0) + Math.min(12, worksCount * 3),
        ),
        matchScore: Math.min(
          100,
          keywordScore(researchTopics, options.researchKeywords) +
            Math.min(25, worksCount * 5) +
            (aggregate.orcid ? 10 : 0),
        ),
        sourceQualityScore: quality.score,
        identityConflicts: [],
        sources: [
          {
            sourceName: "crossref",
            sourceId: aggregate.orcid,
            sourceUrl: url.toString(),
            worksMatched: worksCount,
            quality,
          },
        ],
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, options.maxCandidates);
  return { candidates, requests: 1, estimatedCostUsdMicros: 0 };
}

export function mergeDiscoveryCandidates(
  values: DiscoveryCandidateInput[][],
  maxCandidates: number,
) {
  const merged: DiscoveryCandidateInput[] = [];
  for (const rawCandidate of values.flat()) {
    const sources = rawCandidate.sources.map((source) => ({
      ...source,
      quality:
        source.quality ??
        scoreAcademicSource({
          sourceName: source.sourceName,
          hasStableAuthorId: Boolean(source.sourceId),
          exactNameMatch: true,
          multipleWorks: source.worksMatched > 1,
        }),
    }));
    const candidate: DiscoveryCandidateInput = {
      ...rawCandidate,
      sourceQualityScore:
        rawCandidate.sourceQualityScore ??
        combineSourceQuality(sources.map((source) => source.quality)),
      identityConflicts: rawCandidate.identityConflicts ?? [],
      sources,
    };
    const sameNameAndInstitution = (value: DiscoveryCandidateInput) =>
      value.normalizedName === candidate.normalizedName &&
      normalizeText(value.institution) === normalizeText(candidate.institution);
    const sameOrcid = (value: DiscoveryCandidateInput) =>
      Boolean(
        value.orcid &&
          candidate.orcid &&
          value.orcid.toLowerCase() === candidate.orcid.toLowerCase(),
      );
    const current = merged.find(
      (value) =>
        sameOrcid(value) ||
        (sameNameAndInstitution(value) &&
          !(
            value.orcid &&
            candidate.orcid &&
            value.orcid.toLowerCase() !== candidate.orcid.toLowerCase()
          )),
    );
    if (!current) {
      const conflict = merged.find(
        (value) =>
          sameNameAndInstitution(value) &&
          value.orcid &&
          candidate.orcid &&
          value.orcid.toLowerCase() !== candidate.orcid.toLowerCase(),
      );
      if (conflict) {
        const message = `Conflicting ORCID values for ${candidate.name} at ${candidate.institution}.`;
        conflict.identityConflicts = uniqueStrings([
          ...conflict.identityConflicts,
          message,
        ]);
        candidate.identityConflicts = uniqueStrings([
          ...candidate.identityConflicts,
          message,
        ]);
      }
      merged.push(candidate);
      continue;
    }
    const combinedSources = [
      ...new Map(
        [...current.sources, ...candidate.sources].map((source) => [
          `${source.sourceName}|${source.sourceUrl}`,
          source,
        ]),
      ).values(),
    ];
    const combined: DiscoveryCandidateInput = {
      ...current,
      institution:
        current.sources[0]?.sourceName === "openalex"
          ? current.institution
          : candidate.institution,
      researchTopics: uniqueStrings([
        ...current.researchTopics,
        ...candidate.researchTopics,
      ]),
      openalexId: current.openalexId ?? candidate.openalexId,
      orcid: current.orcid ?? candidate.orcid,
      worksCount: Math.max(current.worksCount, candidate.worksCount),
      citedByCount: Math.max(current.citedByCount, candidate.citedByCount),
      hIndex: Math.max(current.hIndex, candidate.hIndex),
      identityConfidence: Math.min(
        99,
        Math.max(current.identityConfidence, candidate.identityConfidence) +
          (combinedSources.length > 1 ? 6 : 0),
      ),
      matchScore: Math.min(100, Math.max(current.matchScore, candidate.matchScore) + 5),
      sourceQualityScore: combineSourceQuality(
        combinedSources.map((source) => source.quality),
      ),
      identityConflicts: uniqueStrings([
        ...current.identityConflicts,
        ...candidate.identityConflicts,
      ]),
      sources: combinedSources,
    };
    Object.assign(current, combined);
  }
  return merged
    .sort(
      (a, b) =>
        b.matchScore - a.matchScore ||
        b.sourceQualityScore - a.sourceQualityScore ||
        b.identityConfidence - a.identityConfidence,
    )
    .slice(0, maxCandidates);
}
