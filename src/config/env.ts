import fs from "node:fs";
import { z } from "zod";
import { ConfigurationError } from "../utils/errors.js";

const serverEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CORS_ORIGIN: z.string().trim().optional(),
});

const databaseEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: DATABASE_URL")
    .refine(
      (val) => val.startsWith("postgresql://") || val.startsWith("postgres://"),
      "DATABASE_URL must start with postgresql:// or postgres://"
    ),
});

const flagsmithEnvSchema = z.object({
  FLAGSMITH_API_URL: z
    .string()
    .trim()
    .default("https://api.flagsmith.com")
    .refine((val) => {
      try {
        new URL(val);
        return true;
      } catch {
        return false;
      }
    }, "FLAGSMITH_API_URL must be a valid URL"),
  FLAGSMITH_API_TOKEN: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: FLAGSMITH_API_TOKEN"),
  FLAGSMITH_PROJECT_ID: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: FLAGSMITH_PROJECT_ID"),
});

const githubEnvSchema = z.object({
  GITHUB_APP_ID: z
    .string()
    .trim()
    .regex(/^[1-9]\d*$/, "Missing or invalid environment variable: GITHUB_APP_ID"),
  GITHUB_INSTALLATION_ID: z
    .string()
    .trim()
    .regex(/^[1-9]\d*$/, "Missing or invalid environment variable: GITHUB_INSTALLATION_ID"),
  GITHUB_PRIVATE_KEY: z.string().trim().optional(),
  GITHUB_PRIVATE_KEY_PATH: z.string().trim().optional(),
  GITHUB_OWNER: z.string().trim().optional(),
  GITHUB_REPO: z.string().trim().optional(),
});

const webhookEnvSchema = z.object({
  GITHUB_WEBHOOK_SECRET: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: GITHUB_WEBHOOK_SECRET"),
});

export interface ServerConfig {
  port: number;
  nodeEnv: "development" | "test" | "production";
  corsOrigin: string | string[] | true;
}

export interface DatabaseConfig {
  databaseUrl: string;
}

export interface FlagsmithConfig {
  baseUrl: string;
  apiToken: string;
  projectId: string;
  timeoutMs: number;
}

export interface GitHubConfig {
  appId: string;
  installationId: number;
  privateKey: string;
  defaultOwner: string | null;
  defaultRepo: string | null;
}

function formatZodIssue(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join("; ");
}

export function getServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = serverEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigurationError(formatZodIssue(parsed.error), "INVALID_SERVER_CONFIG");
  }

  const rawOrigin = parsed.data.CORS_ORIGIN;
  let corsOrigin: string | string[] | true = true;
  if (rawOrigin && rawOrigin !== "*") {
    const list = rawOrigin
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    corsOrigin = list.length === 1 ? list[0] : list;
  }

  return {
    port: parsed.data.PORT,
    nodeEnv: parsed.data.NODE_ENV,
    corsOrigin,
  };
}

export function getDatabaseConfig(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const parsed = databaseEnvSchema.safeParse({
    DATABASE_URL: env.DATABASE_URL ?? "",
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const code = first?.message.includes("Missing")
      ? "MISSING_DATABASE_URL"
      : "INVALID_DATABASE_URL";
    throw new ConfigurationError(first?.message ?? "Invalid DATABASE_URL", code);
  }
  return { databaseUrl: parsed.data.DATABASE_URL };
}

export function getFlagsmithConfig(env: NodeJS.ProcessEnv = process.env): FlagsmithConfig {
  const parsed = flagsmithEnvSchema.safeParse({
    FLAGSMITH_API_URL: env.FLAGSMITH_API_URL || "https://api.flagsmith.com",
    FLAGSMITH_API_TOKEN: env.FLAGSMITH_API_TOKEN ?? "",
    FLAGSMITH_PROJECT_ID: env.FLAGSMITH_PROJECT_ID ?? "",
  });

  if (!parsed.success) {
    const message = formatZodIssue(parsed.error);
    const code = message.includes("FLAGSMITH_API_TOKEN")
      ? "MISSING_FLAGSMITH_TOKEN"
      : message.includes("FLAGSMITH_PROJECT_ID")
        ? "MISSING_FLAGSMITH_PROJECT_ID"
        : "INVALID_FLAGSMITH_URL";
    throw new ConfigurationError(message, code);
  }

  return {
    baseUrl: new URL(parsed.data.FLAGSMITH_API_URL).toString().replace(/\/+$/, ""),
    apiToken: parsed.data.FLAGSMITH_API_TOKEN,
    projectId: parsed.data.FLAGSMITH_PROJECT_ID,
    timeoutMs: 10000,
  };
}

export function getGitHubConfig(
  env: NodeJS.ProcessEnv = process.env,
  readFile: (path: string, encoding: BufferEncoding) => string = fs.readFileSync
): GitHubConfig {
  const parsed = githubEnvSchema.safeParse({
    GITHUB_APP_ID: env.GITHUB_APP_ID ?? "",
    GITHUB_INSTALLATION_ID: env.GITHUB_INSTALLATION_ID ?? "",
    GITHUB_PRIVATE_KEY: env.GITHUB_PRIVATE_KEY,
    GITHUB_PRIVATE_KEY_PATH: env.GITHUB_PRIVATE_KEY_PATH,
    GITHUB_OWNER: env.GITHUB_OWNER,
    GITHUB_REPO: env.GITHUB_REPO,
  });
  if (!parsed.success) {
    const message = formatZodIssue(parsed.error);
    const code = message.includes("GITHUB_APP_ID")
      ? "INVALID_GITHUB_APP_ID"
      : "INVALID_GITHUB_INSTALLATION_ID";
    throw new ConfigurationError(message, code);
  }

  let privateKey: string;
  if (parsed.data.GITHUB_PRIVATE_KEY) {
    privateKey = parsed.data.GITHUB_PRIVATE_KEY.replace(/\\n/g, "\n");
  } else if (parsed.data.GITHUB_PRIVATE_KEY_PATH) {
    try {
      privateKey = readFile(parsed.data.GITHUB_PRIVATE_KEY_PATH, "utf8");
    } catch {
      throw new ConfigurationError(
        "Unable to read GitHub private key file at GITHUB_PRIVATE_KEY_PATH",
        "INVALID_GITHUB_PRIVATE_KEY"
      );
    }
  } else {
    throw new ConfigurationError(
      "Missing required environment variable: GITHUB_PRIVATE_KEY or GITHUB_PRIVATE_KEY_PATH",
      "MISSING_GITHUB_PRIVATE_KEY_PATH"
    );
  }

  if (!privateKey.trim()) {
    throw new ConfigurationError(
      "GitHub private key file is empty",
      "INVALID_GITHUB_PRIVATE_KEY"
    );
  }

  return {
    appId: parsed.data.GITHUB_APP_ID,
    installationId: Number(parsed.data.GITHUB_INSTALLATION_ID),
    privateKey,
    defaultOwner: parsed.data.GITHUB_OWNER || null,
    defaultRepo: parsed.data.GITHUB_REPO || null,
  };
}

export function getGitHubWebhookSecret(env: NodeJS.ProcessEnv = process.env): string {
  const parsed = webhookEnvSchema.safeParse({
    GITHUB_WEBHOOK_SECRET: env.GITHUB_WEBHOOK_SECRET ?? "",
  });
  if (!parsed.success) {
    throw new ConfigurationError(
      "Missing required environment variable: GITHUB_WEBHOOK_SECRET",
      "MISSING_GITHUB_WEBHOOK_SECRET"
    );
  }
  return parsed.data.GITHUB_WEBHOOK_SECRET;
}

export interface GitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  frontendUrl: string;
  appBaseUrl: string;
}

const githubOAuthEnvSchema = z.object({
  GITHUB_OAUTH_CLIENT_ID: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: GITHUB_OAUTH_CLIENT_ID"),
  GITHUB_OAUTH_CLIENT_SECRET: z
    .string()
    .trim()
    .min(1, "Missing required environment variable: GITHUB_OAUTH_CLIENT_SECRET"),
  GITHUB_OAUTH_CALLBACK_URL: z
    .string()
    .trim()
    .url("GITHUB_OAUTH_CALLBACK_URL must be a valid URL")
    .default("http://localhost:3000/api/auth/github/callback"),
  APP_BASE_URL: z
    .string()
    .trim()
    .url("APP_BASE_URL must be a valid URL")
    .default("http://localhost:3000"),
  FRONTEND_URL: z
    .string()
    .trim()
    .url("FRONTEND_URL must be a valid URL")
    .default("http://localhost:5173"),
});

export function getGitHubOAuthConfig(
  env: NodeJS.ProcessEnv = process.env
): GitHubOAuthConfig {
  const appBaseUrl = (env.APP_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
  const parsed = githubOAuthEnvSchema.safeParse({
    GITHUB_OAUTH_CLIENT_ID: env.GITHUB_OAUTH_CLIENT_ID ?? env.GITHUB_CLIENT_ID ?? "",
    GITHUB_OAUTH_CLIENT_SECRET:
      env.GITHUB_OAUTH_CLIENT_SECRET ?? env.GITHUB_CLIENT_SECRET ?? "",
    GITHUB_OAUTH_CALLBACK_URL:
      env.GITHUB_OAUTH_CALLBACK_URL || `${appBaseUrl}/api/auth/github/callback`,
    APP_BASE_URL: appBaseUrl,
    FRONTEND_URL: env.FRONTEND_URL || "http://localhost:5173",
  });
  if (!parsed.success) {
    throw new ConfigurationError(
      formatZodIssue(parsed.error),
      "GITHUB_OAUTH_NOT_CONFIGURED"
    );
  }
  return {
    clientId: parsed.data.GITHUB_OAUTH_CLIENT_ID,
    clientSecret: parsed.data.GITHUB_OAUTH_CLIENT_SECRET,
    callbackUrl: parsed.data.GITHUB_OAUTH_CALLBACK_URL,
    appBaseUrl: parsed.data.APP_BASE_URL.replace(/\/+$/, ""),
    frontendUrl: parsed.data.FRONTEND_URL.replace(/\/+$/, ""),
  };
}

export function isDemoMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.DEMO_MODE || "").trim().toLowerCase() === "true";
}

export function isRunTargetTestsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.RUN_TARGET_TESTS || "").trim().toLowerCase() === "true";
}

export interface AiConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
}

export function getAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!apiKey) {
    throw new ConfigurationError(
      "Missing required environment variable: GROQ_API_KEY",
      "MISSING_GROQ_API_KEY"
    );
  }
  const model = (env.AI_MODEL || "llama-3.3-70b-versatile").trim();
  const timeoutMs = Number(env.AI_TIMEOUT_MS || 45_000);
  const maxTokens = Number(env.AI_MAX_TOKENS || 2048);
  return {
    apiKey,
    model,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 45_000,
    maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : 2048,
  };
}
