import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { z } from "zod";
import type { LlmProvider } from "./llm-runtime.ts";

type NormalizedUsage = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

export type StructuredJsonRequest = ChatCompletionCreateParamsNonStreaming & {
  enable_thinking?: boolean;
};

type TransportResult = {
  content: string | null;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
};

export type StructuredJsonTransport = (
  request: StructuredJsonRequest,
  connection: { apiKey: string; baseURL?: string },
) => Promise<TransportResult>;

function cleanJsonContent(value: string) {
  return value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
}

function unwrapNamedObject(value: unknown, schemaName: string) {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    schemaName in value
  ) {
    return (value as Record<string, unknown>)[schemaName];
  }
  return value;
}

function normalizedUsage(usage: TransportResult["usage"]): NormalizedUsage {
  return {
    input_tokens: usage?.prompt_tokens ?? 0,
    output_tokens: usage?.completion_tokens ?? 0,
    total_tokens: usage?.total_tokens ?? 0,
  };
}

async function defaultTransport(
  request: StructuredJsonRequest,
  connection: { apiKey: string; baseURL?: string },
) {
  const client = new OpenAI(connection);
  const response = await client.chat.completions.create(request);
  return {
    content: response.choices[0]?.message.content ?? null,
    usage: response.usage,
  };
}

export async function generateStructuredJson<T>(options: {
  apiKey: string;
  baseURL?: string;
  provider?: LlmProvider;
  model: string;
  enableThinking?: boolean;
  schema: z.ZodType<T>;
  schemaName: string;
  system?: string;
  user?: string;
  messages?: Array<{
    role: "system" | "user";
    content: string;
  }>;
  transport?: StructuredJsonTransport;
}) {
  const suppliedSystem =
    options.system ??
    options.messages?.find((message) => message.role === "system")?.content;
  const suppliedUser =
    options.user ??
    options.messages?.find((message) => message.role === "user")?.content;
  if (!suppliedSystem || !suppliedUser) {
    throw new Error("Structured JSON generation requires system and user prompts.");
  }
  const schemaJson = JSON.stringify(z.toJSONSchema(options.schema));
  const baseSystem = [
    suppliedSystem,
    `Return exactly one JSON object for the ${options.schemaName} schema.`,
    `Do not wrap it in a property named ${options.schemaName}.`,
    `The JSON must satisfy this JSON Schema: ${schemaJson}`,
    "Do not wrap the JSON in Markdown.",
  ].join("\n");
  const transport = options.transport ?? defaultTransport;
  let repairInstruction = "";
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const request: StructuredJsonRequest = {
      model: options.model,
      messages: [
        { role: "system", content: baseSystem },
        {
          role: "user",
          content: `${suppliedUser}${repairInstruction}`,
        },
      ],
      response_format: { type: "json_object" },
    };
    if (options.provider === "qwen" && options.enableThinking !== undefined) {
      request.enable_thinking = options.enableThinking;
    }

    const response = await transport(request, {
      apiKey: options.apiKey,
      baseURL: options.baseURL,
    });
    try {
      if (!response.content) {
        throw new Error("Model returned no JSON content.");
      }
      const parsed = options.schema.parse(
        unwrapNamedObject(
          JSON.parse(cleanJsonContent(response.content)),
          options.schemaName,
        ),
      );
      return {
        value: parsed,
        usage: normalizedUsage(response.usage),
      };
    } catch (error) {
      lastError = error;
      repairInstruction =
        "\nThe previous response was invalid. Return a corrected JSON object that exactly matches the schema.";
    }
  }

  throw new Error("Model failed structured-output validation after one retry.", {
    cause: lastError,
  });
}
