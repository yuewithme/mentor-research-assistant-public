import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { analysisJobs, papers } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const ControlSchema = z.object({
  action: z.enum(["pause", "resume"]),
});

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = ControlSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const mentorPapers = await db
      .select({ id: papers.id })
      .from(papers)
      .where(eq(papers.mentorId, mentorId));
    if (!mentorPapers.length) {
      return Response.json({ updated: 0, mentorId });
    }
    const sourceStatuses =
      parsed.data.action === "pause" ? ["queued", "running"] : ["paused"];
    const targetStatus = parsed.data.action === "pause" ? "paused" : "queued";
    const updated = await db
      .update(analysisJobs)
      .set({ status: targetStatus, updatedAt: new Date().toISOString() })
      .where(
        and(
          inArray(
            analysisJobs.entityId,
            mentorPapers.map((paper) => paper.id),
          ),
          inArray(analysisJobs.status, sourceStatuses),
        ),
      )
      .returning({ id: analysisJobs.id });
    return Response.json({
      mentorId,
      action: parsed.data.action,
      updated: updated.length,
    });
  } catch (error) {
    return databaseError(error);
  }
}
