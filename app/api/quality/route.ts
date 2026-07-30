import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import {
  emailDrafts,
  evidence,
  mentorCandidates,
  paperReadings,
  papers,
  qualitySnapshots,
  questions,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { evaluateQuality } from "@/lib/quality/evaluator";

async function currentQuality() {
  const db = getDb();
  const [
    readingRows,
    evidenceRows,
    paperRows,
    questionRows,
    draftRows,
    candidateRows,
  ] = await Promise.all([
    db.select({ id: paperReadings.id }).from(paperReadings),
    db
      .select({ id: evidence.id, paperReadingId: evidence.paperReadingId })
      .from(evidence),
    db.select({ id: papers.id }).from(papers),
    db
      .select({
        sourcePaperIds: questions.sourcePaperIds,
        evidenceIds: questions.evidenceIds,
        answerStatus: questions.answerStatus,
        selectedForEmail: questions.selectedForEmail,
      })
      .from(questions),
    db
      .select({
        sentenceBases: emailDrafts.sentenceBases,
        factualWarnings: emailDrafts.factualWarnings,
        firstPersonWarnings: emailDrafts.firstPersonWarnings,
      })
      .from(emailDrafts),
    db.select({ sourceCount: mentorCandidates.sourceCount }).from(mentorCandidates),
  ]);
  return evaluateQuality({
    readingIds: readingRows.map((row) => row.id),
    evidenceReadingIds: evidenceRows.map((row) => row.paperReadingId),
    knownPaperIds: paperRows.map((row) => row.id),
    knownEvidenceIds: evidenceRows.map((row) => row.id),
    questions: questionRows,
    drafts: draftRows,
    candidates: candidateRows,
  });
}

export async function GET() {
  try {
    const db = getDb();
    const snapshots = await db
      .select()
      .from(qualitySnapshots)
      .orderBy(desc(qualitySnapshots.createdAt))
      .limit(20);
    return Response.json({
      current: await currentQuality(),
      snapshots,
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST() {
  try {
    const result = await currentQuality();
    const [snapshot] = await getDb()
      .insert(qualitySnapshots)
      .values({
        id: crypto.randomUUID(),
        ...result,
      })
      .returning();
    return Response.json({ snapshot }, { status: 201 });
  } catch (error) {
    return databaseError(error);
  }
}
