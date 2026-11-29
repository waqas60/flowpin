import type { NextFunction, Request, Response } from "express";
import { getGitHubOAuthConfig } from "../config/env.js";
import {
  OAUTH_STATE_COOKIE_NAME,
  parseCookies,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequest,
} from "../middlewares/auth.middleware.js";
import type { AuthService } from "../services/auth.service.js";
import { logger } from "../utils/logger.js";

function sessionCookieOptions(expiresAt?: Date) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd || process.env.COOKIE_SECURE === "true",
    path: "/",
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

function oauthStateCookieOptions() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd || process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 10 * 60_000,
  };
}

export function createAuthController(authService: AuthService) {
  return {
    startGitHubLogin(
      _req: Request,
      res: Response,
      next: NextFunction
    ): void {
      try {
        const result = authService.startGitHubOAuth();
        res.cookie(
          OAUTH_STATE_COOKIE_NAME,
          result.stateCookiePayload,
          oauthStateCookieOptions()
        );
        res.redirect(302, result.authorizationUrl);
      } catch (error) {
        next(error);
      }
    },

    async handleGitHubCallback(
      req: Request,
      res: Response
    ): Promise<void> {
      const cookies = parseCookies(req.headers.cookie);
      const oauthCookie = cookies[OAUTH_STATE_COOKIE_NAME];
      res.clearCookie(OAUTH_STATE_COOKIE_NAME, oauthStateCookieOptions());

      let frontendUrl = "http://localhost:5173";
      try {
        frontendUrl = getGitHubOAuthConfig().frontendUrl;
      } catch {
        // Fallback when OAuth env is partially mocked in unit tests
      }

      const oauthError = req.query.error as string | undefined;
      if (oauthError) {
        logger.warn("auth.github.denied", { error: oauthError });
        res.redirect(
          302,
          `${frontendUrl}/login?error=${encodeURIComponent("GitHub authorization was cancelled or denied.")}`
        );
        return;
      }

      const code = String(req.query.code ?? "");
      const state = String(req.query.state ?? "");

      try {
        const result = await authService.completeGitHubOAuth({
          code,
          state,
          cookiePayload: oauthCookie,
          previousSessionToken: cookies[SESSION_COOKIE_NAME],
        });

        res.cookie(
          SESSION_COOKIE_NAME,
          result.sessionToken,
          sessionCookieOptions(result.expiresAt)
        );
        logger.info("auth.github.login", {
          userId: result.user.id,
          githubId: result.user.githubId,
        });

        const destination = result.user.onboardingCompleted
          ? `${result.frontendUrl}/`
          : `${result.frontendUrl}/onboarding`;
        res.redirect(302, destination);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "GitHub authentication failed";
        logger.warn("auth.github.callback_failed", { reason: message });
        res.redirect(
          302,
          `${frontendUrl}/login?error=${encodeURIComponent(message)}`
        );
      }
    },

    async logout(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const cookies = parseCookies(req.headers.cookie);
        await authService.logout(cookies[SESSION_COOKIE_NAME]);
        res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions());
        res.status(200).json({ success: true, data: { loggedOut: true } });
      } catch (error) {
        next(error);
      }
    },

    async me(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        res.status(200).json({ success: true, data: { user: req.user } });
      } catch (error) {
        next(error);
      }
    },

    async completeOnboarding(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const user = await authService.completeOnboarding(req.user!.id);
        res.status(200).json({ success: true, data: { user } });
      } catch (error) {
        next(error);
      }
    },
  };
}
