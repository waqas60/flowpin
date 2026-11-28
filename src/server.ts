import "dotenv/config";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { getServerConfig } from "./config/env.js";

export async function startServer(): Promise<void> {
  const { port } = getServerConfig();
  await connectDatabase();

  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`FlowPin backend listening on port ${port}`);
  });

  async function shutdown(signal: string): Promise<void> {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await disconnectDatabase();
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
