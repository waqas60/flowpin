import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import type { AiProposalService } from "../services/ai.service.js";
import type { PrService } from "../services/pr.service.js";
import { UnauthorizedError } from "../utils/errors.js";

function requireUserId(req: AuthenticatedRequest): string {
  if (!req.user?.id) {
    throw new UnauthorizedError("Authentication required", "AUTHENTICATION_REQUIRED");
  }
  return req.user.id;
}

export function createProposalController(
  aiProposalService: AiProposalService,
  prService: PrService
) {
  return {
    async createProposal(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const { scanId, flagName } = req.body as { scanId: string; flagName: string };
        const result = await aiProposalService.proposeFlagRemoval({
          scanId,
          flagName,
          userId,
        });
        res.status(result.created ? 201 : 200).json({
          success: true,
          data: result.proposal,
          meta: {
            created: result.created,
            contextTruncated: result.contextTruncated,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    async listProposals(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const scanId =
          typeof req.query.scanId === "string" ? req.query.scanId : undefined;
        const flagName =
          typeof req.query.flagName === "string" ? req.query.flagName : undefined;
        const proposals = await aiProposalService.listProposals(userId, {
          scanId,
          flagName,
        });
        res.status(200).json({ success: true, data: proposals });
      } catch (error) {
        next(error);
      }
    },

    async getProposal(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const proposal = await aiProposalService.getProposal(
          String(req.params.id),
          userId
        );
        res.status(200).json({ success: true, data: proposal });
      } catch (error) {
        next(error);
      }
    },

    async approveProposal(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const id = String(req.params.id);
        await aiProposalService.approveProposal(id, userId);
        const withPr = await prService.openCleanupPr(id, userId);
        res.status(200).json({ success: true, data: withPr });
      } catch (error) {
        next(error);
      }
    },

    async rejectProposal(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const proposal = await aiProposalService.rejectProposal(
          String(req.params.id),
          userId
        );
        res.status(200).json({ success: true, data: proposal });
      } catch (error) {
        next(error);
      }
    },

    async regenerateProposal(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userId = requireUserId(req);
        const proposal = await aiProposalService.regenerateProposal(
          String(req.params.id),
          userId
        );
        res.status(200).json({ success: true, data: proposal });
      } catch (error) {
        next(error);
      }
    },
  };
}
