import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import {
  analysisJobs,
  discoverySearches,
  mentors,
  papers,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

export async function GET() {
  try {
    const db = getDb();
    const [mentorRows, paperRows, jobRows, searchRows] = await Promise.all([
      db.select({ id: mentors.id }).from(mentors),
      db.select({ id: papers.id, readingStatus: papers.readingStatus }).from(papers),
      db
        .select({
          status: analysisJobs.status,
          totalTokens: analysisJobs.totalTokens,
        })
        .from(analysisJobs),
      db
        .select({
          status: discoverySearches.status,
          resultCount: discoverySearches.resultCount,
          confirmedCount: discoverySearches.confirmedCount,
          estimatedCostUsd: discoverySearches.estimatedCostUsd,
          sourceErrors: discoverySearches.sourceErrors,
        })
        .from(discoverySearches)
        .orderBy(desc(discoverySearches.createdAt))
        .limit(100),
    ]);
    return Response.json({
      mentors: mentorRows.length,
      papers: {
        total: paperRows.length,
        completed: paperRows.filter((paper) => paper.readingStatus === "completed")
          .length,
      },
      jobs: {
        total: jobRows.length,
        queued: jobRows.filter((job) => job.status === "queued").length,
        running: jobRows.filter((job) => job.status === "running").length,
        failed: jobRows.filter((job) => job.status === "failed").length,
        paused: jobRows.filter((job) => job.status === "paused").length,
        totalTokens: jobRows.reduce((sum, job) => sum + job.totalTokens, 0),
      },
      discovery: {
        searches: searchRows.length,
        failed: searchRows.filter((search) => search.status === "failed").length,
        candidates: searchRows.reduce(
          (sum, search) => sum + search.resultCount,
          0,
        ),
        confirmed: searchRows.reduce(
          (sum, search) => sum + search.confirmedCount,
          0,
        ),
        estimatedCostUsdMicros: searchRows.reduce(
          (sum, search) => sum + search.estimatedCostUsd,
          0,
        ),
        sourceErrors: searchRows.reduce(
          (sum, search) => sum + search.sourceErrors.length,
          0,
        ),
      },
      costNotice:
        "金额仅包含数据源返回或文档规则可估算的API费用；模型Token单独展示，不推测实时价格。",
    });
  } catch (error) {
    return databaseError(error);
  }
}
