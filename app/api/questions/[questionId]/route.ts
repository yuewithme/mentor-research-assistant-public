import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { questions } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const ReviewSchema = z
  .object({
    reviewStatus: z.enum(["pending", "kept", "edited", "rejected"]).optional(),
    userEditedText: z.string().trim().min(1).max(3000).optional(),
    selectedForEmail: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "至少提供一个更新字段。");

type RouteContext = {
  params: Promise<{ questionId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const parsed = ReviewSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const { questionId } = await context.params;
    const db = getDb();
    const [current] = await db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .limit(1);
    if (!current) {
      return Response.json({ error: "question_not_found" }, { status: 404 });
    }

    if (parsed.data.selectedForEmail) {
      await db
        .update(questions)
        .set({ selectedForEmail: false, updatedAt: new Date().toISOString() })
        .where(eq(questions.mentorId, current.mentorId));
    }
    const [question] = await db
      .update(questions)
      .set({
        ...parsed.data,
        reviewStatus: parsed.data.userEditedText
          ? "edited"
          : parsed.data.reviewStatus,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(questions.id, questionId))
      .returning();
    return Response.json({ question });
  } catch (error) {
    return databaseError(error);
  }
}
