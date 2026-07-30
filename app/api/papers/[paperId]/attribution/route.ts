import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { papers } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const AttributionSchema = z.object({
  status: z.enum(["confirmed", "rejected", "pending"]),
});

type RouteContext = {
  params: Promise<{ paperId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = AttributionSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { paperId } = await context.params;
    const [paper] = await getDb()
      .update(papers)
      .set({
        attributionStatus: parsed.data.status,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(papers.id, paperId))
      .returning();

    if (!paper) {
      return Response.json({ error: "paper_not_found" }, { status: 404 });
    }

    return Response.json({ paper });
  } catch (error) {
    return databaseError(error);
  }
}
