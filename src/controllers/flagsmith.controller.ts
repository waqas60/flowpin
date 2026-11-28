import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import type { FlagsmithService } from "../services/flagsmith.service.js";
import type {
  CreateFeatureInput,
  UpdateFeatureInput,
  UpdateFeatureStateInput,
} from "../types/flagsmith.js";

export function createFlagsmithController(service: FlagsmithService) {
  async function resolveService(req: AuthenticatedRequest): Promise<FlagsmithService> {
    if (req.user?.id && service.forUser) {
      return service.forUser(req.user.id);
    }
    return service;
  }

  return {
    async getFlags(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const active = await resolveService(req);
        const overview = await active.getFlagsmithOverview();
        res.status(200).json({ success: true, data: overview });
      } catch (error) {
        next(error);
      }
    },

    async getFlagById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const active = await resolveService(req);
        const feature = await active.getFeature(String(req.params.featureId));
        res.status(200).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async createFlag(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const active = await resolveService(req);
        const feature = await active.createFeature(req.body as CreateFeatureInput);
        res.status(201).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async updateFlag(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const active = await resolveService(req);
        const feature = await active.updateFeature(
          String(req.params.featureId),
          req.body as UpdateFeatureInput
        );
        res.status(200).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async getEnvironmentFlagStates(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const active = await resolveService(req);
        const states = await active.getEnvironmentFeatureStates(
          Number(req.params.environmentId)
        );
        res.status(200).json({ success: true, data: states });
      } catch (error) {
        next(error);
      }
    },

    async updateEnvironmentFlagState(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const active = await resolveService(req);
        const state = await active.setEnvironmentFeatureState(
          Number(req.params.environmentId),
          Number(req.params.featureId),
          req.body as UpdateFeatureStateInput
        );
        res.status(200).json({ success: true, data: state });
      } catch (error) {
        next(error);
      }
    },
  };
}
