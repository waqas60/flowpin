import { Router } from "express";
import { createWorkflowController } from "../controllers/workflow.controller.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../middlewares/validate.middleware.js";
import type { WorkflowService } from "../services/workflow.service.js";
import { optionalRepoQuerySchema } from "../validators/github.validator.js";
import {
  listWorkflowQuerySchema,
  startWorkflowSnapshotBodySchema,
  updateWorkflowStatusBodySchema,
  uuidParamSchema,
} from "../validators/workflow.validator.js";

export function createWorkflowRouter(service: WorkflowService): Router {
  const router = Router();
  const controller = createWorkflowController(service);

  router.get(
    "/context",
    validateQuery(optionalRepoQuerySchema),
    controller.getContext
  );
  router.get("/", validateQuery(listWorkflowQuerySchema), controller.listWorkflows);
  router.get(
    "/snapshots",
    validateQuery(listWorkflowQuerySchema),
    controller.listSnapshots
  );
  router.post(
    "/snapshots",
    validateBody(startWorkflowSnapshotBodySchema),
    controller.startSnapshot
  );
  router.get(
    "/snapshots/:snapshotId",
    validateParams(uuidParamSchema("snapshotId")),
    controller.getSnapshot
  );
  router.patch(
    "/snapshots/:snapshotId/status",
    validateParams(uuidParamSchema("snapshotId")),
    validateBody(updateWorkflowStatusBodySchema),
    controller.updateSnapshotStatus
  );
  router.patch(
    "/snapshots/:snapshotId/complete",
    validateParams(uuidParamSchema("snapshotId")),
    controller.completeSnapshot
  );

  return router;
}
