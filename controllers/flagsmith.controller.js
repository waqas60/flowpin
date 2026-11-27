import { flagsmithService as defaultFlagsmithService } from "../services/flagsmith.service.js";

/**
 * Creates Express controller handlers for Flagsmith integration routes.
 */
export function createFlagsmithController(service = defaultFlagsmithService) {
  async function getFlags(req, res, next) {
    try {
      const overview = await service.getFlagsmithOverview();
      res.status(200).json({
        success: true,
        data: overview,
      });
    } catch (error) {
      next(error);
    }
  }

  return {
    getFlags,
  };
}
