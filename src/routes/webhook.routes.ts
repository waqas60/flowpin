import { Router } from "express";
import { createWebhookController } from "../controllers/webhook.controller.js";
import type { WebhookService } from "../services/webhook.service.js";

export function createWebhookRouter(service: WebhookService): Router {
  const router = Router();
  const controller = createWebhookController(service);

  router.post("/github", controller.handleGitHubWebhook);
  router.get("/github/deliveries", controller.listDeliveries);

  return router;
}
