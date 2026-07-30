export type RuntimeEnv = {
  LLM_PROVIDER?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_ENABLE_THINKING?: string;
  ADVISOR_API_LLM_API_KEY?: string;
  ADVISOR_API_LLM_BASE_URL?: string;
  ADVISOR_API_LLM_MODEL?: string;
  ADVISOR_API_LLM_ENABLE_THINKING?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENALEX_API_KEY?: string;
  CROSSREF_MAILTO?: string;
  PADDLEOCR_VL_BASE_URL?: string;
  PADDLEOCR_VL_API_KEY?: string;
  PADDLEOCR_VL_MODEL_VERSION?: string;
  PADDLEOCR_VL_TIMEOUT_SECONDS?: string;
  PADDLEOCR_BASE_URL?: string;
  PADDLEOCR_API_KEY?: string;
  PADDLEOCR_PARSER_VERSION?: string;
  PADDLEOCR_TIMEOUT_SECONDS?: string;
  DB?: D1Database;
  FILES?: R2Bucket;
};

const runtimeKey = Symbol.for("mentor-research-assistant.runtime-env");

type RuntimeGlobal = typeof globalThis & {
  [runtimeKey]?: RuntimeEnv;
};

export function setRuntimeEnv(value: RuntimeEnv) {
  (globalThis as RuntimeGlobal)[runtimeKey] = value;
}

export function getRuntimeEnv() {
  return (globalThis as RuntimeGlobal)[runtimeKey] ?? {};
}
