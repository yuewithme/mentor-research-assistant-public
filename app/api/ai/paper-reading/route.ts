import { z } from "zod";
import { analyzePaperFromUrl } from "../../../../lib/ai/paper-reading";
import {
  isLlmConfigured,
  resolveLlmRuntimeConfig,
} from "../../../../lib/ai/llm-runtime";
import { getRuntimeEnv } from "../../../../lib/runtime-env";

const RequestSchema = z.object({
  title: z.string().min(1),
  fileUrl: z.string().url(),
});

export async function POST(request: Request) {
  const parsed = RequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const llm = resolveLlmRuntimeConfig(getRuntimeEnv());
  if (!isLlmConfigured(llm)) {
    return Response.json(
      {
        error: "llm_not_configured",
        message: "请先配置 LLM_API_KEY。系统不会在缺少密钥时伪造精读结果。",
      },
      { status: 503 },
    );
  }
  if (llm.provider !== "openai") {
    return Response.json(
      {
        error: "local_pdf_parser_required",
        message:
          "当前模型配置不支持直接读取 PDF；请先通过本地解析器提取带页码内容，再进行模型分析。",
      },
      { status: 409 },
    );
  }

  try {
    const result = await analyzePaperFromUrl({
      ...parsed.data,
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      provider: llm.provider,
      model: llm.model,
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown analysis error";
    return Response.json({ error: "analysis_failed", message }, { status: 502 });
  }
}
