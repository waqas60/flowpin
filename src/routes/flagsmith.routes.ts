import { Router } from "express";
import { createConnectionsController } from "../controllers/connections.controller.js";
import { createFlagsmithController } from "../controllers/flagsmith.controller.js";
import {
  validateBody,
  validateParams,
} from "../middlewares/validate.middleware.js";
import type { ConnectionsService } from "../services/connections.service.js";
import type { FlagsmithService } from "../services/flagsmith.service.js";
import { connectFlagsmithSchema } from "../validators/connections.validator.js";
import {
  createFeatureBodySchema,
  positiveIntIdParamSchema,
  updateFeatureBodySchema,
  updateFeatureStateBodySchema,
} from "../validators/flagsmith.validator.js";

export function createFlagsmithRouter(
  service: FlagsmithService,
  connectionsService?: ConnectionsService
): Router {
  const router = Router();
  const controller = createFlagsmithController(service);

  if (connectionsService) {
    const connController = createConnectionsController(connectionsService);
    router.get("/status", connController.flagsmithStatus);
    router.post(
      "/connect",
      validateBody(connectFlagsmithSchema),
      connController.connectFlagsmith
    );
    router.post("/disconnect", connController.disconnectFlagsmith);
  }

  router.get("/flags", controller.getFlags);
  router.post("/flags", validateBody(createFeatureBodySchema), controller.createFlag);
  router.get(
    "/flags/:featureId",
    validateParams(positiveIntIdParamSchema("featureId")),
    controller.getFlagById
  );
  router.patch(
    "/flags/:featureId",
    validateParams(positiveIntIdParamSchema("featureId")),
    validateBody(updateFeatureBodySchema),
    controller.updateFlag
  );
  router.get(
    "/environments/:environmentId/flags",
    validateParams(positiveIntIdParamSchema("environmentId")),
    controller.getEnvironmentFlagStates
  );
  router.patch(
    "/environments/:environmentId/flags/:featureId/state",
    validateParams(
      positiveIntIdParamSchema("environmentId").merge(
        positiveIntIdParamSchema("featureId")
      )
    ),
    validateBody(updateFeatureStateBodySchema),
    controller.updateEnvironmentFlagState
  );

  return router;
}
