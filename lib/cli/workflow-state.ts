import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";

const WorkflowStepSchema = z.object({
  completedAt: z.string().datetime(),
  data: z.record(z.string(), z.unknown()),
});

export const WorkflowStateSchema = z.object({
  schemaVersion: z.literal("1"),
  runId: z.string().uuid(),
  scope: z.object({
    region: z.string(),
    institutionQuery: z.string().min(1),
    departmentQuery: z.string(),
    researchKeywords: z.array(z.string().min(1)).min(1),
    maxCandidates: z.number().int().min(1).max(100),
  }),
  status: z.enum(["active", "complete"]),
  steps: z.record(z.string(), WorkflowStepSchema),
  pendingStep: z
    .object({
      step: z.string().min(1),
      startedAt: z.string().datetime(),
    })
    .nullable()
    .default(null),
  nextAction: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type WorkflowState = z.infer<typeof WorkflowStateSchema>;

export async function readWorkflowState(path: string) {
  const absolutePath = resolve(path);
  const raw = await readFile(absolutePath, "utf8");
  return {
    path: absolutePath,
    state: WorkflowStateSchema.parse(JSON.parse(raw)),
  };
}

export async function createWorkflowState(
  path: string,
  scope: WorkflowState["scope"],
) {
  const absolutePath = resolve(path);
  const now = new Date().toISOString();
  const state = WorkflowStateSchema.parse({
    schemaVersion: "1",
    runId: crypto.randomUUID(),
    scope,
    status: "active",
    steps: {},
    pendingStep: null,
    nextAction: "Run workflow discover.",
    createdAt: now,
    updatedAt: now,
  });
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, `${JSON.stringify(state, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
  return { path: absolutePath, state };
}

export async function completeWorkflowStep(options: {
  path: string;
  step: string;
  data: Record<string, unknown>;
  nextAction: string;
  complete?: boolean;
}) {
  const current = await readWorkflowState(options.path);
  const now = new Date().toISOString();
  const state = WorkflowStateSchema.parse({
    ...current.state,
    status: options.complete ? "complete" : "active",
    steps: {
      ...current.state.steps,
      [options.step]: { completedAt: now, data: options.data },
    },
    pendingStep: null,
    nextAction: options.nextAction,
    updatedAt: now,
  });
  const temporaryPath = `${current.path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporaryPath, current.path);
  return { path: current.path, state };
}

export async function beginWorkflowStep(path: string, step: string) {
  const current = await readWorkflowState(path);
  const now = new Date().toISOString();
  const state = WorkflowStateSchema.parse({
    ...current.state,
    pendingStep: { step, startedAt: now },
    updatedAt: now,
  });
  const temporaryPath = `${current.path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporaryPath, current.path);
  return { path: current.path, state };
}

export async function clearPendingWorkflowStep(path: string) {
  const current = await readWorkflowState(path);
  const previous = current.state.pendingStep;
  const now = new Date().toISOString();
  const state = WorkflowStateSchema.parse({
    ...current.state,
    pendingStep: null,
    nextAction: previous
      ? `Retry or reconcile step ${previous.step}.`
      : current.state.nextAction,
    updatedAt: now,
  });
  const temporaryPath = `${current.path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporaryPath, current.path);
  return { path: current.path, state, previous };
}
