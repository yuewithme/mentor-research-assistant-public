import { z } from "zod";

const PaperRoleSchema = z.enum(["classic", "recent", "supporting"]);
const FullTextStatusSchema = z.enum([
  "available",
  "abstract_only",
  "unavailable",
  "unknown",
]);

export const FieldPaperCandidateSchema = z.object({
  paperId: z.string().min(1),
  title: z.string().min(1),
  publicationYear: z.number().int().min(1900).max(2200),
  role: PaperRoleSchema,
  selectionScore: z.number().int().min(0).max(100),
  selectionReason: z.string().min(20),
  impactEvidence: z.array(z.string().min(1)).min(1),
  sourceUrls: z.array(z.string().url()).min(1),
  citationCount: z.number().int().nonnegative().nullable().default(null),
  fullTextStatus: FullTextStatusSchema,
  attributionStatus: z.enum(["confirmed", "uncertain"]),
});

export const ResearchFieldPlanSchema = z
  .object({
    schemaVersion: z.literal("1"),
    mentorId: z.string().min(1),
    generatedBy: z.literal("codex"),
    generatedAt: z.string().datetime(),
    corpusPaperCount: z.number().int().positive(),
    fields: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
            name: z.string().min(1),
            description: z.string().min(20),
            papers: z.array(FieldPaperCandidateSchema).min(1),
          })
          .superRefine((field, context) => {
            const ids = new Set<string>();
            for (const [index, paper] of field.papers.entries()) {
              if (ids.has(paper.paperId)) {
                context.addIssue({
                  code: "custom",
                  path: ["papers", index, "paperId"],
                  message: "Paper IDs must be unique within a research field.",
                });
              }
              ids.add(paper.paperId);
            }
          }),
      )
      .min(1),
  })
  .superRefine((plan, context) => {
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const [index, field] of plan.fields.entries()) {
      const normalizedName = field.name.trim().toLocaleLowerCase();
      if (ids.has(field.id)) {
        context.addIssue({
          code: "custom",
          path: ["fields", index, "id"],
          message: "Research field IDs must be unique.",
        });
      }
      if (names.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["fields", index, "name"],
          message: "Research field names must be unique.",
        });
      }
      ids.add(field.id);
      names.add(normalizedName);
    }
  });

export type ResearchFieldPlan = z.infer<typeof ResearchFieldPlanSchema>;
export type FieldPaperCandidate = z.infer<typeof FieldPaperCandidateSchema>;

export type ReadingSelection =
  | {
      status: "ready";
      mentorId: string;
      fieldId: string;
      fieldName: string;
      selectedPapers: Array<
        FieldPaperCandidate & { selectedAs: "classic" | "recent" }
      >;
      classicCount: 3;
      recentCount: 3;
      requiresUserReview: false;
    }
  | {
      status: "requires_intervention";
      mentorId: string;
      fieldId: string;
      fieldName: string;
      issues: Array<{
        code:
          | "classic_candidates_insufficient"
          | "recent_candidates_insufficient";
        required: 3;
        available: number;
      }>;
      requiresUserReview: true;
    };

function rankClassic(left: FieldPaperCandidate, right: FieldPaperCandidate) {
  return (
    right.selectionScore - left.selectionScore ||
    (right.citationCount ?? -1) - (left.citationCount ?? -1) ||
    left.publicationYear - right.publicationYear ||
    left.paperId.localeCompare(right.paperId)
  );
}

function rankRecent(left: FieldPaperCandidate, right: FieldPaperCandidate) {
  return (
    right.selectionScore - left.selectionScore ||
    right.publicationYear - left.publicationYear ||
    (right.citationCount ?? -1) - (left.citationCount ?? -1) ||
    left.paperId.localeCompare(right.paperId)
  );
}

export function selectSixPapers(
  plan: ResearchFieldPlan,
  fieldId: string,
): ReadingSelection {
  const field = plan.fields.find((candidate) => candidate.id === fieldId);
  if (!field) {
    throw new Error(`Unknown research field: ${fieldId}`);
  }

  const generatedYear = new Date(plan.generatedAt).getUTCFullYear();
  const recentCutoffYear = generatedYear - 2;
  const eligible = field.papers.filter(
    (paper) =>
      paper.fullTextStatus === "available" &&
      paper.attributionStatus === "confirmed",
  );
  const classic = eligible
    .filter(
      (paper) =>
        paper.role === "classic" && paper.publicationYear < recentCutoffYear,
    )
    .sort(rankClassic);
  const recent = eligible
    .filter(
      (paper) =>
        paper.role === "recent" && paper.publicationYear >= recentCutoffYear,
    )
    .sort(rankRecent);
  const issues: Extract<
    ReadingSelection,
    { status: "requires_intervention" }
  >["issues"] = [];

  if (classic.length < 3) {
    issues.push({
      code: "classic_candidates_insufficient",
      required: 3,
      available: classic.length,
    });
  }
  if (recent.length < 3) {
    issues.push({
      code: "recent_candidates_insufficient",
      required: 3,
      available: recent.length,
    });
  }
  if (issues.length) {
    return {
      status: "requires_intervention",
      mentorId: plan.mentorId,
      fieldId: field.id,
      fieldName: field.name,
      issues,
      requiresUserReview: true,
    };
  }

  return {
    status: "ready",
    mentorId: plan.mentorId,
    fieldId: field.id,
    fieldName: field.name,
    selectedPapers: [
      ...classic.slice(0, 3).map((paper) => ({
        ...paper,
        selectedAs: "classic" as const,
      })),
      ...recent.slice(0, 3).map((paper) => ({
        ...paper,
        selectedAs: "recent" as const,
      })),
    ],
    classicCount: 3,
    recentCount: 3,
    requiresUserReview: false,
  };
}
