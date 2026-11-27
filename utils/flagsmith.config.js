import { ConfigurationError } from "./errors.js";

const DEFAULT_FLAGSMITH_API_URL = "https://api.flagsmith.com";
const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Reads and validates Flagsmith Management API configuration from environment variables.
 * Never logs or exposes the API token.
 */
export function getFlagsmithConfig(env = process.env) {
  const rawUrl = (env.FLAGSMITH_API_URL || DEFAULT_FLAGSMITH_API_URL).trim();
  const apiToken = (env.FLAGSMITH_API_TOKEN || "").trim();
  const projectId = (env.FLAGSMITH_PROJECT_ID || "").trim();

  if (!apiToken) {
    throw new ConfigurationError(
      "Missing required environment variable: FLAGSMITH_API_TOKEN",
      "MISSING_FLAGSMITH_TOKEN"
    );
  }

  if (!projectId) {
    throw new ConfigurationError(
      "Missing required environment variable: FLAGSMITH_PROJECT_ID",
      "MISSING_FLAGSMITH_PROJECT_ID"
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new ConfigurationError(
      "Invalid environment variable: FLAGSMITH_API_URL must be a valid URL",
      "INVALID_FLAGSMITH_URL"
    );
  }

  const baseUrl = parsedUrl.toString().replace(/\/+$/, "");

  return {
    baseUrl,
    apiToken,
    projectId,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}
