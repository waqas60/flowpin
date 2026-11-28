import cors from "cors";
import express, { type Express, type Request } from "express";
import { checkDatabaseHealth, type DatabaseHealth } from "./config/database.js";
import { getServerConfig } from "./config/env.js";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middlewares/error.middleware.js";
import {
  createRateLimitMiddleware,
  securityHeadersMiddleware,
} from "./middlewares/security.middleware.js";
import { createFlagsmithRepository } from "./repositories/flagsmith.repository.js";
import { createRepositoryRepository } from "./repositories/repository.repository.js";
import { createScanRepository } from "./repositories/scan.repository.js";
import { createWebhookRepository } from "./repositories/webhook.repository.js";
import { createWorkflowRepository } from "./repositories/workflow.repository.js";
import { createFlagsmithRouter } from "./routes/flagsmith.routes.js";
import { createGitHubRouter } from "./routes/github.routes.js";
import { createScanRouter } from "./routes/scan.routes.js";
import { createWebhookRouter } from "./routes/webhook.routes.js";
import { createWorkflowRouter } from "./routes/workflow.routes.js";
import {
  createFlagsmithService,
  type FlagsmithService,
} from "./services/flagsmith.service.js";
import {
  createGitHubService,
  type GitHubService,
} from "./services/github.service.js";
import {
  createScannerService,
  type ScannerService,
} from "./services/scanner.service.js";
import {
  createWebhookService,
  type WebhookService,
} from "./services/webhook.service.js";
import {
  createWorkflowService,
  type WorkflowService,
} from "./services/workflow.service.js";

export interface AppDependencies {
  flagsmithService?: FlagsmithService;
  githubService?: GitHubService;
  workflowService?: WorkflowService;
  webhookService?: WebhookService;
  scannerService?: ScannerService;
  checkDbHealth?: () => Promise<DatabaseHealth>;
  extraRouters?: Array<{ path: string; router: express.Router }>;
}

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();
  const serverConfig = getServerConfig();

  const repositoryRepo = createRepositoryRepository();
  const flagsmithRepo = createFlagsmithRepository();
  const workflowRepo = createWorkflowRepository();
  const webhookRepo = createWebhookRepository();
  const scanRepo = createScanRepository();

  const flagsmithService =
    deps.flagsmithService ??
    createFlagsmithService({ flagsmithRepository: flagsmithRepo });

  const githubService =
    deps.githubService ??
    createGitHubService({ repositoryRepo });

  const workflowService =
    deps.workflowService ??
    createWorkflowService({
      flagsmithService,
      githubService,
      workflowRepository: workflowRepo,
      repositoryRepo,
      flagsmithRepository: flagsmithRepo,
    });

  const scannerService =
    deps.scannerService ??
    createScannerService({
      githubService,
      flagsmithService,
      flagsmithRepository: flagsmithRepo,
      repositoryRepo,
      scanRepository: scanRepo,
    });

  const webhookService =
    deps.webhookService ??
    createWebhookService({
      webhookRepository: webhookRepo,
      repositoryRepo,
      onPushScan: async ({ repositoryId, owner, repo, branch, commitSha }) => {
        const existingScan = await scanRepo.findByRepoAndCommit(repositoryId, commitSha);
        if (existingScan) {
          return;
        }
        await scannerService.runScan({ owner, repo, branch });
      },
    });

  const dbHealthCheck = deps.checkDbHealth ?? (() => checkDatabaseHealth());

  app.disable("x-powered-by");
  app.use(securityHeadersMiddleware);
  app.use(
    cors({
      origin: serverConfig.corsOrigin,
    })
  );
  app.use("/api", createRateLimitMiddleware());

  app.use(
    express.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    })
  );

  app.get("/health", async (_req, res) => {
    const database = await dbHealthCheck();
    const statusCode = database.connected ? 200 : 503;
    res.status(statusCode).json({
      status: database.connected ? "success" : "degraded",
      message: "FlowPin backend is running",
      database,
    });
  });

  app.use("/api/integrations/flagsmith", createFlagsmithRouter(flagsmithService));
  app.use("/api/integrations/github", createGitHubRouter(githubService));
  app.use("/api/workflow", createWorkflowRouter(workflowService));
  app.use("/api/webhooks", createWebhookRouter(webhookService));
  app.use("/api/scans", createScanRouter(scannerService));

  if (deps.extraRouters) {
    for (const extra of deps.extraRouters) {
      app.use(extra.path, extra.router);
    }
  }

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
