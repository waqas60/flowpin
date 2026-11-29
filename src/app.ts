import crypto from "node:crypto";
import cors from "cors";
import express, { type Express, type Request } from "express";
import { checkDatabaseHealth, type DatabaseHealth } from "./config/database.js";
import { getServerConfig, isDemoMode } from "./config/env.js";
import {
  createDemoFlagsmithClient,
  createDemoGitHubClient,
  createDemoRepositories,
  DEMO_USER,
} from "./demo/demoClients.js";
import type { AiClient } from "./integrations/ai/ai.types.js";
import { createFakeAiClient } from "./integrations/ai/fakeAiClient.js";
import { createGroqAiClient } from "./integrations/ai/groqAiClient.js";
import { createFlagsmithClient } from "./integrations/flagsmith/flagsmith.client.js";
import { createGitHubClient } from "./integrations/github/github.client.js";
import {
  createRequireAuthMiddleware,
  requireCsrfHeaderMiddleware,
  type AuthenticatedRequest,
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
import { createProposalRepository } from "./repositories/proposal.repository.js";
import { createRepositoryRepository } from "./repositories/repository.repository.js";
import { createScanRepository } from "./repositories/scan.repository.js";
import { createScanJobRepository } from "./repositories/scanJob.repository.js";
import { createWebhookRepository } from "./repositories/webhook.repository.js";
import { createWorkflowRepository } from "./repositories/workflow.repository.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createFlagsmithRouter } from "./routes/flagsmith.routes.js";
import { createGitHubRouter } from "./routes/github.routes.js";
import { createProposalRouter } from "./routes/proposal.routes.js";
import { createScanRouter } from "./routes/scan.routes.js";
import { createWebhookRouter } from "./routes/webhook.routes.js";
import { createWorkflowRouter } from "./routes/workflow.routes.js";
import { createAiProposalService, type AiProposalService } from "./services/ai.service.js";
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
import { createPrService, type PrService } from "./services/pr.service.js";
import { analyzeAndReportPullRequest } from "./services/pullRequestAnalysis.service.js";
import {
  createScannerService,
  type ScannerService,
} from "./services/scanner.service.js";
import {
  createScanJobService,
  type ScanJobService,
} from "./services/scanJob.service.js";
import {
  createWebhookService,
  type WebhookService,
} from "./services/webhook.service.js";
import {
  createWorkflowService,
  type WorkflowService,
} from "./services/workflow.service.js";
import { parseEncryptionKey } from "./utils/crypto.js";
import { logger } from "./utils/logger.js";

export interface AppDependencies {
  authService?: AuthService;
  connectionsService?: ConnectionsService;
  flagsmithService?: FlagsmithService;
  githubService?: GitHubService;
  workflowService?: WorkflowService;
  webhookService?: WebhookService;
  scannerService?: ScannerService;
  aiClient?: AiClient;
  aiProposalService?: AiProposalService;
  prService?: PrService;
  scanJobService?: ScanJobService;
  checkDbHealth?: () => Promise<DatabaseHealth>;
  extraRouters?: Array<{ path: string; router: express.Router }>;
  onScanJobServiceReady?: (service: ScanJobService) => void;
}

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
  correlationId?: string;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();
  const serverConfig = getServerConfig();
  const demoMode = isDemoMode();

  if (serverConfig.nodeEnv === "production" || process.env.TRUST_PROXY === "true") {
    app.set("trust proxy", 1);
  }

  const demoStore = demoMode ? createDemoRepositories() : null;
  const authRepo = demoStore?.authRepo ?? createAuthRepository();
  const connectionsRepo = demoStore?.connectionsRepo ?? createConnectionsRepository();
  const repositoryRepo = demoStore?.repositoryRepo ?? createRepositoryRepository();
  const flagsmithRepo = demoStore?.flagsmithRepository ?? createFlagsmithRepository();
  const workflowRepo = demoStore?.workflowRepository ?? createWorkflowRepository();
  const webhookRepo = demoStore?.webhookRepository ?? createWebhookRepository();
  const scanRepo = demoStore?.scanRepository ?? createScanRepository();
  const proposalRepo = demoStore?.proposalRepository ?? createProposalRepository();
  const scanJobRepo = demoStore?.scanJobRepository ?? createScanJobRepository();

  const authService =
    deps.authService ?? createAuthService({ authRepository: authRepo });

  const connectionsService =
    deps.connectionsService ??
    createConnectionsService({ connectionsRepository: connectionsRepo });

  const demoFlagsmithClient = demoMode ? createDemoFlagsmithClient() : null;
  const demoGitHubClient = demoMode ? createDemoGitHubClient() : null;

  const flagsmithService =
    deps.flagsmithService ??
    (demoMode && demoFlagsmithClient
      ? createFlagsmithService({
          client: demoFlagsmithClient,
          flagsmithRepository: flagsmithRepo,
          connectionsRepository: connectionsRepo,
        })
      : createFlagsmithService({
          flagsmithRepository: flagsmithRepo,
          connectionsRepository: connectionsRepo,
        }));

  if (demoMode && demoFlagsmithClient) {
    flagsmithService.forUser = async () =>
      createFlagsmithService({
        client: demoFlagsmithClient,
        flagsmithRepository: flagsmithRepo,
      });
  }

  const githubService =
    deps.githubService ??
    (demoMode && demoGitHubClient
      ? createGitHubService({
          client: demoGitHubClient,
          repositoryRepo,
          connectionsRepository: connectionsRepo,
        })
      : createGitHubService({
          repositoryRepo,
          connectionsRepository: connectionsRepo,
        }));

  if (demoMode && demoGitHubClient) {
    githubService.forUser = async () =>
      createGitHubService({
        client: demoGitHubClient,
        repositoryRepo,
      });
  }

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

  const aiClient =
    deps.aiClient ??
    (demoMode ? createFakeAiClient() : createGroqAiClient());

  const aiProposalService =
    deps.aiProposalService ??
    createAiProposalService({
      aiClient,
      scannerService,
      githubService,
      repositoryRepo,
      proposalRepository: proposalRepo,
    });

  const prService =
    deps.prService ??
    createPrService({
      proposalRepository: proposalRepo,
      githubService,
      scannerService,
    });

  const scanJobService =
    deps.scanJobService ??
    createScanJobService({
      scanJobRepository: scanJobRepo,
      scannerService,
    });

  deps.onScanJobServiceReady?.(scanJobService);

  const webhookService =
    deps.webhookService ??
    createWebhookService({
      webhookRepository: webhookRepo,
      repositoryRepo,
      onPushScan: async ({
        repositoryId,
        installationId,
        owner,
        repo,
        branch,
        commitSha,
      }) => {
        const existingScan = await scanRepo.findByRepoAndCommit(repositoryId, commitSha);
        if (existingScan) {
          return;
        }
        const ownerUserIds = await connectionsRepo.findUserIdsByGitHubInstallation(
          installationId,
          owner
        );
        if (ownerUserIds.length === 0) {
          logger.warn("webhook.push.no_owner_skipped", {
            repositoryId,
            owner,
            repo,
            branch,
            commitSha,
          });
          return;
        }
        for (const userId of ownerUserIds) {
          await scanJobService.enqueueAndRun({
            userId,
            repositoryId,
            owner,
            repo,
            branch,
            commitSha,
          });
        }
      },
      onPullRequestAnalysis: demoMode
        ? null
        : async ({ installationId, owner, repo, pullNumber, headSha }) => {
            const ownerUserIds = await connectionsRepo.findUserIdsByGitHubInstallation(
              installationId,
              owner
            );
            if (ownerUserIds.length === 0) {
              logger.warn("webhook.pull_request.no_owner_skipped", {
                owner,
                repo,
                pullNumber,
              });
              return;
            }
            for (const userId of ownerUserIds) {
              const activeGitHub = githubService.forUser
                ? await githubService.forUser(userId)
                : githubService;
              const activeFlagsmith = flagsmithService.forUser
                ? await flagsmithService.forUser(userId)
                : flagsmithService;
              const report = await analyzeAndReportPullRequest({
                client: activeGitHub.getClient(),
                flagsmithService: activeFlagsmith,
                owner,
                repo,
                pullNumber,
                headSha,
              });
              logger.info("webhook.pull_request_analysis_published", {
                owner,
                repo,
                pullNumber,
                detectedFlags: report.analysis.detectedFlags.length,
                plannedScenarios: report.analysis.scenarios.length,
                checkUrl: report.checkUrl,
              });
            }
          },
    });

  const dbHealthCheck =
    deps.checkDbHealth ??
    (demoMode
      ? async () => ({
          connected: true,
          provider: "postgresql" as const,
          state: "connected" as const,
        })
      : () => checkDatabaseHealth());

  const baseRequireAuth = createRequireAuthMiddleware(authService);
  const requireAuth: typeof baseRequireAuth = demoMode
    ? async (req: AuthenticatedRequest, res, next) => {
        if (!req.headers.cookie?.includes("flowpin_session=")) {
          req.user = DEMO_USER;
          next();
          return;
        }
        await baseRequireAuth(req, res, next);
      }
    : baseRequireAuth;

  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const incomingId = req.get("x-request-id")?.trim();
    const correlationId = incomingId || crypto.randomUUID();
    (req as RequestWithRawBody).correlationId = correlationId;
    res.setHeader("X-Request-Id", correlationId);
    next();
  });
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
      message: demoMode
        ? "FlowPin backend is running (DEMO_MODE=true)"
        : "FlowPin backend is running",
      demoMode,
      database,
    });
  });

  app.get("/ready", async (_req, res) => {
    const database = await dbHealthCheck();
    let encryptionConfigured = true;
    if (!demoMode) {
      try {
        parseEncryptionKey(
          process.env.FLOWPIN_ENCRYPTION_KEY ?? process.env.ENCRYPTION_KEY
        );
      } catch {
        encryptionConfigured = false;
      }
    }

    const ready = database.connected && encryptionConfigured;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      demoMode,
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
  app.use(
    "/api/proposals",
    requireAuth,
    requireCsrfHeaderMiddleware,
    createProposalRouter(aiProposalService, prService)
  );

  app.get("/api/readiness", requireAuth, async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    const checks: Record<string, { ok: boolean; fix: string }> = {};

    try {
      const activeGitHub = userId && githubService.forUser
        ? await githubService.forUser(userId)
        : githubService;
      const repos = await activeGitHub.listInstalledRepositories();
      const selected = repos[0];
      if (!selected) {
        checks.githubInstalled = { ok: false, fix: "Install the FlowPin GitHub App on a repository." };
      } else {
        try {
          const getInstallation = activeGitHub.getClient().getRepositoryInstallation;
          if (!getInstallation) throw new Error("Installation permissions unavailable");
          const installation = await getInstallation.call(activeGitHub.getClient(), {
            owner: selected.owner,
            repo: selected.name,
          });
          const perms = installation.permissions;
          checks.githubInstalled = {
            ok: true,
            fix: "FlowPin GitHub App is installed on a repository you can access.",
          };
          const writeOk =
            perms.contents === "write" &&
            perms.pull_requests === "write" &&
            perms.checks === "write";
          checks.githubPermissions = {
            ok: writeOk,
            fix: writeOk
              ? "Required repository permissions, including checks: write, are present."
              : "Grant contents: write, pull_requests: write, and checks: write to the GitHub App.",
          };
        } catch {
          checks.githubInstalled = {
            ok: false,
            fix: "Install the FlowPin GitHub App on the selected repository.",
          };
          checks.githubPermissions = {
            ok: false,
            fix: "Unable to read actual installation permissions; verify App permissions.",
          };
        }
      }
    } catch {
      checks.githubInstalled = { ok: false, fix: "Connect or reinstall the GitHub App." };
      checks.githubPermissions = {
        ok: false,
        fix: "Grant contents: write, pull_requests: write, and checks: write.",
      };
    }

    try {
      const activeFlagsmith = userId && flagsmithService.forUser
        ? await flagsmithService.forUser(userId)
        : flagsmithService;
      const environments = await activeFlagsmith.getEnvironments();
      let readable = 0;
      for (const environment of environments) {
        try {
          await activeFlagsmith.getEnvironmentFeatureStates(environment.id);
          readable += 1;
        } catch {
          // Count only successfully readable environments.
        }
      }
      checks.flagsmith = {
        ok: environments.length > 0 && readable === environments.length,
        fix: environments.length > 0 && readable === environments.length
          ? `${readable} Flagsmith environments readable.`
          : "Reconnect Flagsmith and ensure API access to every environment.",
      };
    } catch {
      checks.flagsmith = { ok: false, fix: "Connect Flagsmith with a valid API token and project ID." };
    }

    const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
    const modelConfigured = Boolean(process.env.AI_MODEL?.trim());
    checks.groq = {
      ok: groqConfigured && modelConfigured,
      fix: groqConfigured
        ? modelConfigured
          ? "GROQ_API_KEY and AI_MODEL are configured."
          : "Set AI_MODEL to a Groq model id."
        : "Set GROQ_API_KEY and AI_MODEL in .env, then restart the backend.",
    };

    res.status(200).json({ success: true, data: { checks } });
  });

  if (deps.extraRouters) {
    for (const extra of deps.extraRouters) {
      app.use(extra.path, extra.router);
    }
  }

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

// Keep unused imports from flagging if any helper is referenced in tests
export { createFlagsmithClient, createGitHubClient };
