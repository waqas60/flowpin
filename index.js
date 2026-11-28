import "dotenv/config";
import cors from "cors";
import express from "express";
import { pathToFileURL } from "node:url";
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
} from "./config/database.js";
import { createFlagsmithRouter } from "./routes/flagsmith.routes.js";
import { createGitHubRouter } from "./routes/github.routes.js";
import { createWorkflowRouter } from "./routes/workflow.routes.js";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middlewares/error.middleware.js";
import { flagsmithService as defaultFlagsmithService } from "./services/flagsmith.service.js";
import { githubService as defaultGitHubService } from "./services/github.service.js";
import { createWorkflowService } from "./services/workflow.service.js";

/**
 * Creates and configures the Express application.
 */
export function createApp({
  flagsmithService = defaultFlagsmithService,
  githubService = defaultGitHubService,
  workflowService = null,
  snapshotRepository = undefined,
} = {}) {
  const app = express();
  const resolvedWorkflowService =
    workflowService ??
    createWorkflowService({
      flagsmithService,
      githubService,
      snapshotRepository,
    });

  app.use(cors());
  app.use(express.json());

  app.get("/health", (req, res) => {
    res.status(200).json({
      status: "success",
      message: "FlagPin backend is running",
      database: getDatabaseStatus(),
    });
  });

  app.use("/api/integrations/flagsmith", createFlagsmithRouter(flagsmithService));
  app.use("/api/integrations/github", createGitHubRouter(githubService));
  app.use("/api/workflow", createWorkflowRouter(resolvedWorkflowService));

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

/**
 * Connects to MongoDB and starts the HTTP server with graceful shutdown.
 */
export async function startServer({ port = Number(process.env.PORT) || 3000 } = {}) {
  await connectDatabase();
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`FlowPin backend listening on port ${port}`);
  });

  async function shutdown(signal) {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
    process.exit(0);
  }

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  return { app, server };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startServer().catch((error) => {
    console.error("Failed to start FlowPin backend:", error.message);
    process.exit(1);
  });
}

export default createApp();
