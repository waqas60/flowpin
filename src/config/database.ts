import { PrismaClient } from "@prisma/client";
import { getDatabaseConfig } from "./env.js";
import { DatabaseError } from "../utils/errors.js";

let prismaInstance: PrismaClient | null = null;
let databaseConnected = false;

export interface DatabaseHealth {
  connected: boolean;
  provider: "postgresql";
  state: "connected" | "disconnected";
}

export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return prismaInstance;
}

export async function connectDatabase(
  env: NodeJS.ProcessEnv = process.env,
  client: PrismaClient = getPrismaClient()
): Promise<PrismaClient> {
  getDatabaseConfig(env);

  const maxAttempts = env.NODE_ENV === "test" ? 1 : 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await client.$connect();
      await client.$queryRaw`SELECT 1`;
      databaseConnected = true;
      return client;
    } catch {
      databaseConnected = false;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      throw new DatabaseError(
        "Failed to connect to PostgreSQL database",
        "DATABASE_CONNECTION_FAILED"
      );
    }
  }

  throw new DatabaseError(
    "Failed to connect to PostgreSQL database",
    "DATABASE_CONNECTION_FAILED"
  );
}

export async function disconnectDatabase(
  client: PrismaClient | null = prismaInstance
): Promise<void> {
  databaseConnected = false;
  if (!client) {
    return;
  }
  await client.$disconnect();
}

export async function checkDatabaseHealth(
  client: PrismaClient | null = prismaInstance
): Promise<DatabaseHealth> {
  if (!client || !databaseConnected) {
    return {
      connected: false,
      provider: "postgresql",
      state: "disconnected",
    };
  }

  try {
    await client.$queryRaw`SELECT 1`;
    return {
      connected: true,
      provider: "postgresql",
      state: "connected",
    };
  } catch {
    databaseConnected = false;
    return {
      connected: false,
      provider: "postgresql",
      state: "disconnected",
    };
  }
}
