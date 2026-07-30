import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { analysisJobs } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const ControlSchema = z.object({
  action: z.enum(["pause", "resume", "retry"]),
});

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = ControlSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }

  try {
    const { jobId } = await context.params;
    const status =
      parsed.data.action === "pause"
        ? "paused"
        : "queued";
    const [job] = await getDb()
      .update(analysisJobs)
      .set({
        status,
        lastError: parsed.data.action === "retry" ? null : undefined,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(analysisJobs.id, jobId))
      .returning();
    if (!job) {
      return Response.json({ error: "job_not_found" }, { status: 404 });
    }
    return Response.json({ job });
  } catch (error) {
    return databaseError(error);
  }
}
