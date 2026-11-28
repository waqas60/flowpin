import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseConfig,
  getDatabaseStatus,
} from "../config/database.js";
import {
  WorkflowSnapshot,
  formatSnapshotDocument,
} from "../models/workflowSnapshot.model.js";
import { createWorkflowSnapshotRepository } from "../repositories/workflowSnapshot.repository.js";
import {
  ConfigurationError,
  ConflictError,
  DatabaseError,
  ValidationError,
} from "../utils/errors.js";

describe("Database configuration and connection", () => {
  it("validates MONGODB_URI presence and scheme", () => {
    assert.throws(
      () => getDatabaseConfig({}),
      (err) =>
        err instanceof ConfigurationError &&
        err.code === "MISSING_DATABASE_URI"
    );

    assert.throws(
      () => getDatabaseConfig({ MONGODB_URI: "postgres://localhost/db" }),
      (err) =>
        err instanceof ConfigurationError &&
        err.code === "INVALID_DATABASE_URI"
    );

    const prodConfig = getDatabaseConfig({
      MONGODB_URI: "mongodb://user:secret@localhost:27017/flowpin",
      MONGODB_DB_NAME: "flowpin_prod",
      NODE_ENV: "production",
    });
    assert.equal(prodConfig.options.dbName, "flowpin_prod");
    assert.equal(prodConfig.options.maxPoolSize, 20);
    assert.equal(prodConfig.options.autoIndex, false);
  });

  it("connects, reports status, and disconnects gracefully without leaking credentials", async () => {
    const fakeMongoose = {
      connection: {
        readyState: 0,
        removeAllListeners() {},
        on() {},
      },
      async connect(uri) {
        assert.ok(uri.startsWith("mongodb://"));
        this.connection.readyState = 1;
      },
      async disconnect() {
        this.connection.readyState = 0;
      },
    };

    assert.deepEqual(getDatabaseStatus({ mongooseInstance: fakeMongoose }), {
      connected: false,
      state: "disconnected",
    });

    await connectDatabase({
      env: { MONGODB_URI: "mongodb://user:topsecret@127.0.0.1:27017/flowpin" },
      mongooseInstance: fakeMongoose,
    });
    assert.deepEqual(getDatabaseStatus({ mongooseInstance: fakeMongoose }), {
      connected: true,
      state: "connected",
    });

    await disconnectDatabase({ mongooseInstance: fakeMongoose });
    assert.deepEqual(getDatabaseStatus({ mongooseInstance: fakeMongoose }), {
      connected: false,
      state: "disconnected",
    });
  });

  it("throws DatabaseError when database connection fails without exposing URI", async () => {
    const secretUri = "mongodb://admin:super-secret-pass@db.example.com:27017/flowpin";
    const failingMongoose = {
      connection: {
        readyState: 0,
        removeAllListeners() {},
        on() {},
      },
      async connect() {
        throw new Error(`Authentication failed for ${secretUri}`);
      },
    };

    await assert.rejects(
      () =>
        connectDatabase({
          env: { MONGODB_URI: secretUri },
          mongooseInstance: failingMongoose,
        }),
      (err) =>
        err instanceof DatabaseError &&
        err.statusCode === 503 &&
        err.code === "DATABASE_CONNECTION_FAILED" &&
        !err.message.includes("super-secret-pass")
    );
  });
});

describe("WorkflowSnapshot schema and repository", () => {
  it("validates WorkflowSnapshot schema constraints", async () => {
    const invalidDoc = new WorkflowSnapshot({
      snapshotId: "not-a-uuid",
      workflowName: "",
      environmentId: 0,
      status: "unknown",
    });

    await assert.rejects(
      () => invalidDoc.validate(),
      (validationError) => {
        assert.ok(validationError.errors.snapshotId);
        assert.ok(validationError.errors.workflowName);
        assert.ok(validationError.errors.environmentId);
        assert.ok(validationError.errors.status);
        assert.ok(validationError.errors.repository);
        assert.ok(validationError.errors.flags);
        return true;
      }
    );
  });

  it("formats stored documents and maps duplicate key and unavailable DB errors", async () => {
    const formatted = formatSnapshotDocument({
      snapshotId: "11111111-1111-4111-8111-111111111111",
      workflowName: "deploy",
      status: "active",
      environmentId: 101,
      repository: {
        id: 1,
        owner: "waqas60",
        name: "flowpin",
        fullName: "waqas60/flowpin",
        defaultBranch: "main",
        branch: "main",
        commitSha: "abc123",
        htmlUrl: "https://github.com/waqas60/flowpin",
      },
      flags: { new_checkout: { featureId: 1, type: "STANDARD", enabled: true, value: null } },
      createdAt: new Date("2026-11-28T10:00:00Z"),
      updatedAt: new Date("2026-11-28T10:00:00Z"),
      completedAt: null,
    });
    assert.equal(formatted.id, "11111111-1111-4111-8111-111111111111");
    assert.equal(formatted.repository.branch, "main");

    const disconnectedRepo = createWorkflowSnapshotRepository({
      model: {},
      connection: { readyState: 0 },
    });
    await assert.rejects(
      () => disconnectedRepo.findAll(),
      (err) => err instanceof DatabaseError && err.code === "DATABASE_UNAVAILABLE"
    );

    const duplicateRepo = createWorkflowSnapshotRepository({
      connection: { readyState: 1 },
      model: {
        async create() {
          const err = new Error("E11000 duplicate key");
          err.code = 11000;
          throw err;
        },
      },
    });
    await assert.rejects(
      () =>
        duplicateRepo.create({
          id: "11111111-1111-4111-8111-111111111111",
          workflowName: "deploy",
          environmentId: 101,
          repository: {
            owner: "waqas60",
            name: "flowpin",
            fullName: "waqas60/flowpin",
            branch: "main",
            commitSha: "abc123",
          },
          flags: {},
        }),
      (err) =>
        err instanceof ConflictError &&
        err.statusCode === 409 &&
        err.code === "DUPLICATE_SNAPSHOT_ID"
    );

    const validationRepo = createWorkflowSnapshotRepository({
      connection: { readyState: 1 },
      model: {
        async create() {
          const err = new Error("Validation failed");
          err.name = "ValidationError";
          throw err;
        },
      },
    });
    await assert.rejects(
      () => validationRepo.create({}),
      (err) =>
        err instanceof ValidationError &&
        err.statusCode === 400 &&
        err.code === "SNAPSHOT_VALIDATION_ERROR"
    );
  });
});
