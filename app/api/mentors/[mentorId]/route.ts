import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mentors, papers, sourceRecords } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { UpdateMentorSchema } from "@/lib/validation/mentor";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const [mentor] = await db
      .select()
      .from(mentors)
      .where(eq(mentors.id, mentorId))
      .limit(1);

    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }

    const [publicationRows, sources] = await Promise.all([
      db.select().from(papers).where(eq(papers.mentorId, mentorId)),
      db
        .select()
        .from(sourceRecords)
        .where(eq(sourceRecords.entityId, mentorId)),
    ]);

    const summary = publicationRows.reduce(
      (result, paper) => {
        result.total += 1;
        result[paper.fullTextStatus as keyof typeof result] =
          (result[paper.fullTextStatus as keyof typeof result] ?? 0) + 1;
        if (paper.attributionStatus === "pending") result.pendingAttribution += 1;
        return result;
      },
      {
        total: 0,
        available: 0,
        abstract_only: 0,
        unavailable: 0,
        unknown: 0,
        pendingAttribution: 0,
      },
    );

    return Response.json({ mentor, publicationSummary: summary, sources });
  } catch (error) {
    return databaseError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const parsed = UpdateMentorSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { mentorId } = await context.params;
    const [mentor] = await getDb()
      .update(mentors)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(mentors.id, mentorId))
      .returning();

    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }

    return Response.json({ mentor });
  } catch (error) {
    return databaseError(error);
  }
}
