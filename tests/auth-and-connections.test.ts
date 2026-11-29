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

function createInMemoryAuthRepo() {
  const usersById = new Map<string, User>();
  const usersByGitHubId = new Map<number, User>();
  const sessions = new Map<string, Session>();

  const repo: AuthRepository = {
    async upsertGitHubUser(input) {
      const existing = usersByGitHubId.get(input.githubId);
      if (existing) {
        const updated: User = {
          ...existing,
          githubUsername: input.githubUsername,
          githubDisplayName: input.githubDisplayName,
          githubAvatarUrl: input.githubAvatarUrl,
          email: input.email,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        };
        usersById.set(updated.id, updated);
        usersByGitHubId.set(updated.githubId, updated);
        return updated;
      }

      const created: User = {
        id: crypto.randomUUID(),
        githubId: input.githubId,
        githubUsername: input.githubUsername,
        githubDisplayName: input.githubDisplayName,
        githubAvatarUrl: input.githubAvatarUrl,
        email: input.email,
        onboardingCompleted: false,
        lastLoginAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      usersById.set(created.id, created);
      usersByGitHubId.set(created.githubId, created);
      return created;
    },
    async findUserById(id) {
      return usersById.get(id) ?? null;
    },
    async markOnboardingComplete(userId) {
      const u = usersById.get(userId);
      if (!u) throw new Error("User not found");
      const updated = { ...u, onboardingCompleted: true, updatedAt: new Date() };
      usersById.set(userId, updated);
      usersByGitHubId.set(updated.githubId, updated);
      return updated;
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
      const user = usersById.get(session.userId);
      if (!user) return null;
      return { ...session, user };
    },
    async deleteSessionByTokenHash(tokenHash) {
      sessions.delete(tokenHash);
    },
  };

  return { repo, usersById, sessions };
}

function extractCookiePair(
  setCookieHeader: string | string[] | number | undefined,
  name: string
): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : typeof setCookieHeader === "string"
      ? [setCookieHeader]
      : [];
  const match = list.find((c) => c.startsWith(`${name}=`));
  assert.ok(match, `Expected ${name} Set-Cookie header`);
  return match.split(";")[0]!;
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

describe("GitHub OAuth authentication, sessions, and replay protection", () => {
  it("handles new-user creation, existing-user username updates, replay protection, and logout", async () => {
    process.env.GITHUB_OAUTH_CLIENT_ID = "gh-oauth-client-id";
    process.env.GITHUB_OAUTH_CLIENT_SECRET = "gh-oauth-client-secret";
    process.env.FRONTEND_URL = "http://localhost:5173";

    let ghLoginName = "octocat";
    let shouldFailTokenExchange = false;
    let shouldFailProfileFetch = false;

    const mockFetch: typeof fetch = (async (url: string) => {
      if (String(url).includes("github.com/login/oauth/access_token")) {
        if (shouldFailTokenExchange) {
          return new Response(JSON.stringify({ error: "bad_verification_code", error_description: "Code expired" }), { status: 200 });
        }
        return new Response(JSON.stringify({ access_token: "ghu_mock_identity_token" }), { status: 200 });
      }
      if (String(url).includes("api.github.com/user")) {
        if (shouldFailProfileFetch) {
          return new Response(JSON.stringify({ message: "Server error" }), { status: 500 });
        }
        return new Response(
          JSON.stringify({
            id: 424242,
            login: ghLoginName,
            name: "The Octocat",
            avatar_url: "https://avatars.githubusercontent.com/u/424242",
            email: null, // Explicitly verify null email works
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const { repo, usersById, sessions } = createInMemoryAuthRepo();
    const authService = createAuthService({ authRepository: repo, fetchFn: mockFetch });
    const app = createApp({ authService });

    // Unauthenticated request rejected
    const unauth = await dispatchRequest(app, { method: "GET", url: "/api/auth/me" });
    assert.equal(unauth.status, 401);

    // Step 1: Start GitHub OAuth sets state cookie and redirects to github.com
    const startRes = await dispatchRequest(app, { method: "GET", url: "/api/auth/github" });
    assert.equal(startRes.status, 302);
    const location = String(startRes.headers.location);
    assert.ok(location.startsWith("https://github.com/login/oauth/authorize?"));
    assert.ok(location.includes("scope=read%3Auser"));
    const stateParam = new URL(location).searchParams.get("state")!;
    const oauthCookie = extractCookiePair(startRes.headers["set-cookie"], "flowpin_github_oauth");

    // Step 2: Denial redirects to /login?error=...
    const deniedRes = await dispatchRequest(app, {
      method: "GET",
      url: "/api/auth/github/callback?error=access_denied",
      headers: { cookie: oauthCookie },
    });
    assert.equal(deniedRes.status, 302);
    assert.ok(String(deniedRes.headers.location).includes("/login?error="));

    // Step 3: Invalid/missing state fails cleanly
    const badStateRes = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=c1&state=wrong-state`,
      headers: { cookie: oauthCookie },
    });
    assert.equal(badStateRes.status, 302);
    assert.ok(String(badStateRes.headers.location).includes("/login?error="));

    // Step 4: Valid callback creates new user with null email and redirects to /onboarding
    const cbRes1 = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=valid-code-1&state=${stateParam}`,
      headers: { cookie: oauthCookie },
    });
    assert.equal(cbRes1.status, 302);
    assert.equal(cbRes1.headers.location, "http://localhost:5173/onboarding");
    assert.equal(usersById.size, 1);
    const sessionCookie1 = extractCookiePair(cbRes1.headers["set-cookie"], "flowpin_session");

    // Replay with the same state must fail
    const replayRes = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=valid-code-1&state=${stateParam}`,
      headers: { cookie: oauthCookie },
    });
    assert.equal(replayRes.status, 302);
    assert.ok(String(replayRes.headers.location).includes("/login?error="));

    // /api/auth/me returns authenticated GitHub user
    const meRes = await dispatchRequest<{ data: { user: { githubId: number; githubUsername: string; onboardingCompleted: boolean } } }>(app, {
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie1 },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.githubId, 424242);
    assert.equal(meRes.body.data.user.githubUsername, "octocat");
    assert.equal(meRes.body.data.user.onboardingCompleted, false);

    // Complete onboarding persists
    const onbRes = await dispatchRequest<{ data: { user: { onboardingCompleted: boolean } } }>(app, {
      method: "POST",
      url: "/api/auth/onboarding/complete",
      headers: { cookie: sessionCookie1, "x-flowpin-csrf": "1" },
    });
    assert.equal(onbRes.status, 200);
    assert.equal(onbRes.body.data.user.onboardingCompleted, true);

    // Step 5: Existing user signs in again with updated GitHub username -> no duplicate account, rotates session
    ghLoginName = "octocat-renamed";
    const startRes2 = await dispatchRequest(app, { method: "GET", url: "/api/auth/github" });
    const stateParam2 = new URL(String(startRes2.headers.location)).searchParams.get("state")!;
    const oauthCookie2 = extractCookiePair(startRes2.headers["set-cookie"], "flowpin_github_oauth");

    const cbRes2 = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=valid-code-2&state=${stateParam2}`,
      headers: { cookie: `${oauthCookie2}; ${sessionCookie1}` },
    });
    assert.equal(cbRes2.status, 302);
    assert.equal(cbRes2.headers.location, "http://localhost:5173/");
    assert.equal(usersById.size, 1, "Must not create duplicate account for same githubId");
    const sessionCookie2 = extractCookiePair(cbRes2.headers["set-cookie"], "flowpin_session");
    assert.notEqual(sessionCookie1, sessionCookie2, "Must rotate session on login");

    // Previous session was invalidated during rotation
    const oldMe = await dispatchRequest(app, {
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sessionCookie1 },
    });
    assert.equal(oldMe.status, 401);

    // Logout invalidates active session
    const logoutRes = await dispatchRequest(app, {
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: sessionCookie2, "x-flowpin-csrf": "1" },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(sessions.size, 0);

    // Expired code / GitHub API failure handled safely
    shouldFailTokenExchange = true;
    const startRes3 = await dispatchRequest(app, { method: "GET", url: "/api/auth/github" });
    const stateParam3 = new URL(String(startRes3.headers.location)).searchParams.get("state")!;
    const oauthCookie3 = extractCookiePair(startRes3.headers["set-cookie"], "flowpin_github_oauth");
    const badCodeRes = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=bad-code&state=${stateParam3}`,
      headers: { cookie: oauthCookie3 },
    });
    assert.equal(badCodeRes.status, 302);
    assert.ok(String(badCodeRes.headers.location).includes("/login?error="));

    shouldFailTokenExchange = false;
    shouldFailProfileFetch = true;
    const startRes4 = await dispatchRequest(app, { method: "GET", url: "/api/auth/github" });
    const stateParam4 = new URL(String(startRes4.headers.location)).searchParams.get("state")!;
    const oauthCookie4 = extractCookiePair(startRes4.headers["set-cookie"], "flowpin_github_oauth");
    const badProfileRes = await dispatchRequest(app, {
      method: "GET",
      url: `/api/auth/github/callback?code=ok&state=${stateParam4}`,
      headers: { cookie: oauthCookie4 },
    });
    assert.equal(badProfileRes.status, 302);
    assert.ok(String(badProfileRes.headers.location).includes("/login?error="));
  });
});

describe("Cross-user authorization (IDOR protection)", () => {
  it("prevents User B from accessing User A's scans and workflow snapshots", async () => {
    const { repo } = createInMemoryAuthRepo();
    const authService = createAuthService({ authRepository: repo });

    const userA = await repo.upsertGitHubUser({
      githubId: 101,
      githubUsername: "user-a",
      githubDisplayName: "User A",
      githubAvatarUrl: null,
      email: null,
    });
    const userB = await repo.upsertGitHubUser({
      githubId: 202,
      githubUsername: "user-b",
      githubDisplayName: "User B",
      githubAvatarUrl: null,
      email: null,
    });

    const tokenA = "session-token-user-a";
    const tokenB = "session-token-user-b";
    const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
    await repo.createSession({ userId: userA.id, tokenHash: hash(tokenA), expiresAt: new Date(Date.now() + 3600_000) });
    await repo.createSession({ userId: userB.id, tokenHash: hash(tokenB), expiresAt: new Date(Date.now() + 3600_000) });

    const scansById = new Map<string, { id: string; userId?: string; repositoryFullName: string }>();
    const snapshotsById = new Map<string, { id: string; userId?: string }>();

    const scannerService = createScannerService({
      githubService: {
        async listInstalledRepositories() { return []; },
        async getRepositorySummary() {
          return {
            id: 1, name: "flowpin", fullName: "waqas60/flowpin", owner: "waqas60",
            private: false, defaultBranch: "main", branch: "main", htmlUrl: "",
            latestCommitSha: "abc123", latestCommitMessage: "msg", latestCommitDate: new Date().toISOString(),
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
            getRef: async () => ({ sha: "abc123" }),
            createBranch: async () => {},
            commitFiles: async () => ({ commitSha: "def456" }),
            findOpenPullRequest: async () => null,
            createPullRequest: async () => ({ number: 1, htmlUrl: "https://github.com/waqas60/flowpin/pull/1" }),
            deleteBranch: async () => {},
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
            id: rec.id, repositoryFullName: rec.repositoryFullName, branch: "main", commitSha: "abc123",
            status: "COMPLETED", filesScanned: 0, filesSkipped: 0,
            skippedBreakdown: { excluded: 0, tooLarge: 0, overCap: 0 },
            flagsmithStatus: "not_connected",
            truncated: false, errorMessage: null,
            totalReferences: 0, matchedReferences: 0, unmatchedReferences: 0,
            createdAt: new Date().toISOString(), completedAt: new Date().toISOString(),
            results: [], dependencies: [], dynamicWarnings: [], unusedFlags: [], staleCandidates: [],
          };
        },
        async failScan() {},
        async findByRepoAndCommit() { return null; },
        async findAllScans(_repo, pagination) {
          return Array.from(scansById.values())
            .filter((s) => !pagination?.userId || s.userId === pagination.userId)
            .map((s) => ({
              id: s.id, repositoryFullName: s.repositoryFullName, branch: "main", commitSha: "abc123",
              status: "COMPLETED" as const, filesScanned: 0, filesSkipped: 0,
              skippedBreakdown: { excluded: 0, tooLarge: 0, overCap: 0 },
              flagsmithStatus: "not_connected" as const,
              truncated: false, errorMessage: null,
              totalReferences: 0, matchedReferences: 0, unmatchedReferences: 0,
              createdAt: new Date().toISOString(), completedAt: new Date().toISOString(),
            }));
        },
        async findScanById(id, userId) {
          const rec = scansById.get(id);
          if (!rec || (userId && rec.userId !== userId)) return null;
          return {
            id: rec.id, repositoryFullName: rec.repositoryFullName, branch: "main", commitSha: "abc123",
            status: "COMPLETED", filesScanned: 0, filesSkipped: 0,
            skippedBreakdown: { excluded: 0, tooLarge: 0, overCap: 0 },
            flagsmithStatus: "not_connected",
            truncated: false, errorMessage: null,
            totalReferences: 0, matchedReferences: 0, unmatchedReferences: 0,
            createdAt: new Date().toISOString(), completedAt: new Date().toISOString(),
            results: [], dependencies: [], dynamicWarnings: [], unusedFlags: [], staleCandidates: [],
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
            id: 1, name: "flowpin", fullName: "waqas60/flowpin", owner: "waqas60",
            private: false, defaultBranch: "main", branch: "main", htmlUrl: "",
            latestCommitSha: "abc123", latestCommitMessage: "msg", latestCommitDate: new Date().toISOString(),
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
          snapshotsById.set(id, { id, userId: input.userId });
          return {
            id, workflowId: "wf", workflowName: input.workflowName, status: "ACTIVE",
            environmentId: input.flagsmithEnvId, branch: input.branch, commitSha: input.commitSha,
            repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
            flags: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null,
          };
        },
        async findSnapshots(filters) {
          return Array.from(snapshotsById.values())
            .filter((s) => !filters?.userId || s.userId === filters.userId)
            .map((s) => ({
              id: s.id, workflowId: "wf", workflowName: "wf", status: "ACTIVE" as const,
              environmentId: 1, branch: "main", commitSha: "abc",
              repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
              flags: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null,
            }));
        },
        async findSnapshotById(id, userId) {
          const s = snapshotsById.get(id);
          if (!s || (userId && s.userId !== userId)) return null;
          return {
            id: s.id, workflowId: "wf", workflowName: "wf", status: "ACTIVE",
            environmentId: 1, branch: "main", commitSha: "abc",
            repository: { id: 1, githubRepoId: 1, owner: "waqas60", name: "flowpin", fullName: "waqas60/flowpin", defaultBranch: "main", private: false, htmlUrl: null, lastCommitSha: null },
            flags: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null,
          };
        },
        async updateSnapshotStatus() { return null; },
        async findWorkflows() { return []; },
      },
    });

    const app = createApp({ authService, scannerService, workflowService });

    const scanA = await dispatchRequest<{ data: { id: string } }>(app, {
      method: "POST",
      url: "/api/scans",
      body: { owner: "waqas60", repo: "flowpin" },
      headers: { cookie: `flowpin_session=${tokenA}` },
    });
    assert.equal(scanA.status, 201);

    const snapA = await dispatchRequest<{ data: { id: string } }>(app, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 10, workflowName: "user-a-wf" },
      headers: { cookie: `flowpin_session=${tokenA}` },
    });
    assert.equal(snapA.status, 201);

    const scansB = await dispatchRequest<{ data: unknown[] }>(app, {
      method: "GET",
      url: "/api/scans",
      headers: { cookie: `flowpin_session=${tokenB}` },
    });
    assert.equal(scansB.status, 200);
    assert.equal(scansB.body.data.length, 0);

    const scanByIdB = await dispatchRequest(app, {
      method: "GET",
      url: `/api/scans/${scanA.body.data.id}`,
      headers: { cookie: `flowpin_session=${tokenB}` },
    });
    assert.equal(scanByIdB.status, 404);

    const snapByIdB = await dispatchRequest(app, {
      method: "GET",
      url: `/api/workflow/snapshots/${snapA.body.data.id}`,
      headers: { cookie: `flowpin_session=${tokenB}` },
    });
    assert.equal(snapByIdB.status, 404);
  });
});

describe("GitHub App installation & Flagsmith per-user encrypted connections", () => {
  it("generates GitHub App install URLs, encrypts Flagsmith tokens, and disconnects cleanly", async () => {
    process.env.FLOWPIN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
    process.env.GITHUB_APP_SLUG = "flowpin-app";

    let savedFlagsmithEncrypted = "";
    const flagsmithByUser = new Map<string, { apiUrl: string; encryptedApiToken: string; projectId: number; projectName: string | null }>();

    const connectionsRepo: ConnectionsRepository = {
      async upsertGitHubConnection(input) {
        return {
          connected: true,
          installationId: input.installationId ?? null,
          githubLogin: input.githubLogin,
          avatarUrl: input.avatarUrl ?? null,
          scope: input.scope ?? null,
          status: "CONNECTED",
          lastSyncedAt: new Date().toISOString(),
        };
      },
      async getGitHubConnection() { return null; },
      async getGitHubStatus() {
        return {
          connected: false, installationId: null, githubLogin: null,
          avatarUrl: null, scope: null, status: "DISCONNECTED", lastSyncedAt: null,
        };
      },
      async touchGitHubSync() {},
      async deleteGitHubConnection() {},
      async findUserIdsByGitHubInstallation() { return []; },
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

    const install = connService.startGitHubAppInstall("user-1");
    assert.ok(install.installUrl.startsWith("https://github.com/apps/flowpin-app/installations/new?state="));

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
