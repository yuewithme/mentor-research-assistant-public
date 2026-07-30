import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { emailDraftRevisions, emailDrafts } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { canMarkManuallySent, canMarkReplied } from "@/lib/ai/email-draft";

const UpdateSchema = z
  .object({
    subject: z.string().trim().min(1).max(160).optional(),
    body: z.string().trim().min(1).max(6000).optional(),
    reviewStatus: z.enum(["draft", "reviewed", "rejected"]).optional(),
    contactStatus: z.enum(["not_contacted", "sent_manual", "replied"]).optional(),
    changeNote: z.string().trim().max(500).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "至少提供一个更新字段。");

type RouteContext = {
  params: Promise<{ draftId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { draftId } = await context.params;
    const db = getDb();
    const [draft] = await db
      .select()
      .from(emailDrafts)
      .where(eq(emailDrafts.id, draftId))
      .limit(1);
    if (!draft) {
      return Response.json({ error: "draft_not_found" }, { status: 404 });
    }
    const revisions = await db
      .select()
      .from(emailDraftRevisions)
      .where(eq(emailDraftRevisions.draftId, draftId))
      .orderBy(desc(emailDraftRevisions.revisionNumber));
    return Response.json({ draft, revisions });
  } catch (error) {
    return databaseError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const parsed = UpdateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const { draftId } = await context.params;
    const db = getDb();
    const [current] = await db
      .select()
      .from(emailDrafts)
      .where(eq(emailDrafts.id, draftId))
      .limit(1);
    if (!current) {
      return Response.json({ error: "draft_not_found" }, { status: 404 });
    }
    if (
      parsed.data.contactStatus === "sent_manual" &&
      !canMarkManuallySent(parsed.data.reviewStatus ?? current.reviewStatus)
    ) {
      return Response.json(
        {
          error: "review_required",
          message: "只有已审核草稿才能标记为手动发送。",
        },
        { status: 409 },
      );
    }
    if (
      parsed.data.contactStatus === "replied" &&
      !canMarkReplied(current.contactStatus)
    ) {
      return Response.json(
        {
          error: "manual_send_record_required",
          message: "请先记录为已在外部邮箱手动发送。",
        },
        { status: 409 },
      );
    }

    const textChanged =
      (parsed.data.subject !== undefined &&
        parsed.data.subject !== current.subject) ||
      (parsed.data.body !== undefined && parsed.data.body !== current.body);
    const now = new Date().toISOString();
    let nextVersion = current.generationVersion;
    if (textChanged) {
      const [lastRevision] = await db
        .select({ revisionNumber: emailDraftRevisions.revisionNumber })
        .from(emailDraftRevisions)
        .where(eq(emailDraftRevisions.draftId, draftId))
        .orderBy(desc(emailDraftRevisions.revisionNumber))
        .limit(1);
      nextVersion = (lastRevision?.revisionNumber ?? 0) + 1;
      await db.insert(emailDraftRevisions).values({
        id: crypto.randomUUID(),
        draftId,
        revisionNumber: nextVersion,
        subject: parsed.data.subject ?? current.subject,
        body: parsed.data.body ?? current.body,
        editedBy: "user",
        changeNote: parsed.data.changeNote ?? "用户修改",
        createdAt: now,
        updatedAt: now,
      });
    }

    const [draft] = await db
      .update(emailDrafts)
      .set({
        subject: parsed.data.subject,
        body: parsed.data.body,
        reviewStatus: textChanged
          ? "draft"
          : parsed.data.reviewStatus,
        contactStatus: parsed.data.contactStatus,
        generationVersion: nextVersion,
        factualWarnings: textChanged
          ? ["正文已由用户修改，请在审核时逐句核对原始生成依据。"]
          : undefined,
        reviewedAt:
          parsed.data.reviewStatus === "reviewed" ? now : undefined,
        manuallySentAt:
          parsed.data.contactStatus === "sent_manual" ? now : undefined,
        updatedAt: now,
      })
      .where(eq(emailDrafts.id, draftId))
      .returning();
    return Response.json({ draft });
  } catch (error) {
    return databaseError(error);
  }
}
