import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  appLogs,
  evidence,
  paperDocuments,
  paperReadings,
  papers,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import {
  ParsedPaperReadingArtifactSchema,
  validateReadingAgainstParsedPdf,
} from "@/lib/ai/parsed-paper-reading";
import {
  ParsedPdfDocumentSchema,
  validateParsedPdfDocument,
} from "@/lib/pdf/parsed-document";

const ImportReadingSchema = z.object({
  parsedDocument: ParsedPdfDocumentSchema,
  readingArtifact: ParsedPaperReadingArtifactSchema,
});

// D1 permits at most 100 bound parameters per statement. Each evidence row
// binds nine values, so batches of ten stay below the limit.
const EVIDENCE_INSERT_BATCH_SIZE = 10;

type RouteContext = {
  params: Promise<{ paperId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const parsed = ImportReadingSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const { paperId } = await context.params;
    const db = getDb();
    const [paper] = await db
      .select()
      .from(papers)
      .where(eq(papers.id, paperId))
      .limit(1);
    if (!paper) {
      return Response.json({ error: "paper_not_found" }, { status: 404 });
    }
    const document = validateParsedPdfDocument(parsed.data.parsedDocument);
    const artifact = ParsedPaperReadingArtifactSchema.parse(
      parsed.data.readingArtifact,
    );
    if (artifact.sourceSha256 !== document.sourceSha256) {
      return Response.json(
        {
          error: "source_hash_mismatch",
          message: "精读产物与分页解析产物不是同一份 PDF。",
        },
        { status: 409 },
      );
    }
    validateReadingAgainstParsedPdf(artifact.reading, document);

    const [currentDocument] = await db
      .select({ sha256: paperDocuments.sha256 })
      .from(paperDocuments)
      .where(
        and(
          eq(paperDocuments.paperId, paperId),
          eq(paperDocuments.isCurrent, true),
        ),
      )
      .limit(1);
    if (
      currentDocument &&
      currentDocument.sha256 !== document.sourceSha256
    ) {
      return Response.json(
        {
          error: "registered_pdf_hash_mismatch",
          message: "精读 PDF 与系统登记的当前 PDF 不一致。",
        },
        { status: 409 },
      );
    }

    const [existing] = await db
      .select()
      .from(paperReadings)
      .where(
        and(
          eq(paperReadings.paperId, paperId),
          eq(paperReadings.promptVersion, artifact.promptVersion),
        ),
      )
      .limit(1);
    const readingId = existing?.id ?? crypto.randomUUID();
    const {
      evidence: readingEvidence,
      ...readingWithoutEvidence
    } = artifact.reading;
    const persistedReading = {
      ...readingWithoutEvidence,
      modelName: artifact.model,
      promptVersion: artifact.promptVersion,
      sourceScope: "locally_verified_full_text",
      sourceSha256: artifact.sourceSha256,
      inputTokens: artifact.usage.input_tokens,
      outputTokens: artifact.usage.output_tokens,
      totalTokens: artifact.usage.total_tokens,
      updatedAt: new Date().toISOString(),
    };
    const readingMutation = existing
      ? db
        .update(paperReadings)
        .set(persistedReading)
        .where(eq(paperReadings.id, readingId))
      : db.insert(paperReadings).values({
        id: readingId,
        paperId,
        ...persistedReading,
      });
    const evidenceMutations = [];
    for (
      let index = 0;
      index < readingEvidence.length;
      index += EVIDENCE_INSERT_BATCH_SIZE
    ) {
      evidenceMutations.push(
        db.insert(evidence).values(
          readingEvidence
            .slice(index, index + EVIDENCE_INSERT_BATCH_SIZE)
            .map((item) => ({
              id: crypto.randomUUID(),
              paperReadingId: readingId,
              ...item,
            })),
        ),
      );
    }
    const evidenceReset = existing
      ? db
        .delete(evidence)
        .where(eq(evidence.paperReadingId, readingId))
      : null;
    const paperMutation = db
      .update(papers)
      .set({
        parseStatus: "completed",
        readingStatus: "completed",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(papers.id, paperId));
    const logMutation = db.insert(appLogs).values({
      id: crypto.randomUUID(),
      level: "info",
      event: "local_paper_reading_imported",
      entityType: "paper",
      entityId: paperId,
      message: "A locally parsed and evidence-validated paper reading was imported.",
      details: {
        readingId,
        sourceSha256: artifact.sourceSha256,
        model: artifact.model,
        promptVersion: artifact.promptVersion,
        evidenceCount: readingEvidence.length,
      },
    });
    await db.batch([
      ...(evidenceReset ? [evidenceReset] : []),
      readingMutation,
      ...evidenceMutations,
      paperMutation,
      logMutation,
    ]);
    return Response.json(
      {
        readingId,
        paperId,
        sourceSha256: artifact.sourceSha256,
        evidenceCount: readingEvidence.length,
        replaced: Boolean(existing),
        downstreamStarted: false,
        requiresHumanReview: true,
      },
      { status: 201 },
    );
  } catch (error) {
    return databaseError(error);
  }
}
