import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { mentors, sourceRecords } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  collectCrossrefPublications,
  collectDblpPublications,
  collectOpenAlexPublications,
  mergePublicationCandidates,
  publicationCoverage,
  type PublicationSourceResult,
} from "@/lib/publications/academic-sources";
import { getRuntimeEnv } from "@/lib/runtime-env";

const CollectSchema = z.object({
  maxWorksPerSource: z.number().int().min(1).max(1000).default(500),
});

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = CollectSchema.safeParse(await request.json().catch(() => ({})));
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
      .select()
      .from(mentors)
      .where(eq(mentors.id, mentorId))
      .limit(1);
    if (!mentor) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }
    const identitySources = await db
      .select()
      .from(sourceRecords)
      .where(
        and(
          eq(sourceRecords.entityType, "mentor"),
          eq(sourceRecords.entityId, mentorId),
        ),
      );
    const openalexId = identitySources.find(
      (source) => source.sourceType === "openalex",
    )?.sourceExternalId;
    const orcid = identitySources
      .map((source) => source.sourceExternalId)
      .find((value) => /^(https?:\/\/orcid\.org\/)?\d{4}-/i.test(value ?? ""));
    const runtime = getRuntimeEnv();
    const jobs: Array<{
      sourceName: string;
      run: () => Promise<PublicationSourceResult>;
    }> = [
      {
        sourceName: "crossref",
        run: () =>
          collectCrossrefPublications({
            mentorName: mentor.name,
            institution: mentor.institution,
            orcid,
            mailto: runtime.CROSSREF_MAILTO,
            maxWorks: parsed.data.maxWorksPerSource,
          }),
      },
      {
        sourceName: "dblp",
        run: () =>
          collectDblpPublications({
            mentorName: mentor.name,
            maxWorks: parsed.data.maxWorksPerSource,
          }),
      },
    ];
    const sourceErrors: string[] = [];
    if (runtime.OPENALEX_API_KEY && openalexId) {
      jobs.unshift({
        sourceName: "openalex",
        run: () =>
          collectOpenAlexPublications({
            apiKey: runtime.OPENALEX_API_KEY!,
            authorId: openalexId,
            mentorName: mentor.name,
            institution: mentor.institution,
            maxWorks: parsed.data.maxWorksPerSource,
          }),
      });
    } else {
      sourceErrors.push(
        "OpenAlex skipped: API key or confirmed mentor OpenAlex identifier is missing.",
      );
    }

    const settled = await Promise.allSettled(jobs.map((job) => job.run()));
    const sourceResults: PublicationSourceResult[] = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        sourceResults.push(result.value);
      } else {
        sourceErrors.push(
          `${jobs[index].sourceName}: ${
            result.reason instanceof Error
              ? result.reason.message
              : "unknown source failure"
          }`,
        );
      }
    });
    const candidates = mergePublicationCandidates(
      sourceResults.map((result) => result.candidates),
    );
    return Response.json({
      mentor: {
        id: mentor.id,
        name: mentor.name,
        institution: mentor.institution,
      },
      candidates,
      coverage: publicationCoverage(sourceResults, candidates, sourceErrors),
      requiresReview: true,
      imported: 0,
      analysisStarted: false,
      message:
        "多源论文候选已聚合；请审核作者归属和冲突后再导入，系统没有自动启动精读。",
    });
  } catch (error) {
    return databaseError(error);
  }
}
