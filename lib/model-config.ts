import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { modelCalls, modelConfigurations } from "@/db/schema";
export { estimateModelCostUsdMicros } from "@/lib/model-cost";

export const MODEL_WORKFLOWS = [
  "paper_reading",
  "research_profile",
  "question_generation",
  "email_draft",
] as const;

export type ModelWorkflow = (typeof MODEL_WORKFLOWS)[number];

export async function getModelConfiguration(
  workflow: ModelWorkflow,
  fallbackModel = "gpt-5.6",
) {
  const [configuration] = await getDb()
    .select()
    .from(modelConfigurations)
    .where(eq(modelConfigurations.workflow, workflow))
    .limit(1);
  return (
    configuration ?? {
      workflow,
      modelName: fallbackModel,
      inputCostUsdMicrosPerMillion: 0,
      outputCostUsdMicrosPerMillion: 0,
    }
  );
}

export async function recordModelCall(options: {
  workflow: ModelWorkflow;
  entityType: string;
  entityId: string;
  modelName: string;
  promptVersion: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsdMicros?: number;
  cacheKey?: string | null;
  cacheHit?: boolean;
  status: "completed" | "failed";
  durationMs: number;
  errorMessage?: string | null;
}) {
  await getDb().insert(modelCalls).values({
    id: crypto.randomUUID(),
    workflow: options.workflow,
    entityType: options.entityType,
    entityId: options.entityId,
    modelName: options.modelName,
    promptVersion: options.promptVersion,
    inputTokens: options.inputTokens ?? 0,
    outputTokens: options.outputTokens ?? 0,
    totalTokens: options.totalTokens ?? 0,
    estimatedCostUsdMicros: options.estimatedCostUsdMicros ?? 0,
    cacheKey: options.cacheKey ?? null,
    cacheHit: options.cacheHit ?? false,
    status: options.status,
    durationMs: options.durationMs,
    errorMessage: options.errorMessage ?? null,
  });
}
