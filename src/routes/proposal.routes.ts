import { Router } from "express";
import { createProposalController } from "../controllers/proposal.controller.js";
import { validateBody } from "../middlewares/validate.middleware.js";
import type { AiProposalService } from "../services/ai.service.js";
import type { PrService } from "../services/pr.service.js";
import { createProposalBodySchema } from "../validators/proposal.validator.js";

export function createProposalRouter(
  aiProposalService: AiProposalService,
  prService: PrService
): Router {
  const router = Router();
  const controller = createProposalController(aiProposalService, prService);

  router.post(
    "/",
    validateBody(createProposalBodySchema),
    controller.createProposal
  );
  router.get("/", controller.listProposals);
  router.get("/:id", controller.getProposal);
  router.post("/:id/approve", controller.approveProposal);
  router.post("/:id/reject", controller.rejectProposal);
  router.post("/:id/regenerate", controller.regenerateProposal);

  return router;
}
