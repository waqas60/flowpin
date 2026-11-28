import { flagsmithService as defaultFlagsmithService } from "../services/flagsmith.service.js";

/**
 * Creates Express controller handlers for Flagsmith integration routes.
 */
export function createFlagsmithController(service = defaultFlagsmithService) {
  async function getFlags(req, res, next) {
    try {
      const overview = await service.getFlagsmithOverview();
      res.status(200).json({ success: true, data: overview });
    } catch (error) {
      next(error);
    }
  }

  async function getFlagById(req, res, next) {
    try {
      const feature = await service.getFeature(req.params.featureId);
      res.status(200).json({ success: true, data: feature });
    } catch (error) {
      next(error);
    }
  }

  async function createFlag(req, res, next) {
    try {
      const feature = await service.createFeature(req.body);
      res.status(201).json({ success: true, data: feature });
    } catch (error) {
      next(error);
    }
  }

  async function updateFlag(req, res, next) {
    try {
      const feature = await service.updateFeature(req.params.featureId, req.body);
      res.status(200).json({ success: true, data: feature });
    } catch (error) {
      next(error);
    }
  }

  async function getEnvironmentFlagStates(req, res, next) {
    try {
      const states = await service.getEnvironmentFeatureStates(
        req.params.environmentId
      );
      res.status(200).json({ success: true, data: states });
    } catch (error) {
      next(error);
    }
  }

  async function updateEnvironmentFlagState(req, res, next) {
    try {
      const state = await service.setEnvironmentFeatureState(
        req.params.environmentId,
        req.params.featureId,
        req.body
      );
      res.status(200).json({ success: true, data: state });
    } catch (error) {
      next(error);
    }
  }

  return {
    getFlags,
    getFlagById,
    createFlag,
    updateFlag,
    getEnvironmentFlagStates,
    updateEnvironmentFlagState,
  };
}
