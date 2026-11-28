import type { NextFunction, Request, Response } from "express";
import type { RequestWithRawBody } from "../app.js";
import type { WebhookService } from "../services/webhook.service.js";
import { ValidationError } from "../utils/errors.js";

export function createWebhookController(service: WebhookService) {
  return {
    async handleGitHubWebhook(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        if (
          req.body === null ||
          typeof req.body !== "object" ||
          Array.isArray(req.body)
        ) {
          throw new ValidationError(
            "Webhook request body must be a JSON object",
            "INVALID_BODY"
          );
        }

        const result = await service.processGitHubWebhook({
          deliveryId: req.header("x-github-delivery"),
          event: req.header("x-github-event"),
          signatureHeader: req.header("x-hub-signature-256"),
          rawBody: (req as RequestWithRawBody).rawBody,
          payload: req.body as Record<string, unknown>,
        });

        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    async listDeliveries(
      _req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const deliveries = await service.listRecentDeliveries(25);
        res.status(200).json({ success: true, data: deliveries });
      } catch (error) {
        next(error);
      }
    },
  };
}
