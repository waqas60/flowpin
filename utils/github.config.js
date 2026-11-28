import fs from "node:fs";
import { ConfigurationError } from "./errors.js";

/**
 * Reads and validates GitHub App configuration from environment variables.
 * Never logs or exposes private key contents.
 */
export function getGitHubConfig(env = process.env, { readFile = fs.readFileSync } = {}) {
  const rawAppId = (env.GITHUB_APP_ID || "").trim();
  const rawInstallationId = (env.GITHUB_INSTALLATION_ID || "").trim();
  const privateKeyPath = (env.GITHUB_PRIVATE_KEY_PATH || "").trim();
  const defaultOwner = (env.GITHUB_OWNER || "").trim() || null;
  const defaultRepo = (env.GITHUB_REPO || "").trim() || null;

  if (!rawAppId || !/^[1-9]\d*$/.test(rawAppId)) {
    throw new ConfigurationError(
      "Missing or invalid environment variable: GITHUB_APP_ID",
      "INVALID_GITHUB_APP_ID"
    );
  }

  if (!rawInstallationId || !/^[1-9]\d*$/.test(rawInstallationId)) {
    throw new ConfigurationError(
      "Missing or invalid environment variable: GITHUB_INSTALLATION_ID",
      "INVALID_GITHUB_INSTALLATION_ID"
    );
  }

  if (!privateKeyPath) {
    throw new ConfigurationError(
      "Missing required environment variable: GITHUB_PRIVATE_KEY_PATH",
      "MISSING_GITHUB_PRIVATE_KEY_PATH"
    );
  }

  let privateKey;
  try {
    privateKey = readFile(privateKeyPath, "utf8");
  } catch {
    throw new ConfigurationError(
      "Unable to read GitHub private key file at GITHUB_PRIVATE_KEY_PATH",
      "INVALID_GITHUB_PRIVATE_KEY"
    );
  }

  if (!privateKey || !privateKey.trim()) {
    throw new ConfigurationError(
      "GitHub private key file is empty",
      "INVALID_GITHUB_PRIVATE_KEY"
    );
  }

  return {
    appId: rawAppId,
    installationId: Number(rawInstallationId),
    privateKey,
    defaultOwner,
    defaultRepo,
  };
}
