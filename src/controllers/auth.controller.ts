import type { NextFunction, Request, Response } from "express";
import {
  parseCookies,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequest,
} from "../middlewares/auth.middleware.js";
import type { AuthService } from "../services/auth.service.js";
import { logger } from "../utils/logger.js";

function cookieOptions(expiresAt?: Date) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd || process.env.COOKIE_SECURE === "true",
    path: "/",
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export function createAuthController(authService: AuthService) {
  return {
    async register(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const result = await authService.register(
          req.body as { email: string; name: string; password: string }
        );
        res.cookie(
          SESSION_COOKIE_NAME,
          result.sessionToken,
          cookieOptions(result.expiresAt)
        );
        logger.info("auth.register", { userId: result.user.id });
        res.status(201).json({ success: true, data: { user: result.user } });
      } catch (error) {
        next(error);
      }
    },

    async login(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await authService.login(
          req.body as { email: string; password: string }
        );
        res.cookie(
          SESSION_COOKIE_NAME,
          result.sessionToken,
          cookieOptions(result.expiresAt)
        );
        logger.info("auth.login", { userId: result.user.id });
        res.status(200).json({ success: true, data: { user: result.user } });
      } catch (error) {
        next(error);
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
        res.clearCookie(SESSION_COOKIE_NAME, cookieOptions());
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
  };
}
