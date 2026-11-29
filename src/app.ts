import cors from "cors";
import express, { type Express, type Request } from "express";
import { checkDatabaseHealth, type DatabaseHealth } from "./config/database.js";
import { getServerConfig } from "./config/env.js";
import {
  createRequireAuthMiddleware,
  requireCsrfHeaderMiddleware,
} from "./middlewares/auth.middleware.js";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middlewares/error.middleware.js";
import {
  createRateLimitMiddleware,
  securityHeadersMiddleware,
} from "./middlewares/security.middleware.js";
import { createAuthRepository } from "./repositories/auth.repository.js";
import { createConnectionsRepository } from "./repositories/connections.repository.js";
import { createFlagsmithRepository } from "./repositories/flagsmith.repository.js";
import { createRepositoryRepository } from "./repositories/repository.repository.js";
import { createScanRepository } from "./repositories/scan.repository.js";
import { createWebhookRepository } from "./repositories/webhook.repository.js";
import { createWorkflowRepository } from "./repositories/workflow.repository.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createFlagsmithRouter } from "./routes/flagsmith.routes.js";
import { createGitHubRouter } from "./routes/github.routes.js";
import { createScanRouter } from "./routes/scan.routes.js";
import { createWebhookRouter } from "./routes/webhook.routes.js";
import { createWorkflowRouter } from "./routes/workflow.routes.js";
import { createAuthService, type AuthService } from "./services/auth.service.js";
import {
  createConnectionsService,
  type ConnectionsService,
} from "./services/connections.service.js";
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
import { parseEncryptionKey } from "./utils/crypto.js";

export interface AppDependencies {
  authService?: AuthService;
  connectionsService?: ConnectionsService;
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

  if (serverConfig.nodeEnv === "production" || process.env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }

  const authRepo = createAuthRepository();
  const connectionsRepo = createConnectionsRepository();
  const repositoryRepo = createRepositoryRepository();
  const flagsmithRepo = createFlagsmithRepository();
  const workflowRepo = createWorkflowRepository();
  const webhookRepo = createWebhookRepository();
  const scanRepo = createScanRepository();

  const authService =
    deps.authService ?? createAuthService({ authRepository: authRepo });

  const connectionsService =
    deps.connectionsService ??
    createConnectionsService({ connectionsRepository: connectionsRepo });

  const flagsmithService =
    deps.flagsmithService ??
    createFlagsmithService({
      flagsmithRepository: flagsmithRepo,
      connectionsRepository: connectionsRepo,
    });

  const githubService =
    deps.githubService ??
    createGitHubService({
      repositoryRepo,
      connectionsRepository: connectionsRepo,
    });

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
  const requireAuth = createRequireAuthMiddleware(authService);

  app.disable("x-powered-by");
  app.use(securityHeadersMiddleware);
  app.use(
    cors({
      origin: serverConfig.corsOrigin,
      credentials: true,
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

  app.get("/ready", async (_req, res) => {
    const database = await dbHealthCheck();
    let encryptionConfigured = true;
    try {
      parseEncryptionKey(
        process.env.FLOWPIN_ENCRYPTION_KEY ?? process.env.ENCRYPTION_KEY
      );
    } catch {
      encryptionConfigured = false;
    }

    const ready = database.connected && encryptionConfigured;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      database,
      encryptionConfigured,
    });
  });

  app.use("/api/auth", createAuthRouter(authService, requireAuth));
  app.use("/api/webhooks", createWebhookRouter(webhookService, requireAuth));
  app.use(
    "/api/integrations/flagsmith",
    requireAuth,
    requireCsrfHeaderMiddleware,
    createFlagsmithRouter(flagsmithService, connectionsService)
  );
  app.use(
    "/api/integrations/github",
    requireAuth,
    requireCsrfHeaderMiddleware,
    createGitHubRouter(githubService, connectionsService)
  );
  app.use(
    "/api/workflow",
    requireAuth,
    requireCsrfHeaderMiddleware,
    createWorkflowRouter(workflowService)
  );
  app.use(
    "/api/scans",
    requireAuth,
    requireCsrfHeaderMiddleware,
    createScanRouter(scannerService)
  );

  if (deps.extraRouters) {
    for (const extra of deps.extraRouters) {
      app.use(extra.path, extra.router);
    }
  }

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
