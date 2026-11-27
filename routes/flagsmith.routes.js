import { Router } from "express";
import { createFlagsmithController } from "../controllers/flagsmith.controller.js";

/**
 * Creates the Express router for `/api/integrations/flagsmith` endpoints.
 */
export function createFlagsmithRouter(service) {
  const router = Router();
  const controller = createFlagsmithController(service);

  router.get("/flags", controller.getFlags);

  return router;
}
