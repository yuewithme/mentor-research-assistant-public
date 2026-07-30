import { asc } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { modelConfigurations } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  MODEL_WORKFLOWS,
} from "@/lib/model-config";
import { PROMPT_REGISTRY } from "@/lib/prompt-registry";
import { getRuntimeEnv } from "@/lib/runtime-env";
import { resolveLlmRuntimeConfig } from "@/lib/ai/llm-runtime";

const ConfigurationSchema = z.object({
  workflow: z.enum(MODEL_WORKFLOWS),
  modelName: z.string().trim().min(1).max(120),
  inputCostUsdMicrosPerMillion: z.number().int().min(0).max(1_000_000_000),
  outputCostUsdMicrosPerMillion: z.number().int().min(0).max(1_000_000_000),
});

function defaults(modelName: string) {
  return MODEL_WORKFLOWS.map((workflow) => ({
    workflow,
    modelName,
    inputCostUsdMicrosPerMillion: 0,
    outputCostUsdMicrosPerMillion: 0,
  }));
}

export async function GET() {
  try {
    const rows = await getDb()
      .select()
      .from(modelConfigurations)
      .orderBy(asc(modelConfigurations.workflow));
    const fallback = resolveLlmRuntimeConfig(getRuntimeEnv()).model;
    const byWorkflow = new Map(
      rows.map((configuration) => [configuration.workflow, configuration]),
    );
    return Response.json({
      configurations: defaults(fallback).map(
        (item) => byWorkflow.get(item.workflow) ?? item,
      ),
      prompts: PROMPT_REGISTRY,
      pricingNotice:
        "费用单价由用户配置，系统不猜测实时模型价格；0 表示只统计Token。",
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function PUT(request: Request) {
  const parsed = ConfigurationSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const db = getDb();
    const now = new Date().toISOString();
    const [configuration] = await db
      .insert(modelConfigurations)
      .values({ ...parsed.data, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: modelConfigurations.workflow,
        set: {
          modelName: parsed.data.modelName,
          inputCostUsdMicrosPerMillion:
            parsed.data.inputCostUsdMicrosPerMillion,
          outputCostUsdMicrosPerMillion:
            parsed.data.outputCostUsdMicrosPerMillion,
          updatedAt: now,
        },
      })
      .returning();
    return Response.json({ configuration });
  } catch (error) {
    return databaseError(error);
  }
}
