import { Router, type RequestHandler } from "express";
import { createWebhookController } from "../controllers/webhook.controller.js";
import type { WebhookService } from "../services/webhook.service.js";

export function createWebhookRouter(
  service: WebhookService,
  requireAuth?: RequestHandler
): Router {
  const router = Router();
  const controller = createWebhookController(service);

  router.post("/github", controller.handleGitHubWebhook);
  if (requireAuth) {
    router.get("/github/deliveries", requireAuth, controller.listDeliveries);
  } else {
    router.get("/github/deliveries", controller.listDeliveries);
  }

  return router;
}
