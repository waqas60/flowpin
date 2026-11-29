import crypto from "node:crypto";
import { getGitHubOAuthConfig } from "../config/env.js";
import type { AuthRepository } from "../repositories/auth.repository.js";
import {
  generatePkcePair,
  generateSessionToken,
  hashSessionToken,
} from "../utils/crypto.js";
import { GitHubApiError, UnauthorizedError } from "../utils/errors.js";

export interface AuthenticatedUser {
  id: string;
  githubId: number;
  githubUsername: string;
  githubDisplayName: string | null;
  githubAvatarUrl: string | null;
  email: string | null;
  onboardingCompleted: boolean;
}

export interface GitHubOAuthStartResult {
  authorizationUrl: string;
  stateCookiePayload: string;
  frontendUrl: string;
}

export interface AuthResult {
  user: AuthenticatedUser;
  sessionToken: string;
  expiresAt: Date;
  frontendUrl: string;
}

export interface AuthService {
  startGitHubOAuth(): GitHubOAuthStartResult;
  completeGitHubOAuth(input: {
    code: string;
    state: string;
    cookiePayload: string | undefined;
    previousSessionToken?: string | undefined;
  }): Promise<AuthResult>;
  logout(sessionToken: string | undefined): Promise<void>;
  authenticateSession(
    sessionToken: string | undefined
  ): Promise<AuthenticatedUser | null>;
  completeOnboarding(userId: string): Promise<AuthenticatedUser>;
}

const DEFAULT_SESSION_TTL_HOURS = 24 * 7;
const OAUTH_STATE_TTL_MS = 10 * 60_000;

function toAuthenticatedUser(user: {
  id: string;
  githubId: number;
  githubUsername: string;
  githubDisplayName: string | null;
  githubAvatarUrl: string | null;
  email: string | null;
  onboardingCompleted: boolean;
}): AuthenticatedUser {
  return {
    id: user.id,
    githubId: user.githubId,
    githubUsername: user.githubUsername,
    githubDisplayName: user.githubDisplayName,
    githubAvatarUrl: user.githubAvatarUrl,
    email: user.email,
    onboardingCompleted: user.onboardingCompleted,
  };
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createAuthService({
  authRepository,
  fetchFn = fetch,
  sessionTtlHours = DEFAULT_SESSION_TTL_HOURS,
}: {
  authRepository: AuthRepository;
  fetchFn?: typeof fetch;
  sessionTtlHours?: number;
}): AuthService {
  // Replay protection for single-use OAuth states within the 10-minute window
  const consumedStates = new Map<string, number>();

  function pruneConsumedStates(now: number): void {
    for (const [key, expiresAt] of consumedStates.entries()) {
      if (expiresAt <= now) {
        consumedStates.delete(key);
      }
    }
    while (consumedStates.size >= 5000) {
      const oldest = consumedStates.keys().next().value;
      if (!oldest) break;
      consumedStates.delete(oldest);
    }
  }

  return {
    startGitHubOAuth() {
      const oauth = getGitHubOAuthConfig();
      const state = crypto.randomBytes(32).toString("hex");
      const { verifier, challenge } = generatePkcePair();

      const params = new URLSearchParams({
        client_id: oauth.clientId,
        redirect_uri: oauth.callbackUrl,
        scope: "read:user",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });

      const stateCookiePayload = JSON.stringify({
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

    async completeGitHubOAuth({
      code,
      state,
      cookiePayload,
      previousSessionToken,
    }) {
      const oauth = getGitHubOAuthConfig();

      if (!cookiePayload || !state || !code) {
        throw new UnauthorizedError(
          "Missing GitHub OAuth state or authorization code",
          "INVALID_OAUTH_STATE"
        );
      }

      let parsedCookie: { state: string; verifier: string; issuedAt: number };
      try {
        parsedCookie = JSON.parse(cookiePayload) as typeof parsedCookie;
      } catch {
        throw new UnauthorizedError(
          "Invalid GitHub OAuth state cookie",
          "INVALID_OAUTH_STATE"
        );
      }

      const now = Date.now();
      pruneConsumedStates(now);
      const ageMs = now - Number(parsedCookie.issuedAt || 0);
      if (
        !parsedCookie.state ||
        !timingSafeEqualString(parsedCookie.state, state) ||
        ageMs < 0 ||
        ageMs > OAUTH_STATE_TTL_MS ||
        consumedStates.has(state)
      ) {
        throw new UnauthorizedError(
          "GitHub OAuth state validation failed, expired, or already used",
          "INVALID_OAUTH_STATE"
        );
      }

      consumedStates.set(state, now + OAUTH_STATE_TTL_MS);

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

      const userRes = await fetchFn("https://api.github.com/user", {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${tokenData.access_token}`,
          "User-Agent": "FlowPin",
        },
      });

      if (!userRes.ok) {
        throw new GitHubApiError(
          "Failed to retrieve authenticated GitHub profile",
          502,
          "GITHUB_PROFILE_FETCH_FAILED"
        );
      }

      const ghProfile = (await userRes.json()) as {
        id?: number;
        login?: string;
        name?: string | null;
        avatar_url?: string | null;
        email?: string | null;
      };

      if (
        typeof ghProfile.id !== "number" ||
        !Number.isInteger(ghProfile.id) ||
        ghProfile.id <= 0 ||
        !ghProfile.login
      ) {
        throw new GitHubApiError(
          "GitHub returned an incomplete user identity",
          502,
          "GITHUB_INVALID_IDENTITY"
        );
      }

      const user = await authRepository.upsertGitHubUser({
        githubId: ghProfile.id,
        githubUsername: ghProfile.login,
        githubDisplayName: ghProfile.name ?? null,
        githubAvatarUrl: ghProfile.avatar_url ?? null,
        email: ghProfile.email ?? null,
      });

      // Rotate session: invalidate any prior session token to prevent session fixation
      if (previousSessionToken) {
        await authRepository
          .deleteSessionByTokenHash(hashSessionToken(previousSessionToken))
          .catch(() => {});
      }

      const sessionToken = generateSessionToken();
      const tokenHash = hashSessionToken(sessionToken);
      const expiresAt = new Date(Date.now() + sessionTtlHours * 3600 * 1000);

      await authRepository.createSession({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      return {
        user: toAuthenticatedUser(user),
        sessionToken,
        expiresAt,
        frontendUrl: oauth.frontendUrl,
      };
    },

    async logout(sessionToken) {
      if (!sessionToken) return;
      await authRepository.deleteSessionByTokenHash(
        hashSessionToken(sessionToken)
      );
    },

    async authenticateSession(sessionToken) {
      if (!sessionToken) return null;

      const tokenHash = hashSessionToken(sessionToken);
      const session = await authRepository.findSessionByTokenHash(tokenHash);
      if (!session) return null;

      if (session.expiresAt.getTime() <= Date.now()) {
        await authRepository.deleteSessionByTokenHash(tokenHash).catch(() => {});
        return null;
      }

      return toAuthenticatedUser(session.user);
    },

    async completeOnboarding(userId) {
      const updated = await authRepository.markOnboardingComplete(userId);
      return toAuthenticatedUser(updated);
    },
  };
}
