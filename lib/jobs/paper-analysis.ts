import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import {
  analysisJobs,
  appLogs,
  evidence,
  paperDocuments,
  paperReadings,
  papers,
} from "@/db/schema";
import {
  analyzePaperFromBytes,
  PAPER_READING_PROMPT_VERSION,
  supportsDirectPdfInput,
} from "@/lib/ai/paper-reading";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
} from "@/lib/ai/llm-runtime";
import {
  estimateModelCostUsdMicros,
  getModelConfiguration,
  recordModelCall,
} from "@/lib/model-config";
import {
  readResultCache,
  writeResultCache,
} from "@/lib/result-cache";
import { createResultCacheKey } from "@/lib/cache-key";
import { getRuntimeEnv } from "@/lib/runtime-env";

export class JobConfigurationError extends Error {}
export class JobConflictError extends Error {}
export const MAX_CONCURRENT_ANALYSIS_JOBS = 2;

function usageValue(
  usage: { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null,
) {
  return {
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    totalTokens: usage?.total_tokens ?? 0,
  };
}

export async function runPaperAnalysisJob(jobId: string) {
  const db = getDb();
  const [job] = await db
    .select()
    .from(analysisJobs)
    .where(eq(analysisJobs.id, jobId))
    .limit(1);
  if (!job) throw new Error("Analysis job not found.");
  if (job.status === "completed") return { job, alreadyCompleted: true };
  if (job.status === "paused") throw new JobConflictError("Job is paused.");

  const runningJobs = await db
    .select({ id: analysisJobs.id })
    .from(analysisJobs)
    .where(eq(analysisJobs.status, "running"))
    .limit(MAX_CONCURRENT_ANALYSIS_JOBS);
  if (runningJobs.length >= MAX_CONCURRENT_ANALYSIS_JOBS) {
    throw new JobConflictError("Analysis concurrency limit reached.");
  }

  const [claimed] = await db
    .update(analysisJobs)
    .set({
      status: "running",
      attemptCount: job.attemptCount + 1,
      startedAt: job.startedAt ?? new Date().toISOString(),
      lastError: null,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(analysisJobs.id, jobId),
        ne(analysisJobs.status, "running"),
      ),
    )
    .returning();
  if (!claimed) throw new JobConflictError("Job is already running.");

  const runtime = getRuntimeEnv();
  const llm = resolveLlmRuntimeConfig(runtime);
  if (!isLlmConfigured(llm)) {
    await db
      .update(analysisJobs)
      .set({
        status: "needs_config",
        lastError: "LLM_API_KEY is not configured.",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId));
    throw new JobConfigurationError("LLM_API_KEY is not configured.");
  }
  if (!supportsDirectPdfInput(llm.provider)) {
    const message =
      "The configured LLM requires the local PDF parser before paper analysis.";
    await db
      .update(analysisJobs)
      .set({
        status: "needs_config",
        lastError: message,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId));
    throw new JobConfigurationError(message);
  }
  if (!runtime.FILES) {
    await db
      .update(analysisJobs)
      .set({
        status: "needs_config",
        lastError: "R2 FILES binding is not configured.",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId));
    throw new JobConfigurationError("R2 FILES binding is not configured.");
  }

  try {
    const [paper] = await db
      .select()
      .from(papers)
      .where(eq(papers.id, job.entityId))
      .limit(1);
    if (!paper) throw new Error("Paper not found.");
    if (paper.attributionStatus !== "confirmed") {
      throw new Error("Paper attribution is not confirmed.");
    }

    const [document] = await db
      .select()
      .from(paperDocuments)
      .where(
        and(
          eq(paperDocuments.paperId, paper.id),
          eq(paperDocuments.isCurrent, true),
        ),
      )
      .orderBy(desc(paperDocuments.versionNumber))
      .limit(1);
    if (!document) throw new Error("Full-text PDF is unavailable.");

    const object = await runtime.FILES.get(document.objectKey);
    if (!object) throw new Error("PDF object is missing from storage.");
    const bytes = new Uint8Array(await object.arrayBuffer());
    const configuration = await getModelConfiguration(
      "paper_reading",
      llm.model,
    );
    const cacheKey = createResultCacheKey({
      purpose: "paper_reading",
      inputHash: document.sha256,
      modelName: configuration.modelName,
      promptVersion: PAPER_READING_PROMPT_VERSION,
    });
    const startedAt = Date.now();
    let cacheHit = true;
    let result = await readResultCache<
      Awaited<ReturnType<typeof analyzePaperFromBytes>>
    >(cacheKey);
    if (!result) {
      cacheHit = false;
      result = await analyzePaperFromBytes({
        apiKey: llm.apiKey,
        baseURL: llm.baseURL,
        provider: llm.provider,
        model: configuration.modelName,
        bytes,
        fileName: document.fileName,
        title: paper.title,
      });
      await writeResultCache({
        cacheKey,
        purpose: "paper_reading",
        inputHash: document.sha256,
        modelName: configuration.modelName,
        promptVersion: PAPER_READING_PROMPT_VERSION,
        payload: result,
      });
    }

    for (const item of result.reading.evidence) {
      if (item.pageNumber > document.pageCount) {
        throw new Error(
          `Evidence page ${item.pageNumber} exceeds PDF page count ${document.pageCount}.`,
        );
      }
    }

    const [existingReading] = await db
      .select()
      .from(paperReadings)
      .where(
        and(
          eq(paperReadings.paperId, paper.id),
          eq(paperReadings.promptVersion, PAPER_READING_PROMPT_VERSION),
        ),
      )
      .limit(1);
    const tokens = usageValue(cacheHit ? null : result.usage);
    const readingValues = {
      researchProblem: result.reading.researchProblem,
      motivation: result.reading.motivation,
      priorLimitations: result.reading.priorLimitations,
      methodSummary: result.reading.methodSummary,
      experimentSummary: result.reading.experimentSummary,
      mainResults: result.reading.mainResults,
      claimedContributions: result.reading.claimedContributions,
      assumptions: result.reading.assumptions,
      limitations: result.reading.limitations,
      futureWork: result.reading.futureWork,
      plainSummary: result.reading.plainSummary,
      technicalSummary: result.reading.technicalSummary,
      uncertainties: result.reading.uncertainties,
      modelName: result.model,
      promptVersion: result.promptVersion,
      sourceScope: "full_text",
      ...tokens,
      updatedAt: new Date().toISOString(),
    };

    let readingId: string;
    if (existingReading) {
      readingId = existingReading.id;
      await db
        .delete(evidence)
        .where(eq(evidence.paperReadingId, readingId));
      await db
        .update(paperReadings)
        .set(readingValues)
        .where(eq(paperReadings.id, readingId));
    } else {
      readingId = crypto.randomUUID();
      await db.insert(paperReadings).values({
        id: readingId,
        paperId: paper.id,
        ...readingValues,
      });
    }

    for (let index = 0; index < result.reading.evidence.length; index += 40) {
      const chunk = result.reading.evidence.slice(index, index + 40);
      await db.insert(evidence).values(
        chunk.map((item) => ({
          id: crypto.randomUUID(),
          paperReadingId: readingId,
          ...item,
        })),
      );
    }

    await db
      .update(papers)
      .set({
        readingStatus: "completed",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(papers.id, paper.id));
    const [completedJob] = await db
      .update(analysisJobs)
      .set({
        status: "completed",
        progressCurrent: 1,
        ...tokens,
        finishedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId))
      .returning();
    await recordModelCall({
      workflow: "paper_reading",
      entityType: "paper",
      entityId: paper.id,
      modelName: configuration.modelName,
      promptVersion: PAPER_READING_PROMPT_VERSION,
      ...tokens,
      estimatedCostUsdMicros: cacheHit
        ? 0
        : estimateModelCostUsdMicros(tokens, configuration),
      cacheKey,
      cacheHit,
      status: "completed",
      durationMs: Date.now() - startedAt,
    });

    return {
      job: completedJob,
      readingId,
      alreadyCompleted: false,
      cacheHit,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analysis failed.";
    await db
      .update(analysisJobs)
      .set({
        status: "failed",
        lastError: message,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId));
    await db
      .update(papers)
      .set({
        readingStatus: "failed",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(papers.id, job.entityId));
    await db.insert(appLogs).values({
      id: crypto.randomUUID(),
      level: "error",
      event: "paper_analysis_failed",
      entityType: "paper",
      entityId: job.entityId,
      message,
      details: { jobId },
    });
    throw error;
  }
}
