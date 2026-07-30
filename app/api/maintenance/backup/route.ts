import { getDb } from "@/db";
import {
  appLogs,
  discoverySearches,
  emailTemplates,
  mentorCandidates,
  mentors,
  modelCalls,
  modelConfigurations,
  qualitySnapshots,
  resultCaches,
  userProfiles,
} from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { getMentorExport } from "@/lib/export-data";

export async function GET() {
  try {
    const db = getDb();
    const [
      mentorRows,
      userProfileRows,
      templateRows,
      searchRows,
      candidateRows,
      configurationRows,
      callRows,
      cacheRows,
      logRows,
      snapshotRows,
    ] = await Promise.all([
      db.select().from(mentors),
      db.select().from(userProfiles),
      db.select().from(emailTemplates),
      db.select().from(discoverySearches),
      db.select().from(mentorCandidates),
      db.select().from(modelConfigurations),
      db.select().from(modelCalls),
      db.select().from(resultCaches),
      db.select().from(appLogs),
      db.select().from(qualitySnapshots),
    ]);
    const mentorExports = (
      await Promise.all(mentorRows.map((mentor) => getMentorExport(mentor.id)))
    ).filter(Boolean);
    const backup = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      mentorExports,
      userProfiles: userProfileRows,
      emailTemplates: templateRows,
      discoverySearches: searchRows,
      mentorCandidates: candidateRows,
      modelConfigurations: configurationRows,
      modelCalls: callRows,
      resultCaches: cacheRows,
      appLogs: logRows,
      qualitySnapshots: snapshotRows,
      fileNotice:
        "备份包含R2对象键与缓存元数据，不包含PDF二进制正文或任何API密钥。",
    };
    const date = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(backup, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="mentor-assistant-backup-${date}.json"`,
      },
    });
  } catch (error) {
    return databaseError(error);
  }
}
