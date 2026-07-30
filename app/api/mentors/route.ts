import { and, desc, eq, like } from "drizzle-orm";
import { getDb } from "@/db";
import { mentors, sourceRecords } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { CreateMentorSchema } from "@/lib/validation/mentor";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const institution = url.searchParams.get("institution")?.trim();
    const identityStatus = url.searchParams.get("identityStatus")?.trim();
    const conditions = [];

    if (institution) {
      conditions.push(like(mentors.institution, `%${institution}%`));
    }
    if (identityStatus) {
      conditions.push(eq(mentors.identityStatus, identityStatus));
    }

    const rows = await getDb()
      .select()
      .from(mentors)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(mentors.updatedAt))
      .limit(200);

    return Response.json({ mentors: rows });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request) {
  const parsed = CreateMentorSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const db = getDb();
    const id = crypto.randomUUID();
    const [mentor] = await db
      .insert(mentors)
      .values({
        id,
        ...parsed.data,
        homepageUrl: parsed.data.homepageUrl || null,
        labUrl: parsed.data.labUrl || null,
        publicEmail: parsed.data.publicEmail || null,
      })
      .returning();

    if (parsed.data.homepageUrl) {
      await db
        .insert(sourceRecords)
        .values({
          id: crypto.randomUUID(),
          entityType: "mentor",
          entityId: id,
          sourceType: "homepage",
          sourceUrl: parsed.data.homepageUrl,
          retrievedAt: new Date().toISOString(),
          reliability: 90,
        })
        .onConflictDoNothing();
    }

    return Response.json({ mentor }, { status: 201 });
  } catch (error) {
    return databaseError(error);
  }
}
