import { Router } from "express";
import { createGitHubController } from "../controllers/github.controller.js";
import { validateQuery } from "../middlewares/validate.middleware.js";
import type { GitHubService } from "../services/github.service.js";
import { optionalRepoQuerySchema } from "../validators/github.validator.js";

export function createGitHubRouter(service: GitHubService): Router {
  const router = Router();
  const controller = createGitHubController(service);

  router.get("/installations/repositories", controller.listInstallations);
  router.get(
    "/repository",
    validateQuery(optionalRepoQuerySchema),
    controller.getRepository
  );
  router.get(
    "/branches",
    validateQuery(optionalRepoQuerySchema),
    controller.listBranches
  );

  return router;
}
