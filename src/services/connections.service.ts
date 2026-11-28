import crypto from "node:crypto";
import { Octokit } from "octokit";
import { getGitHubOAuthConfig } from "../config/env.js";
import { createFlagsmithClient } from "../integrations/flagsmith/flagsmith.client.js";
import type {
  ConnectionsRepository,
  FlagsmithConnectionStatusDto,
  GitHubConnectionStatusDto,
} from "../repositories/connections.repository.js";
import { generatePkcePair } from "../utils/crypto.js";
import {
  FlagsmithApiError,
  GitHubApiError,
  UnauthorizedError,
} from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export interface OAuthStartResult {
  authorizationUrl: string;
  stateCookiePayload: string;
  frontendUrl: string;
}

export interface ConnectionsService {
  getGitHubStatus(userId: string): Promise<GitHubConnectionStatusDto>;
  startGitHubOAuth(userId: string): OAuthStartResult;
  completeGitHubOAuth(input: {
    userId: string;
    code: string;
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
  fetchFn = fetch,
}: {
  connectionsRepository: ConnectionsRepository;
  fetchFn?: typeof fetch;
}): ConnectionsService {
  return {
    async getGitHubStatus(userId) {
      return connectionsRepository.getGitHubStatus(userId);
    },

    startGitHubOAuth(userId) {
      const oauth = getGitHubOAuthConfig();
      const state = crypto.randomBytes(24).toString("hex");
      const { verifier, challenge } = generatePkcePair();

      const params = new URLSearchParams({
        client_id: oauth.clientId,
        redirect_uri: oauth.callbackUrl,
        scope: "repo read:user",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });

      const stateCookiePayload = JSON.stringify({
        userId,
        state,
        verifier,
        issuedAt: Date.now(),
      });

      return {
        authorizationUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
        stateCookiePayload,
        frontendUrl: oauth.frontendUrl,
      };
    },

    async completeGitHubOAuth({ userId, code, state, cookiePayload }) {
      const oauth = getGitHubOAuthConfig();
      if (!cookiePayload) {
        throw new UnauthorizedError(
          "Missing GitHub OAuth state cookie",
          "INVALID_OAUTH_STATE"
        );
      }

      let parsedCookie: {
        userId: string;
        state: string;
        verifier: string;
        issuedAt: number;
      };
      try {
        parsedCookie = JSON.parse(cookiePayload) as typeof parsedCookie;
      } catch {
        throw new UnauthorizedError(
          "Invalid GitHub OAuth state cookie",
          "INVALID_OAUTH_STATE"
        );
      }

      const ageMs = Date.now() - Number(parsedCookie.issuedAt || 0);
      if (
        parsedCookie.userId !== userId ||
        parsedCookie.state !== state ||
        ageMs > 10 * 60_000
      ) {
        throw new UnauthorizedError(
          "GitHub OAuth state validation failed or expired",
          "INVALID_OAUTH_STATE"
        );
      }

      const tokenRes = await fetchFn(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_id: oauth.clientId,
            client_secret: oauth.clientSecret,
            code,
            redirect_uri: oauth.callbackUrl,
            code_verifier: parsedCookie.verifier,
          }),
        }
      );

      if (!tokenRes.ok) {
        throw new GitHubApiError(
          "Failed to exchange GitHub OAuth authorization code",
          502,
          "GITHUB_OAUTH_EXCHANGE_FAILED"
        );
      }

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenData.access_token || tokenData.error) {
        throw new GitHubApiError(
          tokenData.error_description ||
            "GitHub rejected the authorization code",
          401,
          "GITHUB_OAUTH_DENIED"
        );
      }

      const octokit = new Octokit({ auth: tokenData.access_token });
      const userRes = await octokit.request("GET /user");
      const ghUser = userRes.data as {
        id?: number;
        login?: string;
        avatar_url?: string;
      };

      const status = await connectionsRepository.upsertGitHubConnection({
        userId,
        githubUserId: ghUser.id ?? null,
        githubLogin: ghUser.login ?? "github-user",
        avatarUrl: ghUser.avatar_url ?? null,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        tokenExpiresAt: tokenData.expires_in
          ? new Date(Date.now() + tokenData.expires_in * 1000)
          : null,
        scope: tokenData.scope ?? null,
      });

      logger.info("github.connected", {
        userId,
        githubLogin: status.githubLogin,
      });

      return { status, frontendUrl: oauth.frontendUrl };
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
