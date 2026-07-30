import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { analysisJobs, papers } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const mentorPapers = await db
      .select({ id: papers.id, title: papers.title })
      .from(papers)
      .where(eq(papers.mentorId, mentorId));
    if (!mentorPapers.length) return Response.json({ jobs: [] });

    const titleById = new Map(mentorPapers.map((paper) => [paper.id, paper.title]));
    const rows = await db
      .select()
      .from(analysisJobs)
      .where(inArray(analysisJobs.entityId, mentorPapers.map((paper) => paper.id)))
      .orderBy(desc(analysisJobs.createdAt));

    return Response.json({
      jobs: rows.map((job) => ({
        ...job,
        paperTitle: titleById.get(job.entityId) ?? "未知论文",
      })),
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const eligible = await db
      .select()
      .from(papers)
      .where(
        and(
          eq(papers.mentorId, mentorId),
          eq(papers.attributionStatus, "confirmed"),
          eq(papers.fullTextStatus, "available"),
        ),
      );
    const created = [];
    const skipped = [];

    for (const paper of eligible) {
      const [existing] = await db
        .select()
        .from(analysisJobs)
        .where(
          and(
            eq(analysisJobs.jobType, "paper_reading"),
            eq(analysisJobs.entityId, paper.id),
          ),
        )
        .orderBy(desc(analysisJobs.createdAt))
        .limit(1);
      if (existing && ["queued", "running", "completed", "paused"].includes(existing.status)) {
        skipped.push({ paperId: paper.id, reason: existing.status });
        continue;
      }

      const [job] = await db
        .insert(analysisJobs)
        .values({
          id: crypto.randomUUID(),
          jobType: "paper_reading",
          entityType: "paper",
          entityId: paper.id,
          status: "queued",
        })
        .returning();
      created.push(job);
      await db
        .update(papers)
        .set({ readingStatus: "queued", updatedAt: new Date().toISOString() })
        .where(eq(papers.id, paper.id));
    }

    return Response.json(
      {
        created,
        skipped,
        eligibility: {
          confirmedWithFullText: eligible.length,
          queued: created.length,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
