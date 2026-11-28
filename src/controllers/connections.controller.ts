import type { NextFunction, Response } from "express";
import {
  OAUTH_STATE_COOKIE_NAME,
  parseCookies,
  type AuthenticatedRequest,
} from "../middlewares/auth.middleware.js";
import type { ConnectionsService } from "../services/connections.service.js";
import { UnauthorizedError } from "../utils/errors.js";

function oauthCookieOptions() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd || process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 10 * 60_000,
  };
}

export function createConnectionsController(service: ConnectionsService) {
  return {
    async githubStatus(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const status = await service.getGitHubStatus(req.user!.id);
        res.status(200).json({ success: true, data: status });
      } catch (error) {
        next(error);
      }
    },

    async startGitHubConnect(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const result = service.startGitHubOAuth(req.user!.id);
        res.cookie(
          OAUTH_STATE_COOKIE_NAME,
          result.stateCookiePayload,
          oauthCookieOptions()
        );
        res.status(200).json({
          success: true,
          data: { authorizationUrl: result.authorizationUrl },
        });
      } catch (error) {
        next(error);
      }
    },

    async githubCallback(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = req.user?.id;
        if (!userId) {
          throw new UnauthorizedError(
            "Authentication required to complete GitHub connection",
            "AUTHENTICATION_REQUIRED"
          );
        }
        const cookies = parseCookies(req.headers.cookie);
        const { frontendUrl } = await service.completeGitHubOAuth({
          userId,
          code: String(req.query.code),
          state: String(req.query.state),
          cookiePayload: cookies[OAUTH_STATE_COOKIE_NAME],
        });
        res.clearCookie(OAUTH_STATE_COOKIE_NAME, oauthCookieOptions());
        res.redirect(302, `${frontendUrl}/?github=connected`);
      } catch (error) {
        next(error);
      }
    },

    async disconnectGitHub(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await service.disconnectGitHub(req.user!.id);
        res.status(200).json({
          success: true,
          data: { connected: false, status: "DISCONNECTED" },
        });
      } catch (error) {
        next(error);
      }
    },

    async flagsmithStatus(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const status = await service.getFlagsmithStatus(req.user!.id);
        res.status(200).json({ success: true, data: status });
      } catch (error) {
        next(error);
      }
    },

    async connectFlagsmith(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const body = req.body as {
          apiUrl: string;
          apiToken: string;
          projectId: number;
        };
        const status = await service.connectFlagsmith({
          userId: req.user!.id,
          apiUrl: body.apiUrl,
          apiToken: body.apiToken,
          projectId: body.projectId,
        });
        res.status(200).json({ success: true, data: status });
      } catch (error) {
        next(error);
      }
    },

    async disconnectFlagsmith(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await service.disconnectFlagsmith(req.user!.id);
        res.status(200).json({
          success: true,
          data: { connected: false, status: "DISCONNECTED" },
        });
      } catch (error) {
        next(error);
      }
    },
  };
}
