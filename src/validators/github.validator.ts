import { z } from "zod";

export const githubSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_.-]+$/, "Invalid GitHub identifier format")
  .refine((val) => !val.includes(".."), "Invalid GitHub identifier format");

export const githubBranchSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_./-]+$/, "Invalid branch format")
  .refine(
    (val) => !val.includes("..") && !val.startsWith("/") && !val.endsWith("/"),
    "Invalid branch format"
  );

export const optionalRepoQuerySchema = z
  .object({
    owner: githubSlugSchema.optional(),
    repo: githubSlugSchema.optional(),
    branch: githubBranchSchema.optional(),
  })
  .refine(
    (data) => (data.owner === undefined) === (data.repo === undefined),
    "Both owner and repo query parameters must be provided together"
  );
