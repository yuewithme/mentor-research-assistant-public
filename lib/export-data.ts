import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  emailDraftRevisions,
  emailDrafts,
  evidence,
  mentors,
  paperDocuments,
  paperReadings,
  papers,
  questions,
  researchProfiles,
  researchThemePapers,
  researchThemes,
  sourceRecords,
} from "@/db/schema";
import { chunkForD1 } from "./d1-batches";

export async function getMentorExport(mentorId: string) {
  const db = getDb();
  const [mentor] = await db
    .select()
    .from(mentors)
    .where(eq(mentors.id, mentorId))
    .limit(1);
  if (!mentor) return null;
  const [
    sources,
    paperRows,
    profileRows,
    themeRows,
    questionRows,
    draftRows,
  ] = await Promise.all([
    db
      .select()
      .from(sourceRecords)
      .where(eq(sourceRecords.entityId, mentorId)),
    db.select().from(papers).where(eq(papers.mentorId, mentorId)),
    db
      .select()
      .from(researchProfiles)
      .where(eq(researchProfiles.mentorId, mentorId)),
    db
      .select()
      .from(researchThemes)
      .where(eq(researchThemes.mentorId, mentorId)),
    db.select().from(questions).where(eq(questions.mentorId, mentorId)),
    db.select().from(emailDrafts).where(eq(emailDrafts.mentorId, mentorId)),
  ]);
  const paperIds = paperRows.map((paper) => paper.id);
  const readingRows = [];
  for (const batch of chunkForD1(paperIds)) {
    readingRows.push(
      ...(await db
        .select()
        .from(paperReadings)
        .where(inArray(paperReadings.paperId, batch))),
    );
  }
  const readingIds = readingRows.map((reading) => reading.id);
  const documentRows = [];
  for (const batch of chunkForD1(paperIds)) {
    documentRows.push(
      ...(await db
        .select()
        .from(paperDocuments)
        .where(inArray(paperDocuments.paperId, batch))),
    );
  }
  const evidenceRows = [];
  for (const batch of chunkForD1(readingIds)) {
    evidenceRows.push(
      ...(await db
        .select()
        .from(evidence)
        .where(inArray(evidence.paperReadingId, batch))),
    );
  }
  const themeIds = themeRows.map((theme) => theme.id);
  const themePaperRows = [];
  for (const batch of chunkForD1(themeIds)) {
    themePaperRows.push(
      ...(await db
        .select()
        .from(researchThemePapers)
        .where(inArray(researchThemePapers.themeId, batch))),
    );
  }
  const draftIds = draftRows.map((draft) => draft.id);
  const revisionRows = [];
  for (const batch of chunkForD1(draftIds)) {
    revisionRows.push(
      ...(await db
        .select()
        .from(emailDraftRevisions)
        .where(inArray(emailDraftRevisions.draftId, batch))),
    );
  }

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    mentor,
    sources,
    papers: paperRows,
    documents: documentRows,
    readings: readingRows,
    evidence: evidenceRows,
    researchProfiles: profileRows,
    researchThemes: themeRows,
    researchThemePapers: themePaperRows,
    questions: questionRows,
    emailDrafts: draftRows,
    emailDraftRevisions: revisionRows,
    fileNotice:
      "备份包含R2对象键与文件元数据，不包含PDF二进制正文。",
  };
}
