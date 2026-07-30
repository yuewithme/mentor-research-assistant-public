import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { paperDocuments, papers } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { inspectPdf } from "@/lib/pdf/inspect";
import { getRuntimeEnv } from "@/lib/runtime-env";

type RouteContext = {
  params: Promise<{ paperId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { paperId } = await context.params;
    const [document] = await getDb()
      .select()
      .from(paperDocuments)
      .where(
        and(
          eq(paperDocuments.paperId, paperId),
          eq(paperDocuments.isCurrent, true),
        ),
      )
      .orderBy(desc(paperDocuments.versionNumber))
      .limit(1);

    if (!document) {
      return Response.json({ error: "document_not_found" }, { status: 404 });
    }
    return Response.json({ document });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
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

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: "pdf_file_required" }, { status: 400 });
    }
    if (file.type && file.type !== "application/pdf") {
      return Response.json({ error: "pdf_only" }, { status: 415 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const inspection = await inspectPdf(bytes);
    const [duplicate] = await db
      .select()
      .from(paperDocuments)
      .where(
        and(
          eq(paperDocuments.paperId, paperId),
          eq(paperDocuments.sha256, inspection.sha256),
        ),
      )
      .limit(1);
    if (duplicate) {
      return Response.json({ document: duplicate, duplicate: true });
    }

    const { FILES } = getRuntimeEnv();
    if (!FILES) {
      return Response.json(
        { error: "object_storage_unavailable" },
        { status: 503 },
      );
    }

    const currentDocuments = await db
      .select()
      .from(paperDocuments)
      .where(eq(paperDocuments.paperId, paperId));
    const versionNumber =
      Math.max(0, ...currentDocuments.map((item) => item.versionNumber)) + 1;
    const objectKey = `papers/${paperId}/${inspection.sha256}.pdf`;

    await FILES.put(objectKey, bytes, {
      httpMetadata: { contentType: "application/pdf" },
      customMetadata: {
        paperId,
        sha256: inspection.sha256,
        fileName: file.name,
      },
    });

    await db
      .update(paperDocuments)
      .set({ isCurrent: false, updatedAt: new Date().toISOString() })
      .where(eq(paperDocuments.paperId, paperId));

    const [document] = await db
      .insert(paperDocuments)
      .values({
        id: crypto.randomUUID(),
        paperId,
        objectKey,
        fileName: file.name || `${paperId}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: inspection.sizeBytes,
        sha256: inspection.sha256,
        pageCount: inspection.pageCount,
        versionNumber,
        isCurrent: true,
        uploadedAt: new Date().toISOString(),
      })
      .returning();

    await db
      .update(papers)
      .set({
        fullTextStatus: "available",
        fullTextObjectKey: objectKey,
        parseStatus: "parsed",
        readingStatus: "pending",
        updatedAt: new Date().toISOString(),
      })
      .where(eq(papers.id, paperId));

    return Response.json({ document, duplicate: false }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("PDF")) {
      return Response.json(
        { error: "invalid_pdf", message },
        { status: 400 },
      );
    }
    return databaseError(error);
  }
}
