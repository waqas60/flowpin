import { Router } from "express";
import { createConnectionsController } from "../controllers/connections.controller.js";
import { createGitHubController } from "../controllers/github.controller.js";
import { validateQuery } from "../middlewares/validate.middleware.js";
import type { ConnectionsService } from "../services/connections.service.js";
import type { GitHubService } from "../services/github.service.js";
import { githubInstallCallbackQuerySchema } from "../validators/connections.validator.js";
import { optionalRepoQuerySchema } from "../validators/github.validator.js";

export function createGitHubRouter(
  service: GitHubService,
  connectionsService?: ConnectionsService
): Router {
  const router = Router();
  const controller = createGitHubController(service);

  if (connectionsService) {
    const connController = createConnectionsController(connectionsService);
    router.get("/status", connController.githubStatus);
    router.post("/install", connController.startGitHubAppInstall);
    router.get(
      "/install/callback",
      validateQuery(githubInstallCallbackQuerySchema),
      connController.githubAppInstallCallback
    );
    router.post("/disconnect", connController.disconnectGitHub);
  }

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
