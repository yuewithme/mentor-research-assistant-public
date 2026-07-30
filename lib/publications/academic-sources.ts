import {
  chooseVersionType,
  mergeStringLists,
  normalizeDoi,
  titleFingerprint,
} from "./dedupe.ts";
import {
  combineSourceQuality,
  scoreAcademicSource,
  type AcademicSourceName,
  type SourceQualityAssessment,
} from "../sources/quality.ts";

type FetchLike = typeof fetch;

export type PublicationSource = {
  sourceName: AcademicSourceName;
  sourceId: string | null;
  sourceUrl: string;
  retrievedAt: string;
  quality: SourceQualityAssessment;
};

export type PublicationCandidate = {
  title: string;
  abstract: string;
  doi: string | null;
  publicationYear: number | null;
  venue: string;
  authors: string[];
  mentorAuthorPosition: number | null;
  mentorIdentityConfidence: number;
  versionType: "journal" | "conference" | "preprint" | "unknown";
  sourceUrl: string | null;
  fullTextStatus: "available" | "abstract_only" | "unavailable" | "unknown";
  sourceQualityScore: number;
  identityConflicts: string[];
  sources: PublicationSource[];
};

export type PublicationSourceResult = {
  sourceName: AcademicSourceName;
  sourceUrl: string;
  candidates: PublicationCandidate[];
  requests: number;
  scopeNotice: string;
};

function normalizeText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, "");
}

function compactId(value: string | null | undefined) {
  return value?.split("/").filter(Boolean).at(-1) ?? null;
}

function cleanOrcid(value: string | null | undefined) {
  return value?.replace(/^https?:\/\/orcid\.org\//i, "").toLowerCase() ?? null;
}

function exactAuthorIndex(authors: string[], mentorName: string) {
  const target = normalizeText(mentorName);
  return authors.findIndex((author) => normalizeText(author) === target);
}

function cleanAbstract(value: string | null | undefined) {
  return (value ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function getJson<T>(
  fetcher: FetchLike,
  url: URL,
  headers: Record<string, string> = {},
) {
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetcher(url, {
        headers: { accept: "application/json", ...headers },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return (await response.json()) as T;
      const error = new Error(
        `${url.hostname} returned HTTP ${response.status}`,
      );
      if (response.status !== 429 && response.status < 500) throw error;
      lastError = error;
    } catch (error) {
      lastError =
        error instanceof Error ? error : new Error("Academic source failed.");
      if (
        /returned HTTP 4\d\d/.test(lastError.message) &&
        !/HTTP 429/.test(lastError.message)
      ) {
        throw lastError;
      }
    }
    if (attempt < 3) {
      await new Promise((resolve) =>
        setTimeout(resolve, 250 * 2 ** (attempt - 1)),
      );
    }
  }
  throw lastError ?? new Error(`${url.hostname} request failed.`);
}

function reconstructAbstract(
  inverted: Record<string, number[]> | null | undefined,
) {
  if (!inverted) return "";
  const positioned = Object.entries(inverted).flatMap(([word, positions]) =>
    positions.map((position) => ({ word, position })),
  );
  positioned.sort((a, b) => a.position - b.position);
  return positioned.map((item) => item.word).join(" ");
}

function sourceCandidate(
  source: PublicationSource,
  input: Omit<
    PublicationCandidate,
    "sourceQualityScore" | "identityConflicts" | "sources"
  >,
): PublicationCandidate {
  return {
    ...input,
    sourceQualityScore: source.quality.score,
    identityConflicts: [],
    sources: [source],
  };
}

type OpenAlexWork = {
  id: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  type?: string | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  primary_location?: {
    landing_page_url?: string | null;
    pdf_url?: string | null;
    source?: { display_name?: string | null } | null;
  } | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
  authorships?: Array<{
    author?: {
      id?: string | null;
      display_name?: string | null;
      orcid?: string | null;
    };
    institutions?: Array<{ display_name?: string | null }>;
  }>;
};

type OpenAlexList<T> = {
  meta: { count: number };
  results: T[];
};

export async function collectOpenAlexPublications(options: {
  apiKey: string;
  authorId: string;
  mentorName: string;
  institution: string;
  maxWorks?: number;
  fetcher?: FetchLike;
}) {
  const fetcher = options.fetcher ?? fetch;
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("api_key", options.apiKey);
  url.searchParams.set("filter", `author.id:${compactId(options.authorId)}`);
  url.searchParams.set("per_page", String(Math.min(options.maxWorks ?? 200, 200)));
  url.searchParams.set(
    "select",
    "id,doi,title,publication_year,type,abstract_inverted_index,primary_location,open_access,authorships",
  );
  const result = await getJson<OpenAlexList<OpenAlexWork>>(fetcher, url);
  const retrievedAt = new Date().toISOString();
  const candidates = result.results.flatMap((work) => {
    const title = work.title?.trim();
    if (!title) return [];
    const authors = (work.authorships ?? [])
      .map((item) => item.author?.display_name?.trim() ?? "")
      .filter(Boolean);
    const position = exactAuthorIndex(authors, options.mentorName);
    if (position < 0) return [];
    const authorship = work.authorships?.[position];
    const institutionMatch = (authorship?.institutions ?? []).some((item) =>
      normalizeText(item.display_name ?? "").includes(
        normalizeText(options.institution),
      ),
    );
    const hasOrcid = Boolean(authorship?.author?.orcid);
    const quality = scoreAcademicSource({
      sourceName: "openalex",
      retrievedAt,
      hasStableAuthorId: true,
      hasOrcid,
      exactNameMatch: true,
      institutionMatch,
      multipleWorks: result.results.length > 1,
    });
    const sourceUrl = work.open_access?.oa_url ??
      work.primary_location?.pdf_url ??
      work.primary_location?.landing_page_url ??
      (work.doi ? `https://doi.org/${normalizeDoi(work.doi)}` : work.id);
    const source: PublicationSource = {
      sourceName: "openalex",
      sourceId: compactId(work.id),
      sourceUrl: work.id,
      retrievedAt,
      quality,
    };
    return [
      sourceCandidate(source, {
        title,
        abstract: reconstructAbstract(work.abstract_inverted_index),
        doi: normalizeDoi(work.doi),
        publicationYear: work.publication_year ?? null,
        venue: work.primary_location?.source?.display_name ?? "",
        authors,
        mentorAuthorPosition: position + 1,
        mentorIdentityConfidence: Math.min(99, quality.identityEvidence),
        versionType: chooseVersionType(work.type),
        sourceUrl,
        fullTextStatus:
          work.primary_location?.pdf_url || work.open_access?.oa_url
            ? "available"
            : work.abstract_inverted_index
              ? "abstract_only"
              : "unknown",
      }),
    ];
  });
  return {
    sourceName: "openalex",
    sourceUrl: url.toString(),
    candidates,
    requests: 1,
    scopeNotice:
      result.meta.count > candidates.length
        ? `OpenAlex returned ${candidates.length} of ${result.meta.count} works within the configured page limit and identity checks.`
        : `OpenAlex returned ${candidates.length} works after identity checks.`,
  } satisfies PublicationSourceResult;
}

type CrossrefWork = {
  DOI?: string;
  URL?: string;
  title?: string[];
  abstract?: string;
  type?: string;
  author?: Array<{
    given?: string;
    family?: string;
    ORCID?: string;
    affiliation?: Array<{ name?: string }>;
  }>;
  "container-title"?: string[];
  published?: { "date-parts"?: number[][] };
  link?: Array<{ URL?: string; "content-type"?: string }>;
};

type CrossrefResponse = {
  message: { "total-results": number; items: CrossrefWork[] };
};

export async function collectCrossrefPublications(options: {
  mentorName: string;
  institution: string;
  orcid?: string | null;
  mailto?: string;
  maxWorks?: number;
  fetcher?: FetchLike;
}) {
  const fetcher = options.fetcher ?? fetch;
  const url = new URL("https://api.crossref.org/works");
  const orcid = cleanOrcid(options.orcid);
  if (orcid) {
    url.searchParams.set("filter", `orcid:${orcid}`);
  } else {
    url.searchParams.set("query.author", options.mentorName);
    url.searchParams.set("query.affiliation", options.institution);
  }
  url.searchParams.set("rows", String(Math.min(options.maxWorks ?? 500, 1000)));
  url.searchParams.set(
    "select",
    "DOI,URL,title,abstract,type,author,container-title,published,link",
  );
  if (options.mailto) url.searchParams.set("mailto", options.mailto);
  const result = await getJson<CrossrefResponse>(fetcher, url);
  const retrievedAt = new Date().toISOString();
  const candidates = result.message.items.flatMap((work) => {
    const title = work.title?.[0]?.trim();
    if (!title) return [];
    const authors = (work.author ?? [])
      .map((author) =>
        [author.given, author.family].filter(Boolean).join(" ").trim(),
      )
      .filter(Boolean);
    const position = exactAuthorIndex(authors, options.mentorName);
    if (position < 0) return [];
    const author = work.author?.[position];
    const authorOrcid = cleanOrcid(author?.ORCID);
    if (orcid && authorOrcid && authorOrcid !== orcid) return [];
    const institutionMatch = (author?.affiliation ?? []).some((item) =>
      normalizeText(item.name ?? "").includes(normalizeText(options.institution)),
    );
    if (!orcid && !institutionMatch) return [];
    const quality = scoreAcademicSource({
      sourceName: "crossref",
      retrievedAt,
      hasOrcid: Boolean(orcid || authorOrcid),
      exactNameMatch: true,
      institutionMatch,
      multipleWorks: result.message.items.length > 1,
    });
    const pdfLink = work.link?.find((item) =>
      item["content-type"]?.toLowerCase().includes("pdf"),
    )?.URL;
    const source: PublicationSource = {
      sourceName: "crossref",
      sourceId: normalizeDoi(work.DOI),
      sourceUrl: work.URL ?? url.toString(),
      retrievedAt,
      quality,
    };
    return [
      sourceCandidate(source, {
        title,
        abstract: cleanAbstract(work.abstract),
        doi: normalizeDoi(work.DOI),
        publicationYear: work.published?.["date-parts"]?.[0]?.[0] ?? null,
        venue: work["container-title"]?.[0] ?? "",
        authors,
        mentorAuthorPosition: position + 1,
        mentorIdentityConfidence: Math.min(96, quality.identityEvidence),
        versionType: chooseVersionType(work.type),
        sourceUrl: pdfLink ?? work.URL ?? null,
        fullTextStatus: pdfLink
          ? "available"
          : work.abstract
            ? "abstract_only"
            : "unknown",
      }),
    ];
  });
  return {
    sourceName: "crossref",
    sourceUrl: url.toString(),
    candidates,
    requests: 1,
    scopeNotice:
      result.message["total-results"] > result.message.items.length
        ? `Crossref inspected ${result.message.items.length} of ${result.message["total-results"]} matching records.`
        : `Crossref inspected ${result.message.items.length} matching records.`,
  } satisfies PublicationSourceResult;
}

type DblpAuthor =
  | string
  | { text?: string }
  | Array<string | { text?: string }>;

type DblpHit = {
  info?: {
    authors?: { author?: DblpAuthor };
    title?: string;
    venue?: string;
    year?: string;
    type?: string;
    key?: string;
    doi?: string;
    ee?: string | string[];
    url?: string;
  };
};

type DblpResponse = {
  result?: {
    hits?: {
      "@total"?: string;
      hit?: DblpHit | DblpHit[];
    };
  };
};

function dblpAuthorNames(value: DblpAuthor | undefined) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((author) => (typeof author === "string" ? author : author.text ?? ""))
    .filter(Boolean);
}

export async function collectDblpPublications(options: {
  mentorName: string;
  maxWorks?: number;
  fetcher?: FetchLike;
}) {
  const fetcher = options.fetcher ?? fetch;
  const url = new URL("https://dblp.org/search/publ/api");
  url.searchParams.set("q", options.mentorName);
  url.searchParams.set("format", "json");
  url.searchParams.set("h", String(Math.min(options.maxWorks ?? 500, 1000)));
  url.searchParams.set("c", "0");
  const result = await getJson<DblpResponse>(fetcher, url);
  const rawHits = result.result?.hits?.hit;
  const hits = Array.isArray(rawHits) ? rawHits : rawHits ? [rawHits] : [];
  const retrievedAt = new Date().toISOString();
  const candidates = hits.flatMap((hit) => {
    const info = hit.info;
    const title = info?.title?.trim();
    if (!info || !title) return [];
    const authors = dblpAuthorNames(info.authors?.author);
    const position = exactAuthorIndex(authors, options.mentorName);
    if (position < 0) return [];
    const quality = scoreAcademicSource({
      sourceName: "dblp",
      retrievedAt,
      hasStableAuthorId: Boolean(info.key),
      exactNameMatch: true,
      multipleWorks: hits.length > 1,
      ambiguousIdentity: true,
    });
    const electronicEdition = Array.isArray(info.ee) ? info.ee[0] : info.ee;
    const source: PublicationSource = {
      sourceName: "dblp",
      sourceId: info.key ?? null,
      sourceUrl: info.url
        ? new URL(info.url, "https://dblp.org").toString()
        : url.toString(),
      retrievedAt,
      quality,
    };
    return [
      sourceCandidate(source, {
        title,
        abstract: "",
        doi: normalizeDoi(info.doi),
        publicationYear: info.year ? Number.parseInt(info.year, 10) : null,
        venue: info.venue ?? "",
        authors,
        mentorAuthorPosition: position + 1,
        mentorIdentityConfidence: Math.min(78, quality.identityEvidence),
        versionType: chooseVersionType(info.type),
        sourceUrl: electronicEdition ?? source.sourceUrl,
        fullTextStatus: "unknown",
      }),
    ];
  });
  return {
    sourceName: "dblp",
    sourceUrl: url.toString(),
    candidates,
    requests: 1,
    scopeNotice: `DBLP returned ${candidates.length} exact-name computer-science records; affiliation is not asserted by DBLP search and remains a review risk.`,
  } satisfies PublicationSourceResult;
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

export function mergePublicationCandidates(
  groups: PublicationCandidate[][],
) {
  const merged: PublicationCandidate[] = [];
  for (const candidate of groups.flat()) {
    const doi = normalizeDoi(candidate.doi);
    const fingerprint = titleFingerprint(candidate.title);
    const exactDoi = doi
      ? merged.find((item) => normalizeDoi(item.doi) === doi)
      : undefined;
    const sameTitle = merged.find(
      (item) => titleFingerprint(item.title) === fingerprint,
    );
    const conflictingDoi =
      sameTitle &&
      doi &&
      normalizeDoi(sameTitle.doi) &&
      normalizeDoi(sameTitle.doi) !== doi;
    if (conflictingDoi) {
      const message = `Same normalized title has conflicting DOI values: ${sameTitle.doi} and ${doi}.`;
      sameTitle.identityConflicts = uniqueStrings([
        ...sameTitle.identityConflicts,
        message,
      ]);
      candidate.identityConflicts = uniqueStrings([
        ...candidate.identityConflicts,
        message,
      ]);
      merged.push(candidate);
      continue;
    }
    const current = exactDoi ?? sameTitle;
    if (!current) {
      merged.push(candidate);
      continue;
    }
    const sources = [
      ...new Map(
        [...current.sources, ...candidate.sources].map((source) => [
          `${source.sourceName}|${source.sourceId ?? source.sourceUrl}`,
          source,
        ]),
      ).values(),
    ];
    const combined: PublicationCandidate = {
      ...current,
      abstract:
        candidate.abstract.length > current.abstract.length
          ? candidate.abstract
          : current.abstract,
      doi: current.doi ?? candidate.doi,
      publicationYear: current.publicationYear ?? candidate.publicationYear,
      venue: current.venue || candidate.venue,
      authors: mergeStringLists(current.authors, candidate.authors),
      mentorAuthorPosition:
        current.mentorAuthorPosition ?? candidate.mentorAuthorPosition,
      mentorIdentityConfidence: Math.min(
        99,
        Math.max(
          current.mentorIdentityConfidence,
          candidate.mentorIdentityConfidence,
        ) + (sources.length > 1 ? 6 : 0),
      ),
      versionType:
        current.versionType === "unknown"
          ? candidate.versionType
          : current.versionType,
      sourceUrl:
        current.fullTextStatus === "available"
          ? current.sourceUrl
          : candidate.sourceUrl ?? current.sourceUrl,
      fullTextStatus:
        current.fullTextStatus === "available" ||
        candidate.fullTextStatus === "available"
          ? "available"
          : current.fullTextStatus === "abstract_only" ||
              candidate.fullTextStatus === "abstract_only"
            ? "abstract_only"
            : current.fullTextStatus,
      sourceQualityScore: combineSourceQuality(
        sources.map((source) => source.quality),
      ),
      identityConflicts: uniqueStrings([
        ...current.identityConflicts,
        ...candidate.identityConflicts,
      ]),
      sources,
    };
    Object.assign(current, combined);
  }
  return merged.sort(
    (a, b) =>
      (b.publicationYear ?? 0) - (a.publicationYear ?? 0) ||
      b.sourceQualityScore - a.sourceQualityScore,
  );
}

export function publicationCoverage(
  sourceResults: PublicationSourceResult[],
  candidates: PublicationCandidate[],
  sourceErrors: string[],
) {
  return {
    sourcesQueried: sourceResults.map((result) => result.sourceName),
    perSource: sourceResults.map((result) => ({
      sourceName: result.sourceName,
      discovered: result.candidates.length,
      requests: result.requests,
      scopeNotice: result.scopeNotice,
    })),
    uniquePapers: candidates.length,
    corroboratedByMultipleSources: candidates.filter(
      (candidate) =>
        new Set(candidate.sources.map((source) => source.sourceName)).size > 1,
    ).length,
    identityConflicts: candidates.filter(
      (candidate) => candidate.identityConflicts.length > 0,
    ).length,
    fullTextCandidates: candidates.filter(
      (candidate) => candidate.fullTextStatus === "available",
    ).length,
    sourceErrors,
    scopeNotice:
      "This is the complete set found within the queried sources and configured limits, not a claim of the mentor's absolute complete bibliography.",
  };
}
