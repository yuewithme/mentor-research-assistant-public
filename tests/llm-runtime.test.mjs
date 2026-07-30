import assert from "node:assert/strict";
import test from "node:test";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
  thinkingForWorkflow,
} from "../lib/ai/llm-runtime.ts";

test("resolves the migrated Advisor API Qwen environment", () => {
  const config = resolveLlmRuntimeConfig({
    ADVISOR_API_LLM_API_KEY: "test-secret",
    ADVISOR_API_LLM_BASE_URL:
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    ADVISOR_API_LLM_MODEL: "qwen3.7-plus",
    ADVISOR_API_LLM_ENABLE_THINKING: "false",
  });

  assert.equal(config.provider, "qwen");
  assert.equal(config.apiKey, "test-secret");
  assert.equal(config.model, "qwen3.7-plus");
  assert.equal(config.enableThinking, false);
  assert.equal(isLlmConfigured(config), true);
});

test("prefers canonical LLM names and retains OpenAI compatibility", () => {
  const canonical = resolveLlmRuntimeConfig({
    LLM_PROVIDER: "compatible",
    LLM_API_KEY: "canonical",
    LLM_BASE_URL: "https://example.test/v1",
    LLM_MODEL: "example-model",
    ADVISOR_API_LLM_API_KEY: "legacy",
    OPENAI_API_KEY: "openai",
  });
  assert.deepEqual(canonical, {
    provider: "compatible",
    apiKey: "canonical",
    baseURL: "https://example.test/v1",
    model: "example-model",
    enableThinking: undefined,
  });

  const openai = resolveLlmRuntimeConfig({
    OPENAI_API_KEY: "openai",
    OPENAI_MODEL: "gpt-example",
  });
  assert.equal(openai.provider, "openai");
  assert.equal(openai.apiKey, "openai");
  assert.equal(openai.model, "gpt-example");
});

test("uses workflow thinking defaults without enabling it for email", () => {
  const config = resolveLlmRuntimeConfig({
    LLM_API_KEY: "test",
    LLM_PROVIDER: "qwen",
  });
  assert.equal(thinkingForWorkflow(config, "research_profile"), true);
  assert.equal(thinkingForWorkflow(config, "question_generation"), true);
  assert.equal(thinkingForWorkflow(config, "email_draft"), false);
});

test("rejects ambiguous provider and thinking values without exposing keys", () => {
  assert.throws(
    () =>
      resolveLlmRuntimeConfig({
        LLM_PROVIDER: "unknown",
        LLM_API_KEY: "must-not-appear",
      }),
    (error) =>
      error instanceof Error &&
      !error.message.includes("must-not-appear") &&
      /LLM_PROVIDER/.test(error.message),
  );
  assert.throws(
    () => resolveLlmRuntimeConfig({ LLM_ENABLE_THINKING: "sometimes" }),
    /LLM_ENABLE_THINKING/,
  );
});
