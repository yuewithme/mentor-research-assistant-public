import { z } from "zod";

const optionalUrl = z.string().url().optional().or(z.literal(""));
const optionalEmail = z.string().email().optional().or(z.literal(""));

export const CreateMentorSchema = z.object({
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1)).max(20).default([]),
  institution: z.string().trim().min(1).max(200),
  department: z.string().trim().max(200).default(""),
  title: z.string().trim().max(100).default(""),
  homepageUrl: optionalUrl,
  labUrl: optionalUrl,
  publicEmail: optionalEmail,
  researchKeywords: z.array(z.string().trim().min(1)).max(50).default([]),
  identityStatus: z.enum(["pending", "confirmed", "conflict"]).default("pending"),
  identityConfidence: z.number().int().min(0).max(100).default(0),
});

export const UpdateMentorSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    aliases: z.array(z.string().trim().min(1)).max(20).optional(),
    institution: z.string().trim().min(1).max(200).optional(),
    department: z.string().trim().max(200).optional(),
    title: z.string().trim().max(100).optional(),
    homepageUrl: optionalUrl,
    labUrl: optionalUrl,
    publicEmail: optionalEmail,
    researchKeywords: z
      .array(z.string().trim().min(1))
      .max(50)
      .optional(),
    identityStatus: z.enum(["pending", "confirmed", "conflict"]).optional(),
    identityConfidence: z.number().int().min(0).max(100).optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "至少提供一个待更新字段。",
  );

export const PaperImportSchema = z.object({
  papers: z
    .array(
      z.object({
        title: z.string().trim().min(1),
        abstract: z.string().default(""),
        doi: z.string().optional(),
        publicationYear: z.number().int().min(1800).max(2200).optional(),
        venue: z.string().default(""),
        authors: z.array(z.string().trim().min(1)).default([]),
        mentorAuthorPosition: z.number().int().positive().optional(),
        mentorIdentityConfidence: z.number().int().min(0).max(100).default(0),
        versionType: z
          .enum(["journal", "conference", "preprint", "unknown"])
          .default("unknown"),
        sourceUrl: z.string().url().optional(),
        fullTextStatus: z
          .enum(["available", "abstract_only", "unavailable", "unknown"])
          .default("unknown"),
      }),
    )
    .min(1)
    .max(500),
  source: z
    .object({
      sourceType: z.string().trim().min(1),
      sourceUrl: z.string().url(),
      retrievedAt: z.string().datetime().optional(),
      reliability: z.number().int().min(0).max(100).default(50),
    })
    .optional(),
});
