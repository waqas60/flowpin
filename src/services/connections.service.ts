import crypto from "node:crypto";
import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "octokit";
import { getGitHubConfig, getGitHubOAuthConfig } from "../config/env.js";
import { createFlagsmithClient } from "../integrations/flagsmith/flagsmith.client.js";
import type {
  ConnectionsRepository,
  FlagsmithConnectionStatusDto,
  GitHubConnectionStatusDto,
} from "../repositories/connections.repository.js";
import {
  ConfigurationError,
  FlagsmithApiError,
  GitHubApiError,
  UnauthorizedError,
} from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export interface GitHubInstallStartResult {
  installUrl: string;
  stateCookiePayload: string;
  frontendUrl: string;
}

export interface ConnectionsService {
  getGitHubStatus(userId: string): Promise<GitHubConnectionStatusDto>;
  startGitHubAppInstall(userId: string): GitHubInstallStartResult;
  completeGitHubAppInstall(input: {
    userId: string;
    installationId: number;
    state: string;
    cookiePayload: string | undefined;
  }): Promise<{ status: GitHubConnectionStatusDto; frontendUrl: string }>;
  disconnectGitHub(userId: string): Promise<void>;

  getFlagsmithStatus(userId: string): Promise<FlagsmithConnectionStatusDto>;
  connectFlagsmith(input: {
    userId: string;
    apiUrl: string;
    apiToken: string;
    projectId: number;
  }): Promise<FlagsmithConnectionStatusDto>;
  disconnectFlagsmith(userId: string): Promise<void>;
}

export function createConnectionsService({
  connectionsRepository,
}: {
  connectionsRepository: ConnectionsRepository;
}): ConnectionsService {
  return {
    async getGitHubStatus(userId) {
      return connectionsRepository.getGitHubStatus(userId);
    },

    startGitHubAppInstall(userId) {
      const appSlug = (process.env.GITHUB_APP_SLUG ?? "").trim();
      if (!appSlug) {
        throw new ConfigurationError(
          "Missing required environment variable: GITHUB_APP_SLUG",
          "GITHUB_APP_SLUG_MISSING"
        );
      }

      const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
      const state = crypto.randomBytes(24).toString("hex");
      const stateCookiePayload = JSON.stringify({
        userId,
        state,
        issuedAt: Date.now(),
      });

      return {
        installUrl: `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new?state=${state}`,
        stateCookiePayload,
        frontendUrl,
      };
    },

    async completeGitHubAppInstall({
      userId,
      installationId,
      state,
      cookiePayload,
    }) {
      const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
      let resolvedFrontendUrl = frontendUrl;
      try {
        resolvedFrontendUrl = getGitHubOAuthConfig().frontendUrl;
      } catch {
        // Use FRONTEND_URL fallback when OAuth config isn't present
      }

      if (!cookiePayload) {
        throw new UnauthorizedError(
          "Missing GitHub App installation state cookie",
          "INVALID_INSTALL_STATE"
        );
      }

      let parsedCookie: { userId: string; state: string; issuedAt: number };
      try {
        parsedCookie = JSON.parse(cookiePayload) as typeof parsedCookie;
      } catch {
        throw new UnauthorizedError(
          "Invalid GitHub App installation state cookie",
          "INVALID_INSTALL_STATE"
        );
      }

      const ageMs = Date.now() - Number(parsedCookie.issuedAt || 0);
      if (
        parsedCookie.userId !== userId ||
        parsedCookie.state !== state ||
        ageMs < 0 ||
        ageMs > 10 * 60_000
      ) {
        throw new UnauthorizedError(
          "GitHub App installation state validation failed or expired",
          "INVALID_INSTALL_STATE"
        );
      }

      const ghConfig = getGitHubConfig();
      const appOctokit = new Octokit({
        authStrategy: createAppAuth,
        auth: {
          appId: ghConfig.appId,
          privateKey: ghConfig.privateKey,
        },
      });

      let accountLogin = "github-app";
      let accountAvatar: string | null = null;
      let accountId: number | null = null;
      try {
        const instRes = await appOctokit.request(
          "GET /app/installations/{installation_id}",
          { installation_id: installationId }
        );
        const account = (instRes.data as {
          account?: { id?: number; login?: string; avatar_url?: string };
        }).account;
        accountLogin = account?.login ?? accountLogin;
        accountAvatar = account?.avatar_url ?? null;
        accountId = account?.id ?? null;
      } catch {
        throw new GitHubApiError(
          "Unable to verify GitHub App installation",
          404,
          "GITHUB_INSTALLATION_NOT_FOUND"
        );
      }

      const status = await connectionsRepository.upsertGitHubConnection({
        userId,
        installationId,
        githubUserId: accountId,
        githubLogin: accountLogin,
        avatarUrl: accountAvatar,
      });

      logger.info("github.app_installed", {
        userId,
        installationId,
        accountLogin,
      });

      return { status, frontendUrl: resolvedFrontendUrl };
    },

    async disconnectGitHub(userId) {
      await connectionsRepository.deleteGitHubConnection(userId);
      logger.info("github.disconnected", { userId });
    },

    async getFlagsmithStatus(userId) {
      return connectionsRepository.getFlagsmithStatus(userId);
    },

    async connectFlagsmith({ userId, apiUrl, apiToken, projectId }) {
      const normalizedUrl = apiUrl.replace(/\/+$/, "");
      const client = createFlagsmithClient({
        config: {
          baseUrl: normalizedUrl,
          apiToken,
          projectId: String(projectId),
          timeoutMs: 10_000,
        },
      });

      try {
        const project = await client.getProject();
        await client.getEnvironments();

        const status = await connectionsRepository.upsertFlagsmithConnection({
          userId,
          apiUrl: normalizedUrl,
          apiToken,
          projectId,
          projectName: project.name ?? `Project #${projectId}`,
        });

        logger.info("flagsmith.connected", { userId, projectId });
        return status;
      } catch (error) {
        if (error instanceof FlagsmithApiError) {
          throw error;
        }
        throw new FlagsmithApiError(
          "Failed to verify Flagsmith credentials",
          401,
          "FLAGSMITH_INVALID_CREDENTIALS"
        );
      }
    },

    async disconnectFlagsmith(userId) {
      await connectionsRepository.deleteFlagsmithConnection(userId);
      logger.info("flagsmith.disconnected", { userId });
    },
  };
}
