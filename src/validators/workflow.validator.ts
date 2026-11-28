import { z } from "zod";
import { githubBranchSchema, githubSlugSchema } from "./github.validator.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const workflowStatusValues = ["ACTIVE", "COMPLETED", "FAILED", "CANCELLED"] as const;

export const uuidParamSchema = (paramName: string) =>
  z.object({
    [paramName]: z
      .string()
      .regex(UUID_REGEX, `Invalid ${paramName}: must be a valid UUID`),
  });

export const startWorkflowSnapshotBodySchema = z
  .object({
    environmentId: z.coerce
      .number()
      .int("environmentId must be an integer")
      .positive("environmentId must be a positive integer"),
    workflowName: z
      .string()
      .trim()
      .min(1, "workflowName must be a non-empty string")
      .max(120)
      .optional(),
    owner: githubSlugSchema.optional(),
    repo: githubSlugSchema.optional(),
    branch: githubBranchSchema.optional(),
  })
  .refine(
    (data) => (data.owner === undefined) === (data.repo === undefined),
    "owner and repo must be provided together"
  );

export const updateWorkflowStatusBodySchema = z.object({
  status: z.enum(workflowStatusValues),
});

export const listWorkflowQuerySchema = z.object({
  status: z.enum(workflowStatusValues).optional(),
  repo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "repo filter must be owner/name")
    .refine((val) => !val.includes(".."), "Invalid repo filter")
    .optional(),
  branch: githubBranchSchema.optional(),
  workflowId: z.string().regex(UUID_REGEX, "Invalid workflowId filter").optional(),
});
