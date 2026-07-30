import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

export const mentors = sqliteTable(
  "mentors",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    aliases: text("aliases", { mode: "json" }).$type<string[]>().notNull().default([]),
    institution: text("institution").notNull(),
    department: text("department").notNull().default(""),
    title: text("title").notNull().default(""),
    homepageUrl: text("homepage_url"),
    labUrl: text("lab_url"),
    publicEmail: text("public_email"),
    researchKeywords: text("research_keywords", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    identityStatus: text("identity_status").notNull().default("pending"),
    identityConfidence: integer("identity_confidence").notNull().default(0),
    profileStatus: text("profile_status").notNull().default("pending"),
    contactStatus: text("contact_status").notNull().default("not_contacted"),
    ...timestamps,
  },
  (table) => [
    index("mentors_institution_idx").on(table.institution),
    index("mentors_identity_status_idx").on(table.identityStatus),
  ],
);

export const sourceRecords = sqliteTable(
  "source_records",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    sourceType: text("source_type").notNull(),
    sourceUrl: text("source_url").notNull(),
    sourceExternalId: text("source_external_id"),
    retrievedAt: text("retrieved_at").notNull(),
    contentHash: text("content_hash"),
    rawSnapshotObjectKey: text("raw_snapshot_object_key"),
    reliability: integer("reliability").notNull().default(50),
    qualityFactors: text("quality_factors", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    ...timestamps,
  },
  (table) => [
    index("source_records_entity_idx").on(table.entityType, table.entityId),
    uniqueIndex("source_records_entity_url_idx").on(
      table.entityType,
      table.entityId,
      table.sourceUrl,
    ),
  ],
);

export const papers = sqliteTable(
  "papers",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => mentors.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    titleFingerprint: text("title_fingerprint").notNull().default(""),
    abstract: text("abstract").notNull().default(""),
    doi: text("doi"),
    doiNormalized: text("doi_normalized"),
    publicationYear: integer("publication_year"),
    venue: text("venue").notNull().default(""),
    authors: text("authors", { mode: "json" }).$type<string[]>().notNull().default([]),
    mentorAuthorPosition: integer("mentor_author_position"),
    mentorIdentityConfidence: integer("mentor_identity_confidence").notNull().default(0),
    attributionStatus: text("attribution_status").notNull().default("pending"),
    canonicalPaperId: text("canonical_paper_id"),
    versionType: text("version_type").notNull().default("unknown"),
    sourceUrl: text("source_url"),
    fullTextStatus: text("full_text_status").notNull().default("unknown"),
    fullTextObjectKey: text("full_text_object_key"),
    parseStatus: text("parse_status").notNull().default("pending"),
    readingStatus: text("reading_status").notNull().default("pending"),
    ...timestamps,
  },
  (table) => [
    index("papers_mentor_idx").on(table.mentorId),
    index("papers_reading_status_idx").on(table.readingStatus),
    index("papers_attribution_status_idx").on(table.attributionStatus),
    uniqueIndex("papers_mentor_doi_idx").on(table.mentorId, table.doiNormalized),
    uniqueIndex("papers_mentor_title_idx").on(table.mentorId, table.titleFingerprint),
  ],
);

export const paperDocuments = sqliteTable(
  "paper_documents",
  {
    id: text("id").primaryKey(),
    paperId: text("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull().default("application/pdf"),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    pageCount: integer("page_count").notNull(),
    versionNumber: integer("version_number").notNull().default(1),
    isCurrent: integer("is_current", { mode: "boolean" }).notNull().default(true),
    uploadedAt: text("uploaded_at").notNull(),
    ...timestamps,
  },
  (table) => [
    index("paper_documents_paper_idx").on(table.paperId),
    uniqueIndex("paper_documents_sha_idx").on(table.paperId, table.sha256),
  ],
);

export const paperReadings = sqliteTable(
  "paper_readings",
  {
    id: text("id").primaryKey(),
    paperId: text("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    researchProblem: text("research_problem").notNull(),
    motivation: text("motivation").notNull(),
    priorLimitations: text("prior_limitations").notNull(),
    methodSummary: text("method_summary").notNull(),
    experimentSummary: text("experiment_summary").notNull(),
    mainResults: text("main_results").notNull(),
    claimedContributions: text("claimed_contributions", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    assumptions: text("assumptions", { mode: "json" }).$type<string[]>().notNull(),
    limitations: text("limitations", { mode: "json" }).$type<string[]>().notNull(),
    futureWork: text("future_work", { mode: "json" }).$type<string[]>().notNull(),
    plainSummary: text("plain_summary").notNull(),
    technicalSummary: text("technical_summary").notNull(),
    uncertainties: text("uncertainties", { mode: "json" }).$type<string[]>().notNull(),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    sourceScope: text("source_scope").notNull().default("full_text"),
    sourceSha256: text("source_sha256"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("paper_readings_paper_prompt_idx").on(
      table.paperId,
      table.promptVersion,
    ),
  ],
);

export const evidence = sqliteTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    paperReadingId: text("paper_reading_id")
      .notNull()
      .references(() => paperReadings.id, { onDelete: "cascade" }),
    claimType: text("claim_type").notNull(),
    claimText: text("claim_text").notNull(),
    pageNumber: integer("page_number").notNull(),
    section: text("section").notNull(),
    locator: text("locator").notNull().default(""),
    evidenceExcerpt: text("evidence_excerpt").notNull(),
    confidence: integer("confidence").notNull(),
    ...timestamps,
  },
  (table) => [index("evidence_reading_idx").on(table.paperReadingId)],
);

export const researchProfiles = sqliteTable(
  "research_profiles",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => mentors.id, { onDelete: "cascade" }),
    overallSummary: text("overall_summary").notNull(),
    currentFocus: text("current_focus").notNull(),
    researchStyle: text("research_style").notNull(),
    facts: text("facts", { mode: "json" }).$type<string[]>().notNull(),
    analyses: text("analyses", { mode: "json" }).$type<string[]>().notNull(),
    inferences: text("inferences", { mode: "json" }).$type<string[]>().notNull(),
    opportunities: text("opportunities", { mode: "json" }).$type<string[]>().notNull(),
    uncertainties: text("uncertainties", { mode: "json" }).$type<string[]>().notNull(),
    timeline: text("timeline", { mode: "json" })
      .$type<Array<{ year: number; event: string; paperIds: string[] }>>()
      .notNull(),
    completedPaperCount: integer("completed_paper_count").notNull(),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    ...timestamps,
  },
  (table) => [uniqueIndex("research_profiles_mentor_idx").on(table.mentorId)],
);

export const researchThemes = sqliteTable(
  "research_themes",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => researchProfiles.id, { onDelete: "cascade" }),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => mentors.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    startYear: integer("start_year").notNull(),
    lastActiveYear: integer("last_active_year").notNull(),
    trend: text("trend").notNull(),
    confidence: integer("confidence").notNull(),
    ...timestamps,
  },
  (table) => [
    index("research_themes_mentor_idx").on(table.mentorId),
    uniqueIndex("research_themes_profile_name_idx").on(table.profileId, table.name),
  ],
);

export const researchThemePapers = sqliteTable(
  "research_theme_papers",
  {
    id: text("id").primaryKey(),
    themeId: text("theme_id")
      .notNull()
      .references(() => researchThemes.id, { onDelete: "cascade" }),
    paperId: text("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (table) => [
    index("research_theme_papers_theme_idx").on(table.themeId),
    uniqueIndex("research_theme_papers_unique_idx").on(table.themeId, table.paperId),
  ],
);

export const questions = sqliteTable(
  "questions",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => mentors.id, { onDelete: "cascade" }),
    questionType: text("question_type").notNull(),
    questionText: text("question_text").notNull(),
    initialReasoning: text("initial_reasoning").notNull(),
    sourcePaperIds: text("source_paper_ids", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    evidenceIds: text("evidence_ids", { mode: "json" }).$type<string[]>().notNull(),
    answerStatus: text("answer_status").notNull(),
    alreadyAnsweredEvidenceIds: text("already_answered_evidence_ids", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    alreadyAnsweredRisk: integer("already_answered_risk").notNull(),
    understandingErrorRisk: integer("understanding_error_risk").notNull(),
    answerEffort: text("answer_effort").notNull(),
    firstEmailScore: integer("first_email_score").notNull(),
    reviewStatus: text("review_status").notNull().default("pending"),
    userEditedText: text("user_edited_text"),
    selectedForEmail: integer("selected_for_email", { mode: "boolean" })
      .notNull()
      .default(false),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    ...timestamps,
  },
  (table) => [
    index("questions_mentor_idx").on(table.mentorId),
    index("questions_review_idx").on(table.reviewStatus),
    index("questions_email_score_idx").on(table.firstEmailScore),
  ],
);

export type UserProject = {
  name: string;
  description: string;
  url?: string;
};

export type DraftSentenceBasis = {
  sentence: string;
  sourceType:
    | "user_profile"
    | "mentor_profile"
    | "paper"
    | "question"
    | "template";
  sourceIds: string[];
  explanation: string;
};

export const userProfiles = sqliteTable("user_profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  currentRole: text("current_role").notNull().default(""),
  learningGoals: text("learning_goals").notNull().default(""),
  researchInterests: text("research_interests", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .default([]),
  skills: text("skills", { mode: "json" }).$type<string[]>().notNull().default([]),
  projects: text("projects", { mode: "json" })
    .$type<UserProject[]>()
    .notNull()
    .default([]),
  weeklyTimeCommitment: text("weekly_time_commitment").notNull().default(""),
  portfolioLinks: text("portfolio_links", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .default([]),
  collaborationPreferences: text("collaboration_preferences")
    .notNull()
    .default(""),
  constraints: text("constraints").notNull().default(""),
  ...timestamps,
});

export const emailTemplates = sqliteTable("email_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  language: text("language").notNull().default("zh-CN"),
  subjectInstructions: text("subject_instructions").notNull(),
  bodyInstructions: text("body_instructions").notNull(),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  ...timestamps,
});

export const emailDrafts = sqliteTable(
  "email_drafts",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => mentors.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "restrict" }),
    userProfileId: text("user_profile_id")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "restrict" }),
    templateId: text("template_id")
      .notNull()
      .references(() => emailTemplates.id, { onDelete: "restrict" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    sentenceBases: text("sentence_bases", { mode: "json" })
      .$type<DraftSentenceBasis[]>()
      .notNull(),
    factualWarnings: text("factual_warnings", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    firstPersonWarnings: text("first_person_warnings", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    reviewStatus: text("review_status").notNull().default("draft"),
    contactStatus: text("contact_status").notNull().default("not_contacted"),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    generationVersion: integer("generation_version").notNull().default(1),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    reviewedAt: text("reviewed_at"),
    manuallySentAt: text("manually_sent_at"),
    ...timestamps,
  },
  (table) => [
    index("email_drafts_mentor_idx").on(table.mentorId),
    index("email_drafts_review_idx").on(table.reviewStatus),
    index("email_drafts_contact_idx").on(table.contactStatus),
  ],
);

export const emailDraftRevisions = sqliteTable(
  "email_draft_revisions",
  {
    id: text("id").primaryKey(),
    draftId: text("draft_id")
      .notNull()
      .references(() => emailDrafts.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    editedBy: text("edited_by").notNull(),
    changeNote: text("change_note").notNull().default(""),
    ...timestamps,
  },
  (table) => [
    index("email_draft_revisions_draft_idx").on(table.draftId),
    uniqueIndex("email_draft_revisions_number_idx").on(
      table.draftId,
      table.revisionNumber,
    ),
  ],
);

export type DiscoverySource = {
  sourceName:
    | "institution"
    | "openalex"
    | "crossref"
    | "dblp"
    | "semanticscholar"
    | "manual";
  sourceId: string | null;
  sourceUrl: string;
  worksMatched: number;
  quality: {
    score: number;
    authority: number;
    identityEvidence: number;
    scopeFit: number;
    freshness: number;
    penalties: number;
    reasons: string[];
  };
};

export const discoverySearches = sqliteTable(
  "discovery_searches",
  {
    id: text("id").primaryKey(),
    region: text("region").notNull().default(""),
    institutionQuery: text("institution_query").notNull(),
    departmentQuery: text("department_query").notNull().default(""),
    researchKeywords: text("research_keywords", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    maxCandidates: integer("max_candidates").notNull().default(50),
    status: text("status").notNull().default("running"),
    sourcesQueried: text("sources_queried", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    sourceErrors: text("source_errors", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    resultCount: integer("result_count").notNull().default(0),
    confirmedCount: integer("confirmed_count").notNull().default(0),
    estimatedCostUsd: integer("estimated_cost_usd_micros").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index("discovery_searches_status_idx").on(table.status),
    index("discovery_searches_created_idx").on(table.createdAt),
  ],
);

export const mentorCandidates = sqliteTable(
  "mentor_candidates",
  {
    id: text("id").primaryKey(),
    searchId: text("search_id")
      .notNull()
      .references(() => discoverySearches.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    institution: text("institution").notNull(),
    department: text("department").notNull().default(""),
    researchTopics: text("research_topics", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    openalexId: text("openalex_id"),
    orcid: text("orcid"),
    worksCount: integer("works_count").notNull().default(0),
    citedByCount: integer("cited_by_count").notNull().default(0),
    hIndex: integer("h_index").notNull().default(0),
    identityConfidence: integer("identity_confidence").notNull().default(0),
    matchScore: integer("match_score").notNull().default(0),
    sourceQualityScore: integer("source_quality_score").notNull().default(0),
    identityConflicts: text("identity_conflicts", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    sourceCount: integer("source_count").notNull().default(1),
    sources: text("sources", { mode: "json" }).$type<DiscoverySource[]>().notNull(),
    reviewStatus: text("review_status").notNull().default("pending"),
    mentorId: text("mentor_id").references(() => mentors.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    index("mentor_candidates_search_idx").on(table.searchId),
    index("mentor_candidates_review_idx").on(table.reviewStatus),
    uniqueIndex("mentor_candidates_search_identity_idx").on(
      table.searchId,
      table.normalizedName,
      table.institution,
    ),
  ],
);

export const modelConfigurations = sqliteTable("model_configurations", {
  workflow: text("workflow").primaryKey(),
  modelName: text("model_name").notNull(),
  inputCostUsdMicrosPerMillion: integer(
    "input_cost_usd_micros_per_million",
  )
    .notNull()
    .default(0),
  outputCostUsdMicrosPerMillion: integer(
    "output_cost_usd_micros_per_million",
  )
    .notNull()
    .default(0),
  ...timestamps,
});

export const resultCaches = sqliteTable(
  "result_caches",
  {
    cacheKey: text("cache_key").primaryKey(),
    purpose: text("purpose").notNull(),
    inputHash: text("input_hash").notNull(),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    payload: text("payload", { mode: "json" }).$type<unknown>().notNull(),
    hitCount: integer("hit_count").notNull().default(0),
    lastHitAt: text("last_hit_at"),
    ...timestamps,
  },
  (table) => [
    index("result_caches_purpose_idx").on(table.purpose),
    index("result_caches_input_idx").on(table.inputHash),
  ],
);

export const modelCalls = sqliteTable(
  "model_calls",
  {
    id: text("id").primaryKey(),
    workflow: text("workflow").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    modelName: text("model_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    estimatedCostUsdMicros: integer("estimated_cost_usd_micros")
      .notNull()
      .default(0),
    cacheKey: text("cache_key"),
    cacheHit: integer("cache_hit", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    errorMessage: text("error_message"),
    ...timestamps,
  },
  (table) => [
    index("model_calls_workflow_idx").on(table.workflow),
    index("model_calls_entity_idx").on(table.entityType, table.entityId),
    index("model_calls_status_idx").on(table.status),
  ],
);

export const appLogs = sqliteTable(
  "app_logs",
  {
    id: text("id").primaryKey(),
    level: text("level").notNull(),
    event: text("event").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    message: text("message").notNull(),
    details: text("details", { mode: "json" }).$type<unknown>(),
    ...timestamps,
  },
  (table) => [
    index("app_logs_level_idx").on(table.level),
    index("app_logs_event_idx").on(table.event),
    index("app_logs_created_idx").on(table.createdAt),
  ],
);

export type QualityMetric = {
  key: string;
  label: string;
  numerator: number;
  denominator: number;
  percentage: number;
  threshold: number;
  passed: boolean;
};

export const qualitySnapshots = sqliteTable(
  "quality_snapshots",
  {
    id: text("id").primaryKey(),
    metrics: text("metrics", { mode: "json" })
      .$type<QualityMetric[]>()
      .notNull(),
    overallScore: integer("overall_score").notNull(),
    passedCount: integer("passed_count").notNull(),
    totalCount: integer("total_count").notNull(),
    notes: text("notes", { mode: "json" }).$type<string[]>().notNull(),
    ...timestamps,
  },
  (table) => [index("quality_snapshots_created_idx").on(table.createdAt)],
);

export const analysisJobs = sqliteTable(
  "analysis_jobs",
  {
    id: text("id").primaryKey(),
    jobType: text("job_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    status: text("status").notNull().default("queued"),
    progressCurrent: integer("progress_current").notNull().default(0),
    progressTotal: integer("progress_total").notNull().default(1),
    attemptCount: integer("attempt_count").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    lastError: text("last_error"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    ...timestamps,
  },
  (table) => [
    index("analysis_jobs_entity_idx").on(table.entityType, table.entityId),
    index("analysis_jobs_status_idx").on(table.status),
  ],
);
