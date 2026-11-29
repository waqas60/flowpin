import { Router, type RequestHandler } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { requireCsrfHeaderMiddleware } from "../middlewares/auth.middleware.js";
import { createRateLimitMiddleware } from "../middlewares/security.middleware.js";
import type { AuthService } from "../services/auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  const controller = createAuthController(authService);
  const authRateLimit = createRateLimitMiddleware({
    windowMs: 15 * 60_000,
    maxRequests: 30,
  });

  router.get("/github", authRateLimit, controller.startGitHubLogin);
  router.get("/github/callback", authRateLimit, controller.handleGitHubCallback);
  router.post("/logout", requireCsrfHeaderMiddleware, controller.logout);
  router.get("/me", requireAuth, controller.me);
  router.post(
    "/onboarding/complete",
    requireAuth,
    requireCsrfHeaderMiddleware,
    controller.completeOnboarding
  );

  return router;
}
