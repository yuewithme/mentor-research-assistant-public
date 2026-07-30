import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  discoverySearches,
  mentorCandidates,
  mentors,
  sourceRecords,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const ReviewSchema = z.object({
  candidateIds: z.array(z.string().uuid()).min(1).max(100),
  action: z.enum(["confirm", "reject"]),
});

export async function PATCH(request: Request) {
  const parsed = ReviewSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const db = getDb();
    const candidates = await db
      .select()
      .from(mentorCandidates)
      .where(inArray(mentorCandidates.id, parsed.data.candidateIds));
    if (candidates.length !== parsed.data.candidateIds.length) {
      return Response.json(
        { error: "candidate_not_found", message: "部分候选不存在。" },
        { status: 404 },
      );
    }
    if (parsed.data.action === "reject") {
      await db
        .update(mentorCandidates)
        .set({ reviewStatus: "rejected", updatedAt: new Date().toISOString() })
        .where(inArray(mentorCandidates.id, parsed.data.candidateIds));
      return Response.json({ rejected: candidates.length, confirmed: 0 });
    }

    const confirmed = [];
    for (const candidate of candidates) {
      let [mentor] = await db
        .select()
        .from(mentors)
        .where(
          and(
            eq(mentors.name, candidate.name),
            eq(mentors.institution, candidate.institution),
          ),
        )
        .limit(1);
      if (!mentor) {
        [mentor] = await db
          .insert(mentors)
          .values({
            id: crypto.randomUUID(),
            name: candidate.name,
            aliases: [],
            institution: candidate.institution,
            department: candidate.department,
            researchKeywords: candidate.researchTopics,
            identityStatus: "confirmed",
            identityConfidence: candidate.identityConfidence,
            profileStatus: "pending",
            contactStatus: "not_contacted",
          })
          .returning();
      }
      for (const source of candidate.sources) {
        await db
          .insert(sourceRecords)
          .values({
            id: crypto.randomUUID(),
            entityType: "mentor",
            entityId: mentor.id,
            sourceType: source.sourceName,
            sourceUrl: source.sourceUrl,
            sourceExternalId: source.sourceId,
            retrievedAt: new Date().toISOString(),
            reliability:
              source.quality?.score ??
              (source.sourceName === "openalex" ? 85 : 70),
            qualityFactors: source.quality?.reasons ?? [
              "legacy source without quality assessment",
            ],
          })
          .onConflictDoNothing();
      }
      await db
        .update(mentorCandidates)
        .set({
          reviewStatus: "confirmed",
          mentorId: mentor.id,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(mentorCandidates.id, candidate.id));
      confirmed.push(mentor);
    }

    for (const searchId of new Set(candidates.map((candidate) => candidate.searchId))) {
      const confirmedRows = await db
        .select({ id: mentorCandidates.id })
        .from(mentorCandidates)
        .where(
          and(
            eq(mentorCandidates.searchId, searchId),
            eq(mentorCandidates.reviewStatus, "confirmed"),
          ),
        );
      await db
        .update(discoverySearches)
        .set({
          confirmedCount: confirmedRows.length,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(discoverySearches.id, searchId));
    }
    return Response.json({
      confirmed: confirmed.length,
      rejected: 0,
      mentors: confirmed,
      analysisStarted: false,
      message: "候选已加入导师库；论文导入和全量分析尚未自动启动。",
    });
  } catch (error) {
    return databaseError(error);
  }
}
