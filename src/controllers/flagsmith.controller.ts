import type { NextFunction, Request, Response } from "express";
import type { FlagsmithService } from "../services/flagsmith.service.js";
import type {
  CreateFeatureInput,
  UpdateFeatureInput,
  UpdateFeatureStateInput,
} from "../types/flagsmith.js";

export function createFlagsmithController(service: FlagsmithService) {
  return {
    async getFlags(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const overview = await service.getFlagsmithOverview();
        res.status(200).json({ success: true, data: overview });
      } catch (error) {
        next(error);
      }
    },

    async getFlagById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const feature = await service.getFeature(String(req.params.featureId));
        res.status(200).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async createFlag(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const feature = await service.createFeature(req.body as CreateFeatureInput);
        res.status(201).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async updateFlag(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const feature = await service.updateFeature(
          String(req.params.featureId),
          req.body as UpdateFeatureInput
        );
        res.status(200).json({ success: true, data: feature });
      } catch (error) {
        next(error);
      }
    },

    async getEnvironmentFlagStates(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const states = await service.getEnvironmentFeatureStates(
          Number(req.params.environmentId)
        );
        res.status(200).json({ success: true, data: states });
      } catch (error) {
        next(error);
      }
    },

    async updateEnvironmentFlagState(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const state = await service.setEnvironmentFeatureState(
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
