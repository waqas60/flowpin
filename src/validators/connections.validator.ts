import { z } from "zod";

export const connectFlagsmithSchema = z.object({
  apiUrl: z
    .string()
    .trim()
    .url("Flagsmith API URL must be a valid URL")
    .default("https://api.flagsmith.com"),
  apiToken: z
    .string()
    .trim()
    .min(1, "Flagsmith API token is required")
    .max(512, "Flagsmith API token is too long"),
  projectId: z.coerce
    .number()
    .int()
    .positive("Flagsmith project ID must be a positive integer"),
});

export const githubCallbackQuerySchema = z.object({
  code: z.string().trim().min(1, "Missing OAuth authorization code"),
  state: z.string().trim().min(1, "Missing OAuth state parameter"),
});
