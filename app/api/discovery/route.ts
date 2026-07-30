import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { discoverySearches, mentorCandidates } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  discoverFromCrossref,
  discoverFromOpenAlex,
  mergeDiscoveryCandidates,
} from "@/lib/discovery/academic-sources";
import { getRuntimeEnv } from "@/lib/runtime-env";

const DiscoverySchema = z.object({
  requestId: z.string().uuid().optional(),
  region: z.string().trim().max(200).default(""),
  institutionQuery: z.string().trim().min(2).max(300),
  departmentQuery: z.string().trim().max(300).default(""),
  researchKeywords: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
  maxCandidates: z.number().int().min(1).max(100).default(50),
});

export async function GET() {
  try {
    const searches = await getDb()
      .select()
      .from(discoverySearches)
      .orderBy(desc(discoverySearches.createdAt))
      .limit(50);
    return Response.json({ searches });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request) {
  const parsed = DiscoverySchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { requestId, ...scope } = parsed.data;
  const id = requestId ?? crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    const db = getDb();
    if (requestId) {
      const [existing] = await db
        .select()
        .from(discoverySearches)
        .where(eq(discoverySearches.id, requestId))
        .limit(1);
      if (existing) {
        const existingCandidates = await db
          .select()
          .from(mentorCandidates)
          .where(eq(mentorCandidates.searchId, requestId))
          .orderBy(desc(mentorCandidates.matchScore));
        return Response.json({
          search: {
            id: existing.id,
            status: existing.status,
            resultCount: existing.resultCount,
            sourcesQueried: existing.sourcesQueried,
            sourceErrors: existing.sourceErrors,
            estimatedCostUsdMicros: existing.estimatedCostUsd,
          },
          candidates: existingCandidates,
          resumed: true,
          scopeNotice:
            "结果仅代表当前公开数据源范围内发现的候选，不等于学校全部导师。",
        });
      }
    }
    await db.insert(discoverySearches).values({
      id,
      ...scope,
      status: "running",
      createdAt: now,
      updatedAt: now,
    });

    const runtime = getRuntimeEnv();
    const sourceErrors: string[] = [];
    const sourcesQueried: string[] = [];
    const results = [];
    let estimatedCostUsdMicros = 0;

    const crossref = await discoverFromCrossref({
      ...scope,
      mailto: runtime.CROSSREF_MAILTO,
    })
      .then((value) => {
        sourcesQueried.push("crossref");
        estimatedCostUsdMicros += value.estimatedCostUsdMicros;
        return value.candidates;
      })
      .catch((error: Error) => {
        sourceErrors.push(`Crossref: ${error.message}`);
        return [];
      });
    results.push(crossref);

    if (runtime.OPENALEX_API_KEY) {
      const openalex = await discoverFromOpenAlex({
        ...scope,
        apiKey: runtime.OPENALEX_API_KEY,
      })
        .then((value) => {
          sourcesQueried.push("openalex");
          estimatedCostUsdMicros += value.estimatedCostUsdMicros;
          return value.candidates;
        })
        .catch((error: Error) => {
          sourceErrors.push(`OpenAlex: ${error.message}`);
          return [];
        });
      results.push(openalex);
    } else {
      sourceErrors.push(
        "OpenAlex: 未配置 OPENALEX_API_KEY，仅使用 Crossref 候选。",
      );
    }

    const candidates = mergeDiscoveryCandidates(
      results,
      parsed.data.maxCandidates,
    );
    for (const candidate of candidates) {
      await db.insert(mentorCandidates).values({
        id: crypto.randomUUID(),
        searchId: id,
        ...candidate,
        sourceCount: candidate.sources.length,
        reviewStatus: "pending",
        createdAt: now,
        updatedAt: now,
      });
    }
    const status =
      candidates.length || sourcesQueried.length ? "completed" : "failed";
    await db
      .update(discoverySearches)
      .set({
        status,
        sourcesQueried,
        sourceErrors,
        resultCount: candidates.length,
        estimatedCostUsd: estimatedCostUsdMicros,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(discoverySearches.id, id));
    return Response.json(
      {
        search: {
          id,
          status,
          resultCount: candidates.length,
          sourcesQueried,
          sourceErrors,
          estimatedCostUsdMicros,
        },
        candidates,
        scopeNotice: "结果仅代表当前公开数据源范围内发现的候选，不等于学校全部导师。",
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
