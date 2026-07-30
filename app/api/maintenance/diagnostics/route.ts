import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { appLogs, modelCalls, resultCaches } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

export async function GET() {
  try {
    const db = getDb();
    const [calls, caches, logs] = await Promise.all([
      db.select().from(modelCalls).orderBy(desc(modelCalls.createdAt)).limit(100),
      db
        .select({
          cacheKey: resultCaches.cacheKey,
          purpose: resultCaches.purpose,
          modelName: resultCaches.modelName,
          promptVersion: resultCaches.promptVersion,
          hitCount: resultCaches.hitCount,
          lastHitAt: resultCaches.lastHitAt,
          updatedAt: resultCaches.updatedAt,
        })
        .from(resultCaches)
        .orderBy(desc(resultCaches.updatedAt))
        .limit(100),
      db.select().from(appLogs).orderBy(desc(appLogs.createdAt)).limit(100),
    ]);
    return Response.json({
      calls,
      caches,
      logs,
      totals: {
        calls: calls.length,
        failedCalls: calls.filter((call) => call.status === "failed").length,
        inputTokens: calls.reduce((sum, call) => sum + call.inputTokens, 0),
        outputTokens: calls.reduce((sum, call) => sum + call.outputTokens, 0),
        estimatedCostUsdMicros: calls.reduce(
          (sum, call) => sum + call.estimatedCostUsdMicros,
          0,
        ),
        cacheHits: calls.filter((call) => call.cacheHit).length,
        cacheEntries: caches.length,
        errors: logs.filter((log) => log.level === "error").length,
      },
      retentionNotice: "当前仅展示最近100条；备份接口可导出完整账本。",
    });
  } catch (error) {
    return databaseError(error);
  }
}
