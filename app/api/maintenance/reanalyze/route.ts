import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { analysisJobs, paperDocuments, papers } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const RequestSchema = z.object({
  paperId: z.string().uuid(),
});

export async function POST(request: Request) {
  const parsed = RequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const db = getDb();
    const [paper] = await db
      .select()
      .from(papers)
      .where(eq(papers.id, parsed.data.paperId))
      .limit(1);
    if (!paper || paper.attributionStatus !== "confirmed") {
      return Response.json(
        { error: "confirmed_paper_required" },
        { status: 409 },
      );
    }
    const [document] = await db
      .select()
      .from(paperDocuments)
      .where(
        and(
          eq(paperDocuments.paperId, paper.id),
          eq(paperDocuments.isCurrent, true),
        ),
      )
      .orderBy(desc(paperDocuments.versionNumber))
      .limit(1);
    if (!document) {
      return Response.json({ error: "pdf_required" }, { status: 409 });
    }
    const [job] = await db
      .insert(analysisJobs)
      .values({
        id: crypto.randomUUID(),
        jobType: "paper_reading_regeneration",
        entityType: "paper",
        entityId: paper.id,
        status: "queued",
      })
      .returning();
    await db
      .update(papers)
      .set({ readingStatus: "queued", updatedAt: new Date().toISOString() })
      .where(eq(papers.id, paper.id));
    return Response.json(
      {
        job,
        cachePolicy:
          "模型、提示词版本与PDF哈希均相同时复用缓存；任一变化才重新调用模型。",
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
