export type AcademicSourceName =
  | "institution"
  | "openalex"
  | "crossref"
  | "dblp"
  | "semanticscholar"
  | "manual";

export type SourceQualityAssessment = {
  score: number;
  authority: number;
  identityEvidence: number;
  scopeFit: number;
  freshness: number;
  penalties: number;
  reasons: string[];
};

const SOURCE_AUTHORITY: Record<AcademicSourceName, number> = {
  institution: 94,
  openalex: 86,
  crossref: 82,
  dblp: 84,
  semanticscholar: 82,
  manual: 55,
};

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function freshnessScore(retrievedAt?: string) {
  if (!retrievedAt) return 70;
  const timestamp = Date.parse(retrievedAt);
  if (!Number.isFinite(timestamp)) return 40;
  const ageDays = Math.max(0, (Date.now() - timestamp) / 86_400_000);
  if (ageDays <= 30) return 100;
  if (ageDays <= 180) return 85;
  if (ageDays <= 365) return 70;
  return 45;
}

export function scoreAcademicSource(input: {
  sourceName: AcademicSourceName;
  retrievedAt?: string;
  hasStableAuthorId?: boolean;
  hasOrcid?: boolean;
  exactNameMatch?: boolean;
  institutionMatch?: boolean;
  topicMatch?: boolean;
  multipleWorks?: boolean;
  ambiguousIdentity?: boolean;
  conflictingIdentity?: boolean;
}) {
  const reasons: string[] = [];
  const authority = SOURCE_AUTHORITY[input.sourceName];
  let identityEvidence = input.exactNameMatch ? 55 : 25;
  if (input.hasStableAuthorId) {
    identityEvidence += 18;
    reasons.push("stable author identifier");
  }
  if (input.hasOrcid) {
    identityEvidence += 27;
    reasons.push("ORCID present");
  }
  if (input.institutionMatch) {
    identityEvidence += 15;
    reasons.push("institution matched");
  }

  let scopeFit = 35;
  if (input.topicMatch) {
    scopeFit += 35;
    reasons.push("research scope matched");
  }
  if (input.multipleWorks) {
    scopeFit += 15;
    reasons.push("multiple works corroborate the source");
  }

  let penalties = 0;
  if (input.ambiguousIdentity) {
    penalties += 15;
    reasons.push("ambiguous author identity");
  }
  if (input.conflictingIdentity) {
    penalties += 35;
    reasons.push("conflicting identity evidence");
  }

  const freshness = freshnessScore(input.retrievedAt);
  const score = clamp(
    authority * 0.4 +
      clamp(identityEvidence) * 0.35 +
      clamp(scopeFit) * 0.2 +
      freshness * 0.05 -
      penalties,
  );
  return {
    score,
    authority,
    identityEvidence: clamp(identityEvidence),
    scopeFit: clamp(scopeFit),
    freshness,
    penalties,
    reasons,
  } satisfies SourceQualityAssessment;
}

export function combineSourceQuality(
  assessments: SourceQualityAssessment[],
) {
  if (!assessments.length) return 0;
  const strongest = Math.max(...assessments.map((item) => item.score));
  const corroborationBonus = Math.min(9, (assessments.length - 1) * 3);
  return clamp(strongest + corroborationBonus);
}
