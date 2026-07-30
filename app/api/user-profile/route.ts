import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { userProfiles } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";

const PROFILE_ID = "default-user";

const ProfileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  currentRole: z.string().trim().max(300).default(""),
  learningGoals: z.string().trim().max(2000).default(""),
  researchInterests: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  skills: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  projects: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        description: z.string().trim().min(1).max(1200),
        url: z.string().url().optional(),
      }),
    )
    .max(30)
    .default([]),
  weeklyTimeCommitment: z.string().trim().max(500).default(""),
  portfolioLinks: z.array(z.string().url()).max(20).default([]),
  collaborationPreferences: z.string().trim().max(1200).default(""),
  constraints: z.string().trim().max(1200).default(""),
});

export async function GET() {
  try {
    const db = getDb();
    const [profile] = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.id, PROFILE_ID))
      .limit(1);
    return Response.json({ profile: profile ?? null });
  } catch (error) {
    return databaseError(error);
  }
}

export async function PUT(request: Request) {
  const parsed = ProfileSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const db = getDb();
    const now = new Date().toISOString();
    const [profile] = await db
      .insert(userProfiles)
      .values({
        id: PROFILE_ID,
        ...parsed.data,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userProfiles.id,
        set: { ...parsed.data, updatedAt: now },
      })
      .returning();
    return Response.json({ profile });
  } catch (error) {
    return databaseError(error);
  }
}
