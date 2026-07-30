import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mentors, papers, sourceRecords } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  determineAttributionStatus,
  mergeStringLists,
  normalizeDoi,
  titleFingerprint,
} from "@/lib/publications/dedupe";
import { PaperImportSchema } from "@/lib/validation/mentor";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const includeRejected =
      new URL(request.url).searchParams.get("includeRejected") === "true";
    const rows = await getDb()
      .select()
      .from(papers)
      .where(eq(papers.mentorId, mentorId))
      .orderBy(desc(papers.publicationYear), desc(papers.updatedAt));

    return Response.json({
      papers: includeRejected
        ? rows
        : rows.filter((paper) => paper.attributionStatus !== "rejected"),
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const parsed = PaperImportSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { mentorId } = await context.params;
    const db = getDb();
    const [mentor] = await db
      .select({ id: mentors.id })
      .from(mentors)
      .where(eq(mentors.id, mentorId))
      .limit(1);

    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }

    const existingRows = await db
      .select()
      .from(papers)
      .where(eq(papers.mentorId, mentorId));
    const byDoi = new Map(
      existingRows
        .filter((paper) => paper.doiNormalized)
        .map((paper) => [paper.doiNormalized, paper]),
    );
    const byTitle = new Map(
      existingRows.map((paper) => [paper.titleFingerprint, paper]),
    );
    const imported = [];
    const merged = [];

    for (const candidate of parsed.data.papers) {
      const doiNormalized = normalizeDoi(candidate.doi);
      const fingerprint = titleFingerprint(candidate.title);
      const existing =
        (doiNormalized ? byDoi.get(doiNormalized) : undefined) ??
        byTitle.get(fingerprint);
      const attributionStatus = determineAttributionStatus(
        candidate.mentorIdentityConfidence,
      );

      if (existing) {
        const [updated] = await db
          .update(papers)
          .set({
            abstract:
              candidate.abstract.length > existing.abstract.length
                ? candidate.abstract
                : existing.abstract,
            venue: candidate.venue || existing.venue,
            publicationYear: candidate.publicationYear ?? existing.publicationYear,
            authors: mergeStringLists(existing.authors, candidate.authors),
            mentorAuthorPosition:
              candidate.mentorAuthorPosition ?? existing.mentorAuthorPosition,
            mentorIdentityConfidence: Math.max(
              existing.mentorIdentityConfidence,
              candidate.mentorIdentityConfidence,
            ),
            attributionStatus:
              existing.attributionStatus === "confirmed"
                ? "confirmed"
                : attributionStatus,
            sourceUrl: candidate.sourceUrl ?? existing.sourceUrl,
            fullTextStatus:
              candidate.fullTextStatus === "available"
                ? "available"
                : existing.fullTextStatus,
            versionType:
              candidate.versionType === "unknown"
                ? existing.versionType
                : candidate.versionType,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(papers.id, existing.id))
          .returning();
        merged.push(updated);
      } else {
        const [created] = await db
          .insert(papers)
          .values({
            id: crypto.randomUUID(),
            mentorId,
            title: candidate.title,
            titleFingerprint: fingerprint,
            abstract: candidate.abstract,
            doi: candidate.doi,
            doiNormalized,
            publicationYear: candidate.publicationYear,
            venue: candidate.venue,
            authors: candidate.authors,
            mentorAuthorPosition: candidate.mentorAuthorPosition,
            mentorIdentityConfidence: candidate.mentorIdentityConfidence,
            attributionStatus,
            versionType: candidate.versionType,
            sourceUrl: candidate.sourceUrl,
            fullTextStatus: candidate.fullTextStatus,
          })
          .returning();
        imported.push(created);
        byTitle.set(fingerprint, created);
        if (doiNormalized) byDoi.set(doiNormalized, created);
      }
    }

    const source = parsed.data.source;
    if (source) {
      await db
        .insert(sourceRecords)
        .values({
          id: crypto.randomUUID(),
          entityType: "mentor_publication_list",
          entityId: mentorId,
          sourceType: source.sourceType,
          sourceUrl: source.sourceUrl,
          retrievedAt: source.retrievedAt ?? new Date().toISOString(),
          reliability: source.reliability,
        })
        .onConflictDoNothing();
    }

    return Response.json(
      {
        imported,
        merged,
        summary: {
          received: parsed.data.papers.length,
          imported: imported.length,
          merged: merged.length,
          pendingAttribution: [...imported, ...merged].filter(
            (paper) => paper.attributionStatus === "pending",
          ).length,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
