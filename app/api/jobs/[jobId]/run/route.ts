import { databaseError } from "@/lib/api-errors";
import {
  JobConfigurationError,
  JobConflictError,
  runPaperAnalysisJob,
} from "@/lib/jobs/paper-analysis";

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const result = await runPaperAnalysisJob(jobId);
    return Response.json(result);
  } catch (error) {
    if (error instanceof JobConfigurationError) {
      return Response.json(
        { error: "analysis_not_configured", message: error.message },
        { status: 503 },
      );
    }
    if (error instanceof JobConflictError) {
      return Response.json(
        { error: "job_conflict", message: error.message },
        { status: 409 },
      );
    }
    return databaseError(error);
  }
}
