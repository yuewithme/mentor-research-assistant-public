import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { discoverySearches, mentorCandidates } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

type RouteContext = {
  params: Promise<{ searchId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { searchId } = await context.params;
    const db = getDb();
    const [search] = await db
      .select()
      .from(discoverySearches)
      .where(eq(discoverySearches.id, searchId))
      .limit(1);
    if (!search) {
      return Response.json({ error: "search_not_found" }, { status: 404 });
    }
    const candidates = await db
      .select()
      .from(mentorCandidates)
      .where(eq(mentorCandidates.searchId, searchId))
      .orderBy(
        desc(mentorCandidates.matchScore),
        desc(mentorCandidates.identityConfidence),
      );
    return Response.json({ search, candidates });
  } catch (error) {
    return databaseError(error);
  }
}
