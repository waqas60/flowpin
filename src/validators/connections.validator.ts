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

export const githubInstallCallbackQuerySchema = z.object({
  installation_id: z.coerce
    .number()
    .int()
    .positive("Invalid GitHub App installation_id"),
  state: z.string().trim().min(1, "Missing installation state parameter"),
  setup_action: z.string().trim().optional(),
});
