import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from "../src/config/database.js";
import { getDatabaseConfig } from "../src/config/env.js";
import { ConfigurationError, DatabaseError } from "../src/utils/errors.js";

describe("PostgreSQL configuration and Prisma database lifecycle", () => {
  it("validates DATABASE_URL presence and PostgreSQL scheme", () => {
    assert.throws(
      () => getDatabaseConfig({}),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "MISSING_DATABASE_URL"
    );

    assert.throws(
      () => getDatabaseConfig({ DATABASE_URL: "mongodb://localhost:27017/flowpin" }),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "INVALID_DATABASE_URL"
    );

    const valid = getDatabaseConfig({
      DATABASE_URL: "postgresql://postgres:secret@127.0.0.1:5432/flowpin",
    });
    assert.equal(
      valid.databaseUrl,
      "postgresql://postgres:secret@127.0.0.1:5432/flowpin"
    );
  });

  it("connects, verifies health, and disconnects cleanly via Prisma", async () => {
    let connected = false;
    const fakePrisma = {
      async $connect() {
        connected = true;
      },
      async $queryRaw() {
        if (!connected) throw new Error("Not connected");
        return [{ "?column?": 1 }];
      },
      async $disconnect() {
        connected = false;
      },
    } as unknown as PrismaClient;

    await connectDatabase(
      { DATABASE_URL: "postgresql://postgres:pass@127.0.0.1:5432/flowpin" },
      fakePrisma
    );

    assert.deepEqual(await checkDatabaseHealth(fakePrisma), {
      connected: true,
      provider: "postgresql",
      state: "connected",
    });

    await disconnectDatabase(fakePrisma);
    assert.deepEqual(await checkDatabaseHealth(fakePrisma), {
      connected: false,
      provider: "postgresql",
      state: "disconnected",
    });
  });

  it("throws DatabaseError on connection failure without exposing DATABASE_URL", async () => {
    const secretUrl = "postgresql://admin:top-secret-pw@db.example.com:5432/flowpin";
    const failingPrisma = {
      async $connect() {
        throw new Error(`Password authentication failed for ${secretUrl}`);
      },
      async $queryRaw() {
        return [];
      },
      async $disconnect() {},
    } as unknown as PrismaClient;

    await assert.rejects(
      () => connectDatabase({ DATABASE_URL: secretUrl }, failingPrisma),
      (err: unknown) =>
        err instanceof DatabaseError &&
        err.statusCode === 503 &&
        err.code === "DATABASE_CONNECTION_FAILED" &&
        !err.message.includes("top-secret-pw")
    );
  });
});
