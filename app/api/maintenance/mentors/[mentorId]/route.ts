import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  analysisJobs,
  appLogs,
  mentorCandidates,
  mentors,
  modelCalls,
  paperDocuments,
  papers,
  resultCaches,
  sourceRecords,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { getRuntimeEnv } from "@/lib/runtime-env";

const DeleteSchema = z.object({
  confirmation: z.string().min(1),
  backupAcknowledged: z.literal(true),
});

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function DELETE(request: Request, context: RouteContext) {
  const parsed = DeleteSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "confirmation_required", details: parsed.error.flatten() },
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
    if (parsed.data.confirmation !== mentor.name) {
      return Response.json(
        { error: "confirmation_mismatch", message: "确认文本必须与导师姓名完全一致。" },
        { status: 409 },
      );
    }
    const paperRows = await db
      .select({ id: papers.id })
      .from(papers)
      .where(eq(papers.mentorId, mentorId));
    const documents: Array<{ objectKey: string; sha256: string }> = [];
    for (const paper of paperRows) {
      documents.push(
        ...(await db
          .select({
            objectKey: paperDocuments.objectKey,
            sha256: paperDocuments.sha256,
          })
          .from(paperDocuments)
          .where(eq(paperDocuments.paperId, paper.id))),
      );
    }
    const runtime = getRuntimeEnv();
    if (documents.length && !runtime.FILES) {
      return Response.json(
        {
          error: "storage_unavailable",
          message: "无法验证PDF删除，操作已取消。",
        },
        { status: 503 },
      );
    }
    for (const document of documents) {
      await runtime.FILES?.delete(document.objectKey);
    }
    const paperIds = paperRows.map((paper) => paper.id);
    const entityIds = [mentorId, ...paperIds];
    if (paperIds.length) {
      await db
        .delete(analysisJobs)
        .where(inArray(analysisJobs.entityId, paperIds));
    }
    if (entityIds.length) {
      await db.delete(modelCalls).where(inArray(modelCalls.entityId, entityIds));
      await db.delete(appLogs).where(inArray(appLogs.entityId, entityIds));
    }
    const hashes = [...new Set(documents.map((document) => document.sha256))];
    if (hashes.length) {
      await db.delete(resultCaches).where(inArray(resultCaches.inputHash, hashes));
    }
    await db
      .delete(sourceRecords)
      .where(
        and(
          eq(sourceRecords.entityType, "mentor"),
          eq(sourceRecords.entityId, mentorId),
        ),
      );
    await db
      .delete(mentorCandidates)
      .where(eq(mentorCandidates.mentorId, mentorId));
    await db.delete(mentors).where(eq(mentors.id, mentorId));
    return Response.json({
      deleted: true,
      mentorId,
      removedPdfObjects: documents.length,
      recoverableFromApplication: false,
      message: "导师及其关联数据已永久删除，只能从先前导出的备份恢复。",
    });
  } catch (error) {
    return databaseError(error);
  }
}
