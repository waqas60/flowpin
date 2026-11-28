import { Router } from "express";
import { createGitHubController } from "../controllers/github.controller.js";
import { validateOptionalRepoQuery } from "../middlewares/validate.middleware.js";

/**
 * Creates the Express router for `/api/integrations/github` endpoints.
 */
export function createGitHubRouter(service) {
  const router = Router();
  const controller = createGitHubController(service);

  router.get("/repository", validateOptionalRepoQuery, controller.getRepository);
  router.get("/branches", validateOptionalRepoQuery, controller.listBranches);

  return router;
}
