import { z } from "zod";

export const createProposalBodySchema = z.object({
  scanId: z.string().trim().min(1, "scanId is required"),
  flagName: z
    .string()
    .trim()
    .min(1, "flagName is required")
    .max(200)
    .regex(/^[A-Za-z0-9_.-]+$/, "Invalid flagName format"),
});

export const aiProposalEditSchema = z.object({
  filePath: z.string().trim().min(1),
  originalSnippet: z.string().min(1),
  replacementSnippet: z.string(),
  rationale: z.string().trim().min(1),
});

export const aiProposalResponseSchema = z.object({
  flagName: z.string().trim().min(1),
  winningBranch: z.enum(["enabled", "disabled"]),
  summary: z.string().trim().min(1),
  riskNotes: z.array(z.string().trim().min(1)).default([]),
  edits: z.array(aiProposalEditSchema).default([]),
});
