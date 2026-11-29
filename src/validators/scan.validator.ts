import { z } from "zod";
import { githubBranchSchema, githubSlugSchema } from "./github.validator.js";

export const createScanBodySchema = z
  .object({
    owner: githubSlugSchema.optional(),
    repo: githubSlugSchema.optional(),
    branch: githubBranchSchema.optional(),
    excludePaths: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
    scanPath: z
      .string()
      .trim()
      .max(240)
      .refine((val) => val === "" || (!val.startsWith("/") && !val.includes("\\") && !val.includes("..")), "Invalid scanPath")
      .optional(),
  })
  .refine(
    (data) => (data.owner === undefined) === (data.repo === undefined),
    "owner and repo must be provided together"
  );

export const listScansQuerySchema = z.object({
  repo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "repo filter must be owner/name")
    .refine((val) => !val.includes(".."), "Invalid repo filter")
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
