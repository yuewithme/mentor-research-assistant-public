import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { generateStructuredJson } from "../lib/ai/structured-json.ts";

test("sends Qwen-compatible JSON mode and normalized usage", async () => {
  const requests = [];
  const connections = [];
  const result = await generateStructuredJson({
    apiKey: "test-key",
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    provider: "qwen",
    model: "qwen3.7-plus",
    enableThinking: true,
    schema: z.object({ answer: z.string() }),
    schemaName: "test_answer",
    system: "Return a grounded answer.",
    user: "Use the supplied evidence.",
    transport: async (request, connection) => {
      requests.push(request);
      connections.push(connection);
      return {
        content: '{"answer":"grounded"}',
        usage: {
          prompt_tokens: 12,
          completion_tokens: 5,
          total_tokens: 17,
        },
      };
    },
  });

  assert.deepEqual(result, {
    value: { answer: "grounded" },
    usage: {
      input_tokens: 12,
      output_tokens: 5,
      total_tokens: 17,
    },
  });
  assert.equal(requests[0].response_format.type, "json_object");
  assert.equal(requests[0].enable_thinking, true);
  assert.match(requests[0].messages[0].content, /JSON Schema/);
  assert.deepEqual(connections[0], {
    apiKey: "test-key",
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  });
});

test("retries once after invalid JSON without leaking invalid output", async () => {
  let attempts = 0;
  const result = await generateStructuredJson({
    apiKey: "test-key",
    provider: "qwen",
    model: "qwen3.7-plus",
    schema: z.object({ count: z.number().int() }),
    schemaName: "count_result",
    system: "Count.",
    user: "Count the items.",
    transport: async (request) => {
      attempts += 1;
      if (attempts === 1) return { content: "not-json-secret" };
      assert.match(
        request.messages[1].content,
        /previous response was invalid/i,
      );
      return { content: "```json\n{\"count\":2}\n```" };
    },
  });

  assert.equal(attempts, 2);
  assert.deepEqual(result.value, { count: 2 });
});

test("does not send Qwen-only thinking fields to OpenAI", async () => {
  await generateStructuredJson({
    apiKey: "test-key",
    provider: "openai",
    model: "gpt-example",
    enableThinking: true,
    schema: z.object({ ok: z.boolean() }),
    schemaName: "ok_result",
    system: "Answer.",
    user: "Return JSON.",
    transport: async (request) => {
      assert.equal("enable_thinking" in request, false);
      return { content: '{"ok":true}' };
    },
  });
});

test("does not retry authentication or transport failures", async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      generateStructuredJson({
        apiKey: "test-key",
        provider: "qwen",
        model: "qwen3.7-plus",
        schema: z.object({ ok: z.boolean() }),
        schemaName: "ok_result",
        system: "Answer.",
        user: "Return JSON.",
        transport: async () => {
          attempts += 1;
          throw new Error("authentication failed");
        },
      }),
    /authentication failed/,
  );
  assert.equal(attempts, 1);
});

test("accepts a provider response wrapped in the schema name", async () => {
  const result = await generateStructuredJson({
    apiKey: "test-key",
    provider: "qwen",
    model: "qwen3.7-plus",
    schema: z.object({ answer: z.string() }),
    schemaName: "test_answer",
    system: "Answer.",
    user: "Return JSON.",
    transport: async () => ({
      content: '{"test_answer":{"answer":"unwrapped"}}',
    }),
  });
  assert.deepEqual(result.value, { answer: "unwrapped" });
});
