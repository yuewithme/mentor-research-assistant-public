import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { resultCaches } from "@/db/schema";

export async function readResultCache<T>(cacheKey: string) {
  const db = getDb();
  const [cached] = await db
    .select()
    .from(resultCaches)
    .where(eq(resultCaches.cacheKey, cacheKey))
    .limit(1);
  if (!cached) return null;
  await db
    .update(resultCaches)
    .set({
      hitCount: cached.hitCount + 1,
      lastHitAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(resultCaches.cacheKey, cacheKey));
  return cached.payload as T;
}

export async function writeResultCache(options: {
  cacheKey: string;
  purpose: string;
  inputHash: string;
  modelName: string;
  promptVersion: string;
  payload: unknown;
}) {
  await getDb()
    .insert(resultCaches)
    .values({
      ...options,
      hitCount: 0,
    })
    .onConflictDoUpdate({
      target: resultCaches.cacheKey,
      set: {
        payload: options.payload,
        updatedAt: new Date().toISOString(),
      },
    });
}
