import { Router } from "express";
import { createWorkflowController } from "../controllers/workflow.controller.js";
import {
  requireJsonBody,
  validateOptionalRepoQuery,
  validateUuidParam,
  validateWorkflowListQuery,
  validateWorkflowSnapshotBody,
  validateWorkflowStatusBody,
} from "../middlewares/validate.middleware.js";

/**
 * Creates the Express router for `/api/workflow` endpoints.
 */
export function createWorkflowRouter(service) {
  const router = Router();
  const controller = createWorkflowController(service);

  router.get("/context", validateOptionalRepoQuery, controller.getContext);
  router.get("/snapshots", validateWorkflowListQuery, controller.listSnapshots);
  router.post(
    "/snapshots",
    requireJsonBody,
    validateWorkflowSnapshotBody,
    controller.startSnapshot
  );
  router.get(
    "/snapshots/:snapshotId",
    validateUuidParam("snapshotId"),
    controller.getSnapshot
  );
  router.patch(
    "/snapshots/:snapshotId/status",
    validateUuidParam("snapshotId"),
    requireJsonBody,
    validateWorkflowStatusBody,
    controller.updateSnapshotStatus
  );
  router.patch(
    "/snapshots/:snapshotId/complete",
    validateUuidParam("snapshotId"),
    controller.completeSnapshot
  );

  return router;
}
