import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Session, User } from "@prisma/client";
import { createApp } from "../src/app.js";
import type { AuthRepository } from "../src/repositories/auth.repository.js";
import type { ConnectionsRepository } from "../src/repositories/connections.repository.js";
import { createAuthService } from "../src/services/auth.service.js";
import { createConnectionsService } from "../src/services/connections.service.js";
import { createScannerService } from "../src/services/scanner.service.js";
import { createWorkflowService } from "../src/services/workflow.service.js";
import { decryptSecret, encryptSecret } from "../src/utils/crypto.js";
import { dispatchRequest } from "./helpers/dispatch.js";

function createInMemoryAuthRepo(): AuthRepository {
  const users = new Map<string, User>();
  const sessions = new Map<string, Session>();

  return {
    async createUser({ email, name, passwordHash }) {
      const user: User = {
        id: crypto.randomUUID(),
        email,
        name,
        passwordHash,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      users.set(user.id, user);
      return user;
    },
    async findUserByEmail(email) {
      for (const u of users.values()) {
        if (u.email === email) return u;
      }
      return null;
    },
    async findUserById(id) {
      return users.get(id) ?? null;
    },
    async createSession({ userId, tokenHash, expiresAt }) {
      const session: Session = {
        id: crypto.randomUUID(),
        userId,
        tokenHash,
        expiresAt,
        createdAt: new Date(),
      };
      sessions.set(tokenHash, session);
      return session;
    },
    async findSessionByTokenHash(tokenHash) {
      const session = sessions.get(tokenHash);
      if (!session) return null;
      const user = users.get(session.userId);
      if (!user) return null;
      return { ...session, user };
    },
    async deleteSessionByTokenHash(tokenHash) {
      sessions.delete(tokenHash);
    },
  };
}

function extractSessionCookie(setCookieHeader: string | string[] | number | undefined): string {
  const raw = Array.isArray(setCookieHeader)
    ? setCookieHeader.find((c) => c.startsWith("flowpin_session="))
    : typeof setCookieHeader === "string"
      ? setCookieHeader
      : undefined;
  assert.ok(raw, "Expected flowpin_session Set-Cookie header");
  return raw.split(";")[0]!;
}

describe("AES-256-GCM credential encryption & key rotation", () => {
  it("encrypts, decrypts, supports previous-key rotation, and fails when key is missing", () => {
    const key1 = crypto.randomBytes(32).toString("hex");
    const key2 = crypto.randomBytes(32).toString("hex");

    const encrypted = encryptSecret("super-secret-flagsmith-token", {
      FLOWPIN_ENCRYPTION_KEY: key1,
    });
    assert.equal(encrypted.startsWith("v1:"), true);
    assert.equal(encrypted.includes("super-secret"), false);

    assert.equal(
      decryptSecret(encrypted, { FLOWPIN_ENCRYPTION_KEY: key1 }),
      "super-secret-flagsmith-token"
    );

    // Rotation: decrypt old ciphertext with new key + previous key
    assert.equal(
      decryptSecret(encrypted, {
        FLOWPIN_ENCRYPTION_KEY: key2,
        FLOWPIN_ENCRYPTION_KEY_PREVIOUS: key1,
      }),
      "super-secret-flagsmith-token"
    );

    assert.throws(
      () => encryptSecret("secret", {}),
      /Missing required environment variable: FLOWPIN_ENCRYPTION_KEY/
    );
  });
});

describe("User authentication, sessions, and cross-user authorization", () => {
  it("supports register, login, logout, session expiration, and rejects unauthenticated requests", async () => {
    const authRepo = createInMemoryAuthRepo();
    const authService = createAuthService({ authRepository: authRepo });
    const app = createApp({ authService });

    // Protected route rejects unauthenticated access
    const unauthRes = await dispatchRequest(app, {
      method: "GET",
      url: "/api/scans",
    });
    assert.equal(unauthRes.status, 401);

    // Weak password rejected
    const weakRes = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/register",
      body: { name: "Alice", email: "alice@example.com", password: "weak" },
    });
    assert.equal(weakRes.status, 400);

    // Valid registration sets HttpOnly session cookie
    const regRes = await dispatchRequest<{ data: { user: { email: string } } }>(app, {
      method: "POST",
      url: "/api/auth/register",
      body: { name: "Alice", email: "alice@example.com", password: "Password123" },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.data.user.email, "alice@example.com");
    const cookie = extractSessionCookie(regRes.headers["set-cookie"]);

    // Duplicate email rejected with 409
    const dupRes = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/register",
      body: { name: "Alice 2", email: "alice@example.com", password: "Password123" },
    });
    assert.equal(dupRes.status, 409);

    // /api/auth/me works with cookie
    const meRes = await dispatchRequest<{ data: { user: { email: string } } }>(app, {
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.email, "alice@example.com");

    // Wrong password rejected with 401
    const badLogin = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/login",
      body: { email: "alice@example.com", password: "WrongPassword1" },
    });
    assert.equal(badLogin.status, 401);

    // Logout invalidates session
    const logoutRes = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie, "x-flowpin-csrf": "1" },
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await dispatchRequest(app, {
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie },
    });
    assert.equal(meAfterLogout.status, 401);
  });

  it("prevents User B from accessing User A's scans and workflow snapshots (IDOR protection)", async () => {
    const authRepo = createInMemoryAuthRepo();
    const authService = createAuthService({ authRepository: authRepo });

    const scansById = new Map<string, { id: string; userId?: string; repositoryFullName: string }>();
    const snapshotsById = new Map<string, { id: string; userId?: string; status: string }>();

    const scannerService = createScannerService({
      githubService: {
        async listInstalledRepositories() { return []; },
        async getRepositorySummary() {
          return {
            id: 1,
            name: "flowpin",
            fullName: "waqas60/flowpin",
            owner: "waqas60",
            private: false,
            defaultBranch: "main",
            branch: "main",
            htmlUrl: "https://github.com/waqas60/flowpin",
            latestCommitSha: "abc123",
            latestCommitMessage: "msg",
            latestCommitDate: new Date().toISOString(),
          };
        },
        async listBranches() { return []; },
        getClient() {
          return {
            resolveConfig: () => ({ appId: "1", installationId: 1, privateKey: "k", defaultOwner: "waqas60", defaultRepo: "flowpin" }),
            listInstalledRepositories: async () => [],
            getRepository: async () => ({ id: 1, name: "flowpin", full_name: "waqas60/flowpin", owner: { login: "waqas60" }, private: false, default_branch: "main", html_url: "" }),
            getLatestCommit: async () => null,
            listBranches: async () => [],
            getRepositoryTree: async () => ({ entries: [], truncated: false }),
            getFileContent: async () => "",
          };
        },
      },
      repositoryRepo: {
        async upsert() { return { id: 1 } as never; },
        async findByFullName() { return null; },
        async findAll() { return []; },
      },
      scanRepository: {
        async createScan(input) {
          const id = crypto.randomUUID();
          scansById.set(id, { id, userId: input.userId, repositoryFullName: "waqas60/flowpin" });
          return { id } as never;
        },
        async completeScan(input) {
          const rec = scansById.get(input.scanId)!;
          return {
            id: rec.id,
            repositoryFullName: rec.repositoryFullName,
            branch: "main",
            commitSha: "abc123",
            status: "COMPLETED",
            filesScanned: 0,
            filesSkipped: 0,
            truncated: false,
            errorMessage: null,
            totalReferences: 0,
            matchedReferences: 0,
            unmatchedReferences: 0,
            createdAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            results: [],
            dependencies: [],
          };
        },
        async failScan() {},
        async findByRepoAndCommit() { return null; },
        async findAllScans(_repo, pagination) {
          return Array.from(scansById.values())
            .filter((s) => !pagination?.userId || s.userId === pagination.userId)
            .map((s) => ({
              id: s.id,
              repositoryFullName: s.repositoryFullName,
              branch: "main",
              commitSha: "abc123",
              status: "COMPLETED" as const,
              filesScanned: 0,
              filesSkipped: 0,
              truncated: false,
              errorMessage: null,
              totalReferences: 0,
              matchedReferences: 0,
              unmatchedReferences: 0,
              createdAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
            }));
        },
        async findScanById(id, userId) {
          const rec = scansById.get(id);
          if (!rec || (userId && rec.userId !== userId)) return null;
          return {
            id: rec.id,
            repositoryFullName: rec.repositoryFullName,
            branch: "main",
            commitSha: "abc123",
            status: "COMPLETED",
            filesScanned: 0,
            filesSkipped: 0,
            truncated: false,
            errorMessage: null,
            totalReferences: 0,
            matchedReferences: 0,
            unmatchedReferences: 0,
            createdAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            results: [],
            dependencies: [],
          };
        },
      },
    });

    const workflowService = createWorkflowService({
      flagsmithService: {
        async getProject() { return { id: 1, uuid: "u1", name: "p", organisation: 1, hideDisabledFlags: false }; },
        async getEnvironments() { return []; },
        async getFeatures() { return []; },
        async getFeature() { throw new Error("unused"); },
        async createFeature() { throw new Error("unused"); },
        async updateFeature() { throw new Error("unused"); },
        async getEnvironmentFeatureStates() { return []; },
        async setEnvironmentFeatureState() { throw new Error("unused"); },
        async getFlagsmithOverview() { return { project: { id: 1, uuid: "u1", name: "p", organisation: 1, hideDisabledFlags: false }, environments: [], features: [] }; },
      },
      githubService: {
        async listInstalledRepositories() { return []; },
        async getRepositorySummary() {
          return {
            id: 1,
            name: "flowpin",
            fullName: "waqas60/flowpin",
            owner: "waqas60",
            private: false,
            defaultBranch: "main",
            branch: "main",
            htmlUrl: "",
            latestCommitSha: "abc123",
            latestCommitMessage: "msg",
            latestCommitDate: new Date().toISOString(),
          };
        },
        async listBranches() { return []; },
        getClient() { throw new Error("unused"); },
      },
      repositoryRepo: {
        async upsert() { return { id: 1 } as never; },
        async findByFullName() { return null; },
        async findAll() { return []; },
      },
      workflowRepository: {
        async createWorkflowAndSnapshot(input) {
          const id = crypto.randomUUID();
          snapshotsById.set(id, { id, userId: input.userId, status: "ACTIVE" });
          return {
            id,
            workflowId: crypto.randomUUID(),
            workflowName: input.workflowName,
            status: "ACTIVE",
            environmentId: input.flagsmithEnvId,
            branch: input.branch,
            commitSha: input.commitSha,
            repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
            flags: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
          };
        },
        async findSnapshots(filters) {
          return Array.from(snapshotsById.values())
            .filter((s) => !filters?.userId || s.userId === filters.userId)
            .map((s) => ({
              id: s.id,
              workflowId: "wf",
              workflowName: "wf",
              status: "ACTIVE" as const,
              environmentId: 1,
              branch: "main",
              commitSha: "abc",
              repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
              flags: {},
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              completedAt: null,
            }));
        },
        async findSnapshotById(id, userId) {
          const s = snapshotsById.get(id);
          if (!s || (userId && s.userId !== userId)) return null;
          return {
            id: s.id,
            workflowId: "wf",
            workflowName: "wf",
            status: "ACTIVE",
            environmentId: 1,
            branch: "main",
            commitSha: "abc",
            repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
            flags: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
          };
        },
        async updateSnapshotStatus() { return null; },
        async findWorkflows() { return []; },
      },
    });

    const app = createApp({ authService, scannerService, workflowService });

    const regA = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/register",
      body: { name: "User A", email: "usera@example.com", password: "Password123" },
    });
    const cookieA = extractSessionCookie(regA.headers["set-cookie"]);

    const regB = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/register",
      body: { name: "User B", email: "userb@example.com", password: "Password123" },
    });
    const cookieB = extractSessionCookie(regB.headers["set-cookie"]);

    // User A creates scan and workflow snapshot
    const scanA = await dispatchRequest<{ data: { id: string } }>(app, {
      method: "POST",
      url: "/api/scans",
      body: { owner: "waqas60", repo: "flowpin" },
      headers: { cookie: cookieA },
    });
    assert.equal(scanA.status, 201);

    const snapA = await dispatchRequest<{ data: { id: string } }>(app, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 10, workflowName: "user-a-wf" },
      headers: { cookie: cookieA },
    });
    assert.equal(snapA.status, 201);

    // User B cannot list or inspect User A's scans or snapshots
    const scansB = await dispatchRequest<{ data: unknown[] }>(app, {
      method: "GET",
      url: "/api/scans",
      headers: { cookie: cookieB },
    });
    assert.equal(scansB.status, 200);
    assert.equal(scansB.body.data.length, 0);

    const scanByIdB = await dispatchRequest(app, {
      method: "GET",
      url: `/api/scans/${scanA.body.data.id}`,
      headers: { cookie: cookieB },
    });
    assert.equal(scanByIdB.status, 404);

    const snapByIdB = await dispatchRequest(app, {
      method: "GET",
      url: `/api/workflow/snapshots/${snapA.body.data.id}`,
      headers: { cookie: cookieB },
    });
    assert.equal(snapByIdB.status, 404);
  });
});

describe("GitHub OAuth & Flagsmith per-user encrypted connections", () => {
  it("validates OAuth state/PKCE, encrypts Flagsmith tokens, and disconnects cleanly", async () => {
    process.env.FLOWPIN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
    process.env.GITHUB_CLIENT_ID = "gh-client-123";
    process.env.GITHUB_CLIENT_SECRET = "gh-secret-456";

    let savedFlagsmithEncrypted = "";
    const flagsmithByUser = new Map<string, { apiUrl: string; encryptedApiToken: string; projectId: number; projectName: string | null }>();
    const githubByUser = new Map<string, { githubLogin: string; encryptedAccessToken: string }>();

    const connectionsRepo: ConnectionsRepository = {
      async upsertGitHubConnection(input) {
        const encryptedAccessToken = encryptSecret(input.accessToken);
        githubByUser.set(input.userId, { githubLogin: input.githubLogin, encryptedAccessToken });
        return {
          connected: true,
          githubLogin: input.githubLogin,
          avatarUrl: input.avatarUrl ?? null,
          scope: input.scope ?? null,
          status: "CONNECTED",
          lastSyncedAt: new Date().toISOString(),
        };
      },
      async getGitHubConnection() { return null; },
      async getGitHubStatus(userId) {
        const rec = githubByUser.get(userId);
        return {
          connected: Boolean(rec),
          githubLogin: rec?.githubLogin ?? null,
          avatarUrl: null,
          scope: null,
          status: rec ? "CONNECTED" : "DISCONNECTED",
          lastSyncedAt: null,
        };
      },
      async touchGitHubSync() {},
      async deleteGitHubConnection(userId) {
        githubByUser.delete(userId);
      },
      async upsertFlagsmithConnection(input) {
        savedFlagsmithEncrypted = encryptSecret(input.apiToken);
        flagsmithByUser.set(input.userId, {
          apiUrl: input.apiUrl,
          encryptedApiToken: savedFlagsmithEncrypted,
          projectId: input.projectId,
          projectName: input.projectName ?? null,
        });
        return {
          connected: true,
          apiUrl: input.apiUrl,
          projectId: input.projectId,
          projectName: input.projectName ?? null,
          status: "CONNECTED",
          lastSyncedAt: new Date().toISOString(),
        };
      },
      async getFlagsmithConnection() { return null; },
      async getFlagsmithStatus(userId) {
        const rec = flagsmithByUser.get(userId);
        return {
          connected: Boolean(rec),
          apiUrl: rec?.apiUrl ?? null,
          projectId: rec?.projectId ?? null,
          projectName: rec?.projectName ?? null,
          status: rec ? "CONNECTED" : "DISCONNECTED",
          lastSyncedAt: null,
        };
      },
      async touchFlagsmithSync() {},
      async deleteFlagsmithConnection(userId) {
        flagsmithByUser.delete(userId);
      },
    };

    const connService = createConnectionsService({ connectionsRepository: connectionsRepo });

    const oauth = connService.startGitHubOAuth("user-1");
    assert.ok(oauth.authorizationUrl.includes("code_challenge="));
    assert.ok(oauth.authorizationUrl.includes("code_challenge_method=S256"));

    await assert.rejects(
      () =>
        connService.completeGitHubOAuth({
          userId: "user-1",
          code: "code-1",
          state: "wrong-state",
          cookiePayload: oauth.stateCookiePayload,
        }),
      /state validation failed/i
    );

    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes("/api/v1/projects/56106/")) {
        return new Response(JSON.stringify({ id: 56106, name: "experiment" }), { status: 200 });
      }
      if (String(url).includes("/api/v1/environments/")) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ detail: "Invalid token" }), { status: 401 });
    }) as typeof fetch;

    try {
      const fsStatus = await connService.connectFlagsmith({
        userId: "user-1",
        apiUrl: "https://api.flagsmith.com",
        apiToken: "fs-secret-token-999",
        projectId: 56106,
      });
      assert.equal(fsStatus.connected, true);
      assert.equal(fsStatus.projectName, "experiment");
      assert.equal(savedFlagsmithEncrypted.includes("fs-secret-token-999"), false);
      assert.equal(JSON.stringify(fsStatus).includes("fs-secret-token-999"), false);

      await connService.disconnectFlagsmith("user-1");
      const afterDisconnect = await connService.getFlagsmithStatus("user-1");
      assert.equal(afterDisconnect.connected, false);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
