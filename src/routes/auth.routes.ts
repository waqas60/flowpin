import { Router, type RequestHandler } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { createRateLimitMiddleware } from "../middlewares/security.middleware.js";
import { validateBody } from "../middlewares/validate.middleware.js";
import type { AuthService } from "../services/auth.service.js";
import {
  loginBodySchema,
  registerBodySchema,
} from "../validators/auth.validator.js";

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  const controller = createAuthController(authService);
  const authRateLimit = createRateLimitMiddleware({
    windowMs: 15 * 60_000,
    maxRequests: 20,
  });

  router.post(
    "/register",
    authRateLimit,
    validateBody(registerBodySchema),
    controller.register
  );
  router.post(
    "/login",
    authRateLimit,
    validateBody(loginBodySchema),
    controller.login
  );
  router.post("/logout", controller.logout);
  router.get("/me", requireAuth, controller.me);

  return router;
}
