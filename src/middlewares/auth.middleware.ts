import type { NextFunction, Request, Response } from "express";
import type {
  AuthenticatedUser,
  AuthService,
} from "../services/auth.service.js";
import { UnauthorizedError } from "../utils/errors.js";

export const SESSION_COOKIE_NAME = "flowpin_session";
export const OAUTH_STATE_COOKIE_NAME = "flowpin_github_oauth";

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function parseCookies(
  cookieHeader: string | undefined
): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const parsed: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();
    try {
      parsed[key] = decodeURIComponent(rawValue);
    } catch {
      parsed[key] = rawValue;
    }
  }
  return parsed;
}

export function createRequireAuthMiddleware(authService: AuthService) {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      const user = await authService.authenticateSession(token);
      if (!user) {
        throw new UnauthorizedError(
          "Authentication required. Please sign in to continue.",
          "AUTHENTICATION_REQUIRED"
        );
      }
      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireCsrfHeaderMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }

  // Require a custom header or JSON content-type on state-changing requests
  // so simple cross-site HTML form submissions cannot forge mutations.
  const csrfHeader = req.get("x-flowpin-csrf") || req.get("x-requested-with");
  const contentType = req.get("content-type") ?? "";
  if (!csrfHeader && !contentType.includes("application/json")) {
    next(
      new UnauthorizedError(
        "Missing CSRF protection header",
        "CSRF_VALIDATION_FAILED"
      )
    );
    return;
  }

  next();
}
