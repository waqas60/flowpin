import "dotenv/config";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { getServerConfig, isDemoMode } from "./config/env.js";
import type { ScanJobService } from "./services/scanJob.service.js";
import { logger } from "./utils/logger.js";

export async function startServer(): Promise<void> {
  const { port } = getServerConfig();
  const demoMode = isDemoMode();

  if (!demoMode) {
    await connectDatabase();
  } else {
    logger.info("server.demo_mode", {
      message: "DEMO_MODE=true; using in-memory demo store without PostgreSQL",
    });
  }

  let scanJobService: ScanJobService | null = null;
  const app = createApp({
    onScanJobServiceReady: (svc) => {
      scanJobService = svc;
    },
  });

  if (!demoMode && scanJobService) {
    void (scanJobService as ScanJobService).recoverPendingJobs().catch((err: unknown) => {
      logger.error("scan_job.recovery_failed", {
        error: err instanceof Error ? err.message : "Unknown error",
      });
    });
  }

  const server = app.listen(port, () => {
    console.log(`FlowPin backend listening on port ${port}`);
  });

  async function shutdown(signal: string): Promise<void> {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (!demoMode) {
      await disconnectDatabase();
    }
    process.exit(0);
  }

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

void startServer().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown startup error";
  console.error(`Failed to start FlowPin backend: ${message}`);
  process.exit(1);
});
