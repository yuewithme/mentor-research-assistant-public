import { desc } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { emailTemplates } from "@/db/schema";
import { databaseError } from "@/lib/api-errors";
import { BUILTIN_EMAIL_TEMPLATE } from "@/lib/email-template";

const TemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  language: z.string().trim().min(2).max(20).default("zh-CN"),
  subjectInstructions: z.string().trim().min(1).max(1000),
  bodyInstructions: z.string().trim().min(1).max(4000),
});

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(emailTemplates)
      .orderBy(desc(emailTemplates.isDefault), desc(emailTemplates.createdAt));
    return Response.json({
      templates: rows.length ? rows : [BUILTIN_EMAIL_TEMPLATE],
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function POST(request: Request) {
  const parsed = TemplateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const db = getDb();
    const [template] = await db
      .insert(emailTemplates)
      .values({
        id: crypto.randomUUID(),
        ...parsed.data,
        isDefault: false,
      })
      .returning();
    return Response.json({ template }, { status: 201 });
  } catch (error) {
    return databaseError(error);
  }
}
