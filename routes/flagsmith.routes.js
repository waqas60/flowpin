import { Router } from "express";
import { createFlagsmithController } from "../controllers/flagsmith.controller.js";
import {
  requireJsonBody,
  validateCreateFeatureBody,
  validateFeatureStateBody,
  validatePositiveIntParam,
  validateUpdateFeatureBody,
} from "../middlewares/validate.middleware.js";

/**
 * Creates the Express router for `/api/integrations/flagsmith` endpoints.
 */
export function createFlagsmithRouter(service) {
  const router = Router();
  const controller = createFlagsmithController(service);

  router.get("/flags", controller.getFlags);
  router.post(
    "/flags",
    requireJsonBody,
    validateCreateFeatureBody,
    controller.createFlag
  );
  router.get(
    "/flags/:featureId",
    validatePositiveIntParam("featureId"),
    controller.getFlagById
  );
  router.patch(
    "/flags/:featureId",
    validatePositiveIntParam("featureId"),
    requireJsonBody,
    validateUpdateFeatureBody,
    controller.updateFlag
  );
  router.get(
    "/environments/:environmentId/flags",
    validatePositiveIntParam("environmentId"),
    controller.getEnvironmentFlagStates
  );
  router.patch(
    "/environments/:environmentId/flags/:featureId/state",
    validatePositiveIntParam("environmentId"),
    validatePositiveIntParam("featureId"),
    requireJsonBody,
    validateFeatureStateBody,
    controller.updateEnvironmentFlagState
  );

  return router;
}
