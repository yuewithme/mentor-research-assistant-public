import { Command, CommanderError } from "commander";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import {
  ResearchFieldPlanSchema,
  selectSixPapers,
} from "../reading-selection.ts";
import {
  beginWorkflowStep,
  clearPendingWorkflowStep,
  completeWorkflowStep,
  createWorkflowState,
  readWorkflowState,
} from "./workflow-state.ts";

export const CLI_EXIT_CODES = {
  success: 0,
  usage: 2,
  configuration: 3,
  network: 4,
  api: 5,
  internal: 70,
} as const;

type Writable = {
  write(value: string): unknown;
};

type CliDependencies = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  stdout?: Writable;
  stderr?: Writable;
};

class CliFailure extends Error {
  readonly code: string;
  readonly exitCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    exitCode: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }
}

const HealthSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("mentor-research-assistant"),
  emailSendingEnabled: z.literal(false),
});

const MentorsSchema = z.object({
  mentors: z.array(
    z
      .object({
        id: z.string(),
        name: z.string(),
        institution: z.string(),
      })
      .passthrough(),
  ),
});

const ProgressSchema = z
  .object({
    mentors: z.number().int().nonnegative(),
    papers: z.object({
      total: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative(),
    }),
    jobs: z.object({
      total: z.number().int().nonnegative(),
      queued: z.number().int().nonnegative(),
      running: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      paused: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    }),
  })
  .passthrough();

const DiscoveryResponseSchema = z.object({
  search: z.object({
    id: z.string(),
    status: z.string(),
    resultCount: z.number().int().nonnegative(),
    sourcesQueried: z.array(z.string()),
    sourceErrors: z.array(z.string()),
  }),
  candidates: z.array(z.object({ id: z.string().optional() }).passthrough()),
});

const CandidateReviewSchema = z.object({
  confirmed: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
  mentors: z
    .array(z.object({ id: z.string(), name: z.string() }).passthrough())
    .optional(),
  analysisStarted: z.literal(false).optional(),
});

const PublicationCollectionSchema = z.object({
  mentor: z.object({
    id: z.string(),
    name: z.string(),
    institution: z.string(),
  }),
  candidates: z.array(z.record(z.string(), z.unknown())),
  coverage: z.record(z.string(), z.unknown()),
  requiresReview: z.literal(true),
  imported: z.literal(0),
  analysisStarted: z.literal(false),
});

const ReviewedPublicationsSchema = z
  .object({
    reviewedByAgent: z.boolean().optional(),
    reviewedByUser: z.boolean().optional(),
    candidates: z
      .array(
        z
          .object({
            reviewStatus: z.enum(["approved", "rejected", "uncertain"]),
            title: z.string().min(1),
            abstract: z.string().default(""),
            doi: z.string().nullable().optional(),
            publicationYear: z.number().int().nullable().optional(),
            venue: z.string().default(""),
            authors: z.array(z.string()).default([]),
            mentorAuthorPosition: z
              .number()
              .int()
              .positive()
              .nullable()
              .optional(),
            mentorIdentityConfidence: z.number().int().min(0).max(100),
            versionType: z
              .enum(["journal", "conference", "preprint", "unknown"])
              .default("unknown"),
            sourceUrl: z.string().url().nullable().optional(),
            fullTextStatus: z
              .enum(["available", "abstract_only", "unavailable", "unknown"])
              .default("unknown"),
          })
          .passthrough(),
      )
      .min(1),
  })
  .refine(
    (value) => value.reviewedByAgent === true || value.reviewedByUser === true,
    {
      message: "A completed agent or legacy user attribution review is required.",
    },
  );

const PaperImportResponseSchema = z.object({
  imported: z.array(z.object({ id: z.string() }).passthrough()),
  merged: z.array(z.object({ id: z.string() }).passthrough()),
  summary: z.object({
    received: z.number().int().nonnegative(),
    imported: z.number().int().nonnegative(),
    merged: z.number().int().nonnegative(),
    pendingAttribution: z.number().int().nonnegative(),
  }),
});

const ReadingImportResponseSchema = z.object({
  readingId: z.string(),
  paperId: z.string(),
  sourceSha256: z.string(),
  evidenceCount: z.number().int().positive(),
  downstreamStarted: z.literal(false),
  requiresHumanReview: z.literal(true),
});

const ProfileGenerationSchema = z.object({
  profileId: z.string(),
  completedPaperCount: z.number().int().nonnegative(),
  themeCount: z.number().int().nonnegative(),
});

const QuestionGenerationSchema = z.object({
  questions: z.array(z.object({ id: z.string() }).passthrough()),
  summary: z.object({
    total: z.number().int().nonnegative(),
    firstEmailEligible: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    selectedQuestionId: z.string().nullable(),
  }),
});

const DraftGenerationSchema = z.object({
  draft: z.object({
    id: z.string(),
    reviewStatus: z.string(),
  }).passthrough(),
});

function writeJson(target: Writable, payload: unknown) {
  target.write(`${JSON.stringify(payload)}\n`);
}

function resolveBaseUrl(value: string | undefined) {
  const candidate = value?.trim() || "http://127.0.0.1:3000";
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new CliFailure(
      "invalid_base_url",
      "MENTOR_API_BASE_URL or --base-url must be an absolute HTTP(S) URL.",
      CLI_EXIT_CODES.configuration,
    );
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new CliFailure(
      "invalid_base_url",
      "MENTOR_API_BASE_URL or --base-url must use HTTP(S).",
      CLI_EXIT_CODES.configuration,
    );
  }
  return url.toString().replace(/\/$/, "");
}

async function requestJson<T>(options: {
  fetchImpl: typeof fetch;
  baseUrl: string;
  path: string;
  schema: z.ZodType<T>;
  method?: "GET" | "POST" | "PATCH" | "PUT";
  body?: unknown;
}) {
  let response: Response;
  try {
    response = await options.fetchImpl(`${options.baseUrl}${options.path}`, {
      method: options.method ?? "GET",
      headers: {
        accept: "application/json",
        ...(options.body === undefined
          ? {}
          : { "content-type": "application/json" }),
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new CliFailure(
      "network_error",
      "Could not reach the mentor assistant API.",
      CLI_EXIT_CODES.network,
      { baseUrl: options.baseUrl },
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CliFailure(
      "invalid_api_response",
      "The API returned a non-JSON response.",
      CLI_EXIT_CODES.api,
      { status: response.status },
    );
  }
  if (!response.ok) {
    const apiError = z
      .object({
        error: z.string().optional(),
        message: z.string().optional(),
        factualWarnings: z.array(z.string()).optional(),
        firstPersonWarnings: z.array(z.string()).optional(),
      })
      .safeParse(payload);
    const diagnosticDetails = apiError.success
      ? {
          ...(apiError.data.factualWarnings
            ? { factualWarnings: apiError.data.factualWarnings }
            : {}),
          ...(apiError.data.firstPersonWarnings
            ? { firstPersonWarnings: apiError.data.firstPersonWarnings }
            : {}),
        }
      : {};
    throw new CliFailure(
      apiError.data?.error ?? "api_error",
      apiError.data?.message ?? `The API returned HTTP ${response.status}.`,
      CLI_EXIT_CODES.api,
      { status: response.status, ...diagnosticDetails },
    );
  }

  const parsed = options.schema.safeParse(payload);
  if (!parsed.success) {
    throw new CliFailure(
      "invalid_api_contract",
      "The API response did not match the mentorctl contract.",
      CLI_EXIT_CODES.api,
      { status: response.status },
    );
  }
  return parsed.data;
}

async function getJson<T>(
  options: Omit<Parameters<typeof requestJson<T>>[0], "method" | "body">,
) {
  return requestJson(options);
}

function requireConfirmation(actual: string | undefined, expected: string) {
  if (actual !== expected) {
    throw new CliFailure(
      "confirmation_required",
      `This command requires --confirm "${expected}".`,
      CLI_EXIT_CODES.usage,
    );
  }
}

function commaSeparated(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function readJsonFile(path: string) {
  try {
    return JSON.parse(await readFile(resolve(path), "utf8")) as unknown;
  } catch {
    throw new CliFailure(
      "invalid_input_file",
      `Could not read valid JSON from ${path}.`,
      CLI_EXIT_CODES.configuration,
    );
  }
}

const FieldPlanStepDataSchema = z.object({
  mentorId: z.string().min(1),
  planPath: z.string().min(1),
  planSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const ReadySelectionStepDataSchema = z.object({
  status: z.literal("ready"),
  mentorId: z.string().min(1),
  fieldId: z.string().min(1),
  fieldName: z.string().min(1),
  selectedPapers: z
    .array(
      z
        .object({
          paperId: z.string().min(1),
          selectedAs: z.enum(["classic", "recent"]),
        })
        .passthrough(),
    )
    .length(6),
});

async function readFieldPlanFile(path: string) {
  const planPath = resolve(path);
  let raw: string;
  try {
    raw = await readFile(planPath, "utf8");
  } catch {
    throw new CliFailure(
      "invalid_field_plan",
      `Could not read the research field plan from ${path}.`,
      CLI_EXIT_CODES.configuration,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new CliFailure(
      "invalid_field_plan",
      "The research field plan is not valid JSON.",
      CLI_EXIT_CODES.configuration,
    );
  }
  const parsed = ResearchFieldPlanSchema.safeParse(json);
  if (!parsed.success) {
    throw new CliFailure(
      "invalid_field_plan",
      "The research field plan does not meet the evidence and attribution contract.",
      CLI_EXIT_CODES.configuration,
    );
  }
  return {
    path: planPath,
    sha256: createHash("sha256").update(raw).digest("hex"),
    plan: parsed.data,
  };
}

function readySelections(
  state: Awaited<ReturnType<typeof readWorkflowState>>["state"],
  mentorId?: string,
) {
  return Object.values(state.steps)
    .map((step) => ReadySelectionStepDataSchema.safeParse(step.data))
    .filter((result) => result.success)
    .map((result) => result.data)
    .filter((selection) => !mentorId || selection.mentorId === mentorId);
}

function hasFieldPlan(
  state: Awaited<ReturnType<typeof readWorkflowState>>["state"],
  mentorId?: string,
) {
  return Object.keys(state.steps).some(
    (step) =>
      step === `field_plan:${mentorId}` ||
      (!mentorId && step.startsWith("field_plan:")),
  );
}

function importedReadingPaperIds(
  state: Awaited<ReturnType<typeof readWorkflowState>>["state"],
) {
  return new Set(
    Object.entries(state.steps)
      .filter(([step]) => step.startsWith("reading_import:"))
      .map(([, value]) =>
        z.object({ paperId: z.string().min(1) }).safeParse(value.data),
      )
      .filter((result) => result.success)
      .map((result) => result.data.paperId),
  );
}

async function workflowStep(options: {
  statePath: string;
  step: string;
  nextAction: string;
  complete?: boolean;
  run: () => Promise<Record<string, unknown>>;
}) {
  let current;
  try {
    current = await readWorkflowState(options.statePath);
  } catch {
    throw new CliFailure(
      "invalid_workflow_state",
      "The workflow state file is missing or invalid.",
      CLI_EXIT_CODES.configuration,
    );
  }
  const completed = current.state.steps[options.step];
  if (completed) {
    return {
      resumed: true,
      statePath: current.path,
      step: options.step,
      ...completed.data,
    };
  }
  if (current.state.pendingStep) {
    throw new CliFailure(
      "workflow_reconciliation_required",
      `Step ${current.state.pendingStep.step} may have reached the API before the connection was interrupted. Inspect server state, then use workflow reconcile before retrying.`,
      CLI_EXIT_CODES.api,
      {
        pendingStep: current.state.pendingStep.step,
        startedAt: current.state.pendingStep.startedAt,
      },
    );
  }
  await beginWorkflowStep(current.path, options.step);
  const data = await options.run();
  const updated = await completeWorkflowStep({
    path: current.path,
    step: options.step,
    data,
    nextAction: options.nextAction,
    complete: options.complete,
  });
  return {
    resumed: false,
    statePath: updated.path,
    step: options.step,
    ...data,
  };
}

export async function runMentorCli(
  argv: string[],
  dependencies: CliDependencies = {},
) {
  const env = dependencies.env ?? process.env;
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;
  const program = new Command();
  let selectedBaseUrl = env.MENTOR_API_BASE_URL;

  program
    .name("mentorctl")
    .description("Machine-readable CLI for the mentor research assistant")
    .version("0.1.0")
    .option("--base-url <url>", "mentor assistant API base URL")
    .exitOverride()
    .configureOutput({
      writeOut: (value) => stdout.write(value),
      writeErr: () => undefined,
    });

  program.hook("preAction", (command) => {
    selectedBaseUrl = command.optsWithGlobals().baseUrl ?? selectedBaseUrl;
  });

  program
    .command("doctor")
    .description("check API reachability and safety invariants")
    .action(async () => {
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const health = await getJson({
        fetchImpl,
        baseUrl,
        path: "/api/health",
        schema: HealthSchema,
      });
      writeJson(stdout, {
        ok: true,
        command: "doctor",
        data: { baseUrl, ...health },
      });
    });

  const mentors = program
    .command("mentors")
    .description("query mentor records");
  mentors
    .command("list")
    .description("list mentors")
    .option("--institution <name>", "filter by institution")
    .option("--identity-status <status>", "filter by identity status")
    .action(async (options) => {
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const query = new URLSearchParams();
      if (options.institution) query.set("institution", options.institution);
      if (options.identityStatus) {
        query.set("identityStatus", options.identityStatus);
      }
      const suffix = query.size ? `?${query.toString()}` : "";
      const result = await getJson({
        fetchImpl,
        baseUrl,
        path: `/api/mentors${suffix}`,
        schema: MentorsSchema,
      });
      writeJson(stdout, {
        ok: true,
        command: "mentors.list",
        data: result,
      });
    });

  program
    .command("progress")
    .description("show aggregate workflow progress")
    .action(async () => {
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await getJson({
        fetchImpl,
        baseUrl,
        path: "/api/progress",
        schema: ProgressSchema,
      });
      writeJson(stdout, {
        ok: true,
        command: "progress",
        data: result,
      });
    });

  const workflow = program
    .command("workflow")
    .description(
      "run a resumable mentor workflow with one research-field gate and final draft review",
    );

  workflow
    .command("init")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--institution <name>", "target institution")
    .requiredOption("--keywords <csv>", "research keywords")
    .option("--region <name>", "target region", "")
    .option("--department <name>", "target department", "")
    .option("--max-candidates <count>", "candidate limit", "20")
    .action(async (options) => {
      const maxCandidates = Number.parseInt(options.maxCandidates, 10);
      if (!Number.isInteger(maxCandidates) || maxCandidates < 1 || maxCandidates > 100) {
        throw new CliFailure(
          "invalid_candidate_limit",
          "--max-candidates must be an integer from 1 to 100.",
          CLI_EXIT_CODES.usage,
        );
      }
      const researchKeywords = commaSeparated(options.keywords);
      if (!researchKeywords.length) {
        throw new CliFailure(
          "research_keywords_required",
          "--keywords must contain at least one non-empty value.",
          CLI_EXIT_CODES.usage,
        );
      }
      const created = await createWorkflowState(options.state, {
        region: options.region,
        institutionQuery: options.institution,
        departmentQuery: options.department,
        researchKeywords,
        maxCandidates,
      }).catch(() => {
        throw new CliFailure(
          "workflow_state_exists",
          "The workflow state file already exists or cannot be created.",
          CLI_EXIT_CODES.configuration,
        );
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.init",
        data: { statePath: created.path, state: created.state },
      });
    });

  workflow
    .command("status")
    .requiredOption("--state <path>", "local workflow state JSON")
    .action(async (options) => {
      let current;
      try {
        current = await readWorkflowState(options.state);
      } catch {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      }
      writeJson(stdout, {
        ok: true,
        command: "workflow.status",
        data: { statePath: current.path, state: current.state },
      });
    });

  workflow
    .command("reconcile")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption(
      "--confirm <phrase>",
      "confirmation after checking server-side state",
    )
    .action(async (options) => {
      requireConfirmation(
        options.confirm,
        "CLEAR PENDING STEP FOR RETRY",
      );
      let cleared;
      try {
        cleared = await clearPendingWorkflowStep(options.state);
      } catch {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      }
      if (!cleared.previous) {
        throw new CliFailure(
          "no_pending_step",
          "The workflow has no pending step to reconcile.",
          CLI_EXIT_CODES.usage,
        );
      }
      writeJson(stdout, {
        ok: true,
        command: "workflow.reconcile",
        data: {
          statePath: cleared.path,
          clearedPendingStep: cleared.previous,
          warning:
            "Retry only after verifying that the prior request did not already complete, or that the target API operation is idempotent.",
        },
      });
    });

  workflow
    .command("discover")
    .requiredOption("--state <path>", "local workflow state JSON")
    .action(async (options) => {
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: "discovery",
        nextAction:
          "Have Codex verify candidate identity against official and corroborating sources, then run workflow review-candidates. Ask the user only about unresolved identity conflicts.",
        run: async () => {
          const current = await readWorkflowState(options.state);
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: "/api/discovery",
            method: "POST",
            body: {
              requestId: current.state.runId,
              ...current.state.scope,
            },
            schema: DiscoveryResponseSchema,
          });
          return {
            searchId: response.search.id,
            resultCount: response.search.resultCount,
            sourcesQueried: response.search.sourcesQueried,
            sourceErrors: response.search.sourceErrors,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.discover",
        data: result,
      });
    });

  workflow
    .command("review-candidates")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--ids <csv>", "Codex-reviewed candidate IDs")
    .requiredOption("--action <action>", "confirm or reject")
    .option("--confirm <phrase>", "legacy confirmation; no longer required")
    .action(async (options) => {
      if (!["confirm", "reject"].includes(options.action)) {
        throw new CliFailure(
          "invalid_review_action",
          "--action must be confirm or reject.",
          CLI_EXIT_CODES.usage,
        );
      }
      const ids = [...new Set(commaSeparated(options.ids))].sort();
      if (!ids.length) {
        throw new CliFailure(
          "candidate_ids_required",
          "At least one candidate ID is required.",
          CLI_EXIT_CODES.usage,
        );
      }
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const step = `candidate_review:${options.action}:${ids.join(",")}`;
      const result = await workflowStep({
        statePath: options.state,
        step,
        nextAction:
          options.action === "confirm"
            ? "Collect publications for each confirmed mentor."
            : "Review more candidates or finish this workflow.",
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: "/api/discovery/candidates/review",
            method: "PATCH",
            body: { candidateIds: ids, action: options.action },
            schema: CandidateReviewSchema,
          });
          return {
            action: options.action,
            candidateIds: ids,
            confirmed: response.confirmed,
            rejected: response.rejected,
            mentorIds: response.mentors?.map((mentor) => mentor.id) ?? [],
            analysisStarted: response.analysisStarted ?? false,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.review-candidates",
        data: result,
      });
    });

  workflow
    .command("collect-papers")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "confirmed mentor ID")
    .requiredOption("--output <path>", "paper review worksheet JSON")
    .option("--max-works <count>", "maximum works per source", "500")
    .action(async (options) => {
      const maxWorks = Number.parseInt(options.maxWorks, 10);
      if (!Number.isInteger(maxWorks) || maxWorks < 1 || maxWorks > 1000) {
        throw new CliFailure(
          "invalid_work_limit",
          "--max-works must be an integer from 1 to 1000.",
          CLI_EXIT_CODES.usage,
        );
      }
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const outputPath = resolve(options.output);
      const result = await workflowStep({
        statePath: options.state,
        step: `paper_collection:${options.mentorId}`,
        nextAction:
          "Codex must verify attribution evidence, set reviewedByAgent=true, and mark each paper approved, rejected, or uncertain. Ask the user only if an uncertainty cannot be resolved.",
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/mentors/${encodeURIComponent(options.mentorId)}/papers/collect`,
            method: "POST",
            body: { maxWorksPerSource: maxWorks },
            schema: PublicationCollectionSchema,
          });
          const worksheet = {
            reviewedByAgent: false,
            mentor: response.mentor,
            coverage: response.coverage,
            candidates: response.candidates.map((candidate) => ({
              ...candidate,
              reviewStatus: "pending",
            })),
          };
          await writeFile(
            outputPath,
            `${JSON.stringify(worksheet, null, 2)}\n`,
            "utf8",
          );
          return {
            mentorId: options.mentorId,
            outputPath,
            candidateCount: response.candidates.length,
            requiresAttributionReview: true,
            requiresUserReview: false,
            imported: 0,
            analysisStarted: false,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.collect-papers",
        data: result,
      });
    });

  workflow
    .command("import-papers")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "confirmed mentor ID")
    .requiredOption("--input <path>", "Codex-reviewed paper worksheet JSON")
    .option("--confirm <phrase>", "legacy confirmation; no longer required")
    .action(async (options) => {
      const reviewed = ReviewedPublicationsSchema.safeParse(
        await readJsonFile(options.input),
      );
      if (!reviewed.success) {
        throw new CliFailure(
          "paper_review_incomplete",
          "The worksheet must set reviewedByAgent=true and classify every candidate.",
          CLI_EXIT_CODES.configuration,
        );
      }
      const uncertain = reviewed.data.candidates.filter(
        (candidate) => candidate.reviewStatus === "uncertain",
      );
      if (uncertain.length) {
        throw new CliFailure(
          "paper_identity_exception",
          "Some paper attributions remain uncertain. Resolve them or ask the user before continuing.",
          CLI_EXIT_CODES.configuration,
          {
            uncertainTitles: uncertain.map((candidate) => candidate.title),
          },
        );
      }
      const approved = reviewed.data.candidates.filter(
        (candidate) => candidate.reviewStatus === "approved",
      );
      if (!approved.length) {
        throw new CliFailure(
          "no_approved_papers",
          "The reviewed worksheet contains no approved papers.",
          CLI_EXIT_CODES.usage,
        );
      }
      const papers = approved.map((candidate) => ({
        title: candidate.title,
        abstract: candidate.abstract,
        ...(candidate.doi ? { doi: candidate.doi } : {}),
        ...(candidate.publicationYear
          ? { publicationYear: candidate.publicationYear }
          : {}),
        venue: candidate.venue,
        authors: candidate.authors,
        ...(candidate.mentorAuthorPosition
          ? { mentorAuthorPosition: candidate.mentorAuthorPosition }
          : {}),
        mentorIdentityConfidence: candidate.mentorIdentityConfidence,
        versionType: candidate.versionType,
        ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl } : {}),
        fullTextStatus: candidate.fullTextStatus,
      }));
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: `paper_import:${options.mentorId}`,
        nextAction:
          "Have Codex cluster the imported catalog into research fields and import the field plan. Do not start paper reading before the user chooses one field.",
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/mentors/${encodeURIComponent(options.mentorId)}/papers`,
            method: "POST",
            body: { papers },
            schema: PaperImportResponseSchema,
          });
          return {
            mentorId: options.mentorId,
            approvedCount: papers.length,
            importedPaperIds: response.imported.map((paper) => paper.id),
            mergedPaperIds: response.merged.map((paper) => paper.id),
            summary: response.summary,
            analysisStarted: false,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.import-papers",
        data: result,
      });
    });

  workflow
    .command("import-field-plan")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "confirmed mentor ID")
    .requiredOption("--input <path>", "Codex-generated research field plan JSON")
    .action(async (options) => {
      const artifact = await readFieldPlanFile(options.input);
      if (artifact.plan.mentorId !== options.mentorId) {
        throw new CliFailure(
          "field_plan_mentor_mismatch",
          "The research field plan belongs to a different mentor.",
          CLI_EXIT_CODES.configuration,
        );
      }
      const result = await workflowStep({
        statePath: options.state,
        step: `field_plan:${options.mentorId}`,
        nextAction:
          "Pause once and ask the user to choose one research field. Then run workflow choose-field; do not ask the user to review the six papers.",
        run: async () => ({
          mentorId: options.mentorId,
          planPath: artifact.path,
          planSha256: artifact.sha256,
          fields: artifact.plan.fields.map((field) => ({
            id: field.id,
            name: field.name,
            description: field.description,
            paperCount: field.papers.length,
          })),
          requiresUserFieldChoice: true,
        }),
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.import-field-plan",
        data: result,
      });
    });

  workflow
    .command("choose-field")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "confirmed mentor ID")
    .requiredOption("--field-id <id>", "user-selected research field ID")
    .requiredOption("--confirm <phrase>", "exact human field-choice phrase")
    .action(async (options) => {
      requireConfirmation(options.confirm, "CHOOSE RESEARCH FIELD");
      const current = await readWorkflowState(options.state).catch(() => {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      });
      const planStep = current.state.steps[`field_plan:${options.mentorId}`];
      const planData = FieldPlanStepDataSchema.safeParse(planStep?.data);
      if (!planData.success) {
        throw new CliFailure(
          "field_plan_required",
          "Import a valid Codex research field plan before choosing a field.",
          CLI_EXIT_CODES.configuration,
        );
      }
      const artifact = await readFieldPlanFile(planData.data.planPath);
      if (
        artifact.sha256 !== planData.data.planSha256 ||
        artifact.plan.mentorId !== options.mentorId
      ) {
        throw new CliFailure(
          "field_plan_changed",
          "The research field plan changed after it was checkpointed. Re-import and inspect it before continuing.",
          CLI_EXIT_CODES.configuration,
        );
      }
      if (!artifact.plan.fields.some((field) => field.id === options.fieldId)) {
        throw new CliFailure(
          "unknown_research_field",
          `The field ${options.fieldId} is not present in the imported plan.`,
          CLI_EXIT_CODES.usage,
        );
      }
      const selection = selectSixPapers(artifact.plan, options.fieldId);
      const result = await workflowStep({
        statePath: options.state,
        step: `field_selection:${options.mentorId}:${options.fieldId}`,
        nextAction:
          selection.status === "ready"
            ? "Continue automatically: acquire, parse, and read the six selected papers, then generate the profile, one selected question, and a review-only draft. Do not ask the user to review the paper list."
            : "Pause for an exception: the chosen field lacks three eligible classic papers or three eligible recent papers. Report the exact shortage and request direction.",
        run: async () => selection,
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.choose-field",
        data: result,
      });
    });

  workflow
    .command("import-reading")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--paper-id <id>", "paper ID")
    .requiredOption("--parsed <path>", "page-preserving parser artifact JSON")
    .requiredOption("--reading <path>", "verified Codex reading artifact JSON")
    .requiredOption("--confirm <phrase>", "exact verified-import phrase")
    .action(async (options) => {
      requireConfirmation(options.confirm, "IMPORT VERIFIED READING");
      const current = await readWorkflowState(options.state).catch(() => {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      });
      const selections = readySelections(current.state);
      if (hasFieldPlan(current.state) && !selections.length) {
        throw new CliFailure(
          "research_field_selection_required",
          "The field plan exists, but no eligible 3+3 reading set is ready. Complete the field choice or resolve its exception before importing readings.",
          CLI_EXIT_CODES.configuration,
        );
      }
      if (
        selections.length &&
        !selections.some((selection) =>
          selection.selectedPapers.some(
            (paper) => paper.paperId === options.paperId,
          ),
        )
      ) {
        throw new CliFailure(
          "paper_not_in_reading_plan",
          "This paper is not in the automatic 3 classic plus 3 recent reading plan.",
          CLI_EXIT_CODES.usage,
          { paperId: options.paperId },
        );
      }
      const parsedDocument = await readJsonFile(options.parsed);
      const readingArtifact = await readJsonFile(options.reading);
      const artifactIdentity = z
        .object({ sourceSha256: z.string().regex(/^[a-f0-9]{64}$/) })
        .safeParse(readingArtifact);
      if (!artifactIdentity.success) {
        throw new CliFailure(
          "invalid_reading_artifact",
          "The reading artifact does not contain a valid source SHA-256.",
          CLI_EXIT_CODES.configuration,
        );
      }
      const sourceSha256 = artifactIdentity.data.sourceSha256;
      const selection = selections.find((candidate) =>
        candidate.selectedPapers.some(
          (paper) => paper.paperId === options.paperId,
        ),
      );
      const alreadyImported = importedReadingPaperIds(current.state);
      const remainingAfterImport = selection
        ? selection.selectedPapers.filter(
            (paper) =>
              paper.paperId !== options.paperId &&
              !alreadyImported.has(paper.paperId),
          )
        : [];
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: `reading_import:${options.paperId}:${sourceSha256}`,
        nextAction:
          selection && remainingAfterImport.length
            ? `Continue automatically with the remaining ${remainingAfterImport.length} selected papers.`
            : selection
              ? "All six selected readings are imported. Generate the mentor profile, one selected question, and a review-only draft without another user pause."
              : "Import at least two verified readings, then generate the mentor profile.",
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/papers/${encodeURIComponent(options.paperId)}/reading`,
            method: "POST",
            body: { parsedDocument, readingArtifact },
            schema: ReadingImportResponseSchema,
          });
          return response;
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.import-reading",
        data: result,
      });
    });

  workflow
    .command("generate-profile")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "mentor ID")
    .requiredOption("--confirm <phrase>", "exact paid-model confirmation phrase")
    .action(async (options) => {
      requireConfirmation(options.confirm, "GENERATE PROFILE");
      const current = await readWorkflowState(options.state).catch(() => {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      });
      const [selection] = readySelections(current.state, options.mentorId);
      if (hasFieldPlan(current.state, options.mentorId) && !selection) {
        throw new CliFailure(
          "research_field_selection_required",
          "The mentor has a field plan but no eligible 3+3 reading set. Resolve the field-selection exception first.",
          CLI_EXIT_CODES.configuration,
        );
      }
      if (selection) {
        const imported = importedReadingPaperIds(current.state);
        const missingPaperIds = selection.selectedPapers
          .map((paper) => paper.paperId)
          .filter((paperId) => !imported.has(paperId));
        if (missingPaperIds.length) {
          throw new CliFailure(
            "selected_readings_incomplete",
            "All six automatically selected papers must have verified readings before profile generation.",
            CLI_EXIT_CODES.configuration,
            { missingPaperIds },
          );
        }
      }
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: `profile:${options.mentorId}`,
        nextAction:
          "Continue automatically and generate question candidates; do not pause for profile review.",
        run: async () =>
          requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/mentors/${encodeURIComponent(options.mentorId)}/profile`,
            method: "POST",
            schema: ProfileGenerationSchema,
          }),
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.generate-profile",
        data: result,
      });
    });

  workflow
    .command("generate-questions")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "mentor ID")
    .requiredOption("--confirm <phrase>", "exact paid-model confirmation phrase")
    .action(async (options) => {
      requireConfirmation(options.confirm, "GENERATE QUESTIONS");
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: `questions:${options.mentorId}`,
        nextAction:
          "If selectedQuestionId is present, generate the review-only email draft automatically without another user pause. Otherwise pause and report that no first-email-safe question was available.",
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/mentors/${encodeURIComponent(options.mentorId)}/questions`,
            method: "POST",
            schema: QuestionGenerationSchema,
          });
          return {
            questionIds: response.questions.map((question) => question.id),
            summary: response.summary,
            selectedQuestionId: response.summary.selectedQuestionId,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.generate-questions",
        data: result,
      });
    });

  workflow
    .command("generate-draft")
    .requiredOption("--state <path>", "local workflow state JSON")
    .requiredOption("--mentor-id <id>", "mentor ID")
    .requiredOption("--confirm <phrase>", "exact paid-model confirmation phrase")
    .option("--template-id <id>", "email template ID")
    .action(async (options) => {
      requireConfirmation(options.confirm, "GENERATE DRAFT");
      const current = await readWorkflowState(options.state).catch(() => {
        throw new CliFailure(
          "invalid_workflow_state",
          "The workflow state file is missing or invalid.",
          CLI_EXIT_CODES.configuration,
        );
      });
      const questionStep = current.state.steps[`questions:${options.mentorId}`];
      const generatedSelection = z
        .object({
          selectedQuestionId: z.string().nullable(),
        })
        .safeParse(questionStep?.data);
      if (
        generatedSelection.success &&
        generatedSelection.data.selectedQuestionId === null
      ) {
        throw new CliFailure(
          "question_selection_exception",
          "No first-email-safe question was selected automatically. Inspect the grounded candidates before drafting.",
          CLI_EXIT_CODES.configuration,
        );
      }
      const baseUrl = resolveBaseUrl(selectedBaseUrl);
      const result = await workflowStep({
        statePath: options.state,
        step: `draft:${options.mentorId}`,
        nextAction:
          "Review and edit the draft in the UI. Sending remains manual and outside mentorctl.",
        complete: true,
        run: async () => {
          const response = await requestJson({
            fetchImpl,
            baseUrl,
            path: `/api/mentors/${encodeURIComponent(options.mentorId)}/draft`,
            method: "POST",
            body: options.templateId
              ? { templateId: options.templateId }
              : {},
            schema: DraftGenerationSchema,
          });
          return {
            draftId: response.draft.id,
            reviewStatus: response.draft.reviewStatus,
            emailSent: false,
          };
        },
      });
      writeJson(stdout, {
        ok: true,
        command: "workflow.generate-draft",
        data: result,
      });
    });

  if (argv.length === 0) {
    writeJson(stderr, {
      ok: false,
      error: {
        code: "invalid_usage",
        message: "A mentorctl command is required. Use --help for usage.",
      },
    });
    return CLI_EXIT_CODES.usage;
  }

  try {
    await program.parseAsync(argv, { from: "user" });
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CommanderError) {
      if (
        error.code === "commander.helpDisplayed" ||
        error.code === "commander.version"
      ) {
        return CLI_EXIT_CODES.success;
      }
      writeJson(stderr, {
        ok: false,
        error: {
          code: "invalid_usage",
          message: error.message,
        },
      });
      return CLI_EXIT_CODES.usage;
    }
    if (error instanceof CliFailure) {
      writeJson(stderr, {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
      return error.exitCode;
    }
    writeJson(stderr, {
      ok: false,
      error: {
        code: "internal_error",
        message: "mentorctl encountered an unexpected error.",
      },
    });
    return CLI_EXIT_CODES.internal;
  }
}
