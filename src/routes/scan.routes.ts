import { Router } from "express";
import { createScanController } from "../controllers/scan.controller.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../middlewares/validate.middleware.js";
import type { ScannerService } from "../services/scanner.service.js";
import {
  createScanBodySchema,
  listScansQuerySchema,
} from "../validators/scan.validator.js";
import { uuidParamSchema } from "../validators/workflow.validator.js";

export function createScanRouter(service: ScannerService): Router {
  const router = Router();
  const controller = createScanController(service);

  router.get("/", validateQuery(listScansQuerySchema), controller.listScans);
  router.post("/", validateBody(createScanBodySchema), controller.runScan);
  router.get(
    "/:scanId",
    validateParams(uuidParamSchema("scanId")),
    controller.getScan
  );
  router.get(
    "/:scanId/impact",
    validateParams(uuidParamSchema("scanId")),
    controller.getScanImpact
  );

  return router;
}
