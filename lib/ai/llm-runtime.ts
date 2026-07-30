import type { RuntimeEnv } from "@/lib/runtime-env";

export type LlmProvider = "openai" | "qwen" | "compatible";

export type LlmRuntimeConfig = {
  provider: LlmProvider;
  apiKey?: string;
  baseURL?: string;
  model: string;
  enableThinking?: boolean;
};

const THINKING_WORKFLOWS = new Set([
  "paper_reading",
  "research_profile",
  "question_generation",
]);

function firstNonEmpty(...values: Array<string | undefined>) {
  return values.find((value) => value?.trim())?.trim();
}

function parseOptionalBoolean(value: string | undefined) {
  if (value === undefined || value.trim() === "") return undefined;
  if (/^(1|true|yes|on)$/i.test(value.trim())) return true;
  if (/^(0|false|no|off)$/i.test(value.trim())) return false;
  throw new Error("LLM_ENABLE_THINKING must be true or false.");
}

function resolveProvider(value: string | undefined, baseURL: string | undefined) {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "openai" || normalized === "qwen" || normalized === "compatible") {
    return normalized;
  }
  if (normalized) {
    throw new Error("LLM_PROVIDER must be openai, qwen, or compatible.");
  }
  if (baseURL && /dashscope\.aliyuncs\.com/i.test(baseURL)) return "qwen";
  if (baseURL) return "compatible";
  return "openai";
}

export function resolveLlmRuntimeConfig(env: RuntimeEnv): LlmRuntimeConfig {
  const baseURL = firstNonEmpty(
    env.LLM_BASE_URL,
    env.ADVISOR_API_LLM_BASE_URL,
  );
  const provider = resolveProvider(env.LLM_PROVIDER, baseURL);
  const model = firstNonEmpty(
    env.LLM_MODEL,
    env.ADVISOR_API_LLM_MODEL,
    env.OPENAI_MODEL,
  ) ?? (provider === "qwen" ? "qwen3.7-plus" : "gpt-5.6");

  return {
    provider,
    apiKey: firstNonEmpty(
      env.LLM_API_KEY,
      env.ADVISOR_API_LLM_API_KEY,
      env.OPENAI_API_KEY,
    ),
    baseURL,
    model,
    enableThinking: parseOptionalBoolean(
      firstNonEmpty(
        env.LLM_ENABLE_THINKING,
        env.ADVISOR_API_LLM_ENABLE_THINKING,
      ),
    ),
  };
}

export function thinkingForWorkflow(
  config: LlmRuntimeConfig,
  workflow: string,
) {
  if (workflow === "email_draft") return false;
  return config.enableThinking ?? THINKING_WORKFLOWS.has(workflow);
}

export function isLlmConfigured(
  config: LlmRuntimeConfig,
): config is LlmRuntimeConfig & { apiKey: string } {
  return Boolean(config.apiKey);
}
