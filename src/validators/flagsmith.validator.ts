import { z } from "zod";

const flagValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const positiveIntIdParamSchema = (paramName: string) =>
  z.object({
    [paramName]: z
      .string()
      .regex(/^[1-9]\d*$/, `Invalid ${paramName}: must be a positive integer`),
  });

export const createFeatureBodySchema = z.object({
  name: z.string().trim().min(1, "name is required and must be a non-empty string"),
  description: z.string().nullable().optional(),
  type: z.enum(["STANDARD", "MULTIVARIATE"]).optional(),
  defaultEnabled: z.boolean().optional(),
  initialValue: flagValueSchema.optional(),
});

export const updateFeatureBodySchema = z
  .object({
    name: z.string().trim().min(1, "name must be a non-empty string").optional(),
    description: z.string().nullable().optional(),
    defaultEnabled: z.boolean().optional(),
    initialValue: flagValueSchema.optional(),
    isArchived: z.boolean().optional(),
  })
  .refine(
    (data) => Object.values(data).some((val) => val !== undefined),
    "At least one updatable field (name, description, defaultEnabled, initialValue, isArchived) is required"
  );

export const updateFeatureStateBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    featureStateValue: flagValueSchema.optional(),
  })
  .refine(
    (data) => data.enabled !== undefined || data.featureStateValue !== undefined,
    "At least one of enabled or featureStateValue is required"
  );
