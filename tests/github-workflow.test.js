import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getGitHubConfig } from "../utils/github.config.js";
import { createGitHubClient } from "../clients/github.client.js";
import { createGitHubService } from "../services/github.service.js";
import { createFlagsmithClient } from "../clients/flagsmith.client.js";
import { createFlagsmithService } from "../services/flagsmith.service.js";
import { ConfigurationError, DatabaseError, GitHubApiError } from "../utils/errors.js";
import { createApp } from "../index.js";
import { dispatchRequest } from "./helpers/dispatch.js";

const TEST_GITHUB_CONFIG = {
  appId: "12345",
  installationId: 67890,
  privateKey: "-----BEGIN PRIVATE KEY-----\nSECRET-KEY\n-----END PRIVATE KEY-----",
  defaultOwner: "waqas60",
  defaultRepo: "flowpin",
};

const TEST_FLAGSMITH_CONFIG = {
  baseUrl: "https://api.flagsmith.com",
  apiToken: "secret-flagsmith-token",
  projectId: "42",
  timeoutMs: 5000,
};

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

function createMockFlagsmithService() {
  const client = createFlagsmithClient({
    config: TEST_FLAGSMITH_CONFIG,
    fetchFn: async (url) => {
      if (url.endsWith("/projects/42/")) {
        return makeJsonResponse({ id: 42, name: "FlowPin", uuid: "u-1", organisation: 1 });
      }
      if (url.includes("/environments/?project=42")) {
        return makeJsonResponse([
          { id: 101, name: "Development", api_key: "env-secret-key", project: 42 },
        ]);
      }
      if (url.endsWith("/projects/42/features/")) {
        return makeJsonResponse({
          count: 2,
          next: null,
          results: [
            { id: 1, name: "new_checkout", type: "STANDARD", default_enabled: false, initial_value: null },
            { id: 2, name: "banner_text", type: "MULTIVARIATE", default_enabled: true, initial_value: "hello" },
          ],
        });
      }
      if (url.endsWith("/featurestates/")) {
        return makeJsonResponse([
          { id: 901, feature: 1, environment: 101, enabled: true, feature_state_value: null },
          { id: 902, feature: 2, environment: 101, enabled: true, feature_state_value: "promo-v2" },
        ]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  return createFlagsmithService({ client });
}

function createMockGitHubService({ commitSha = "abc123def456" } = {}) {
  const client = createGitHubClient({
    config: TEST_GITHUB_CONFIG,
    octokitFactory: async () => ({
      async request(route, params) {
        if (route === "GET /repos/{owner}/{repo}") {
          return {
            data: {
              id: 99,
              name: params.repo,
              full_name: `${params.owner}/${params.repo}`,
              owner: { login: params.owner },
              private: false,
              default_branch: "main",
              html_url: `https://github.com/${params.owner}/${params.repo}`,
            },
          };
        }
        if (route === "GET /repos/{owner}/{repo}/commits") {
          return {
            data: commitSha
              ? [
                  {
                    sha: `${commitSha}${params.sha && params.sha !== "main" ? `-${params.sha}` : ""}`,
                    commit: {
                      message: "feat: initial commit",
                      author: { date: "2026-11-28T10:00:00Z" },
                    },
                  },
                ]
              : [],
          };
        }
        if (route === "GET /repos/{owner}/{repo}/branches") {
          return {
            data: [{ name: "main", commit: { sha: "abc123def456" }, protected: true }],
          };
        }
        throw new Error(`Unexpected route: ${route}`);
      },
    }),
  });

  return createGitHubService({ client });
}

/**
 * Simulates a persistent database store across separate application instances.
 */
function createFakePersistentStore() {
  const rows = new Map();
  return {
    createRepository() {
      return {
        async create(snapshotData) {
          const now = new Date().toISOString();
          const stored = structuredClone({
            ...snapshotData,
            createdAt: now,
            updatedAt: now,
            completedAt: snapshotData.completedAt
              ? new Date(snapshotData.completedAt).toISOString()
              : null,
          });
          rows.set(stored.id, stored);
          return structuredClone(stored);
        },
        async findAll({ status, repositoryFullName } = {}) {
          let results = Array.from(rows.values());
          if (status) {
            results = results.filter((item) => item.status === status);
          }
          if (repositoryFullName) {
            results = results.filter(
              (item) => item.repository.fullName === repositoryFullName
            );
          }
          return results.reverse().map((item) => structuredClone(item));
        },
        async findBySnapshotId(snapshotId) {
          const item = rows.get(snapshotId);
          return item ? structuredClone(item) : null;
        },
        async updateStatus(snapshotId, { status, completedAt }) {
          const existing = rows.get(snapshotId);
          if (!existing) return null;
          existing.status = status;
          existing.updatedAt = new Date().toISOString();
          if (completedAt !== undefined) {
            existing.completedAt =
              completedAt instanceof Date ? completedAt.toISOString() : completedAt;
          }
          return structuredClone(existing);
        },
      };
    },
  };
}

describe("GitHub config validation", () => {
  it("validates GITHUB_APP_ID, GITHUB_INSTALLATION_ID, and private key file", () => {
    assert.throws(
      () => getGitHubConfig({ GITHUB_APP_ID: "abc", GITHUB_INSTALLATION_ID: "1", GITHUB_PRIVATE_KEY_PATH: "k.pem" }),
      (err) => err instanceof ConfigurationError && err.code === "INVALID_GITHUB_APP_ID"
    );

    assert.throws(
      () => getGitHubConfig({ GITHUB_APP_ID: "123", GITHUB_INSTALLATION_ID: "0", GITHUB_PRIVATE_KEY_PATH: "k.pem" }),
      (err) => err instanceof ConfigurationError && err.code === "INVALID_GITHUB_INSTALLATION_ID"
    );

    assert.throws(
      () =>
        getGitHubConfig(
          { GITHUB_APP_ID: "123", GITHUB_INSTALLATION_ID: "456", GITHUB_PRIVATE_KEY_PATH: "missing.pem" },
          {
            readFile: () => {
              throw new Error("ENOENT");
            },
          }
        ),
      (err) => err instanceof ConfigurationError && err.code === "INVALID_GITHUB_PRIVATE_KEY"
    );
  });
});

describe("GitHub API client & service", () => {
  it("retrieves normalized repository summary (with branch selection) and branch list without leaking private keys", async () => {
    const githubService = createMockGitHubService();

    const summary = await githubService.getRepositorySummary({ branch: "release" });
    assert.deepEqual(summary, {
      id: 99,
      name: "flowpin",
      fullName: "waqas60/flowpin",
      owner: "waqas60",
      private: false,
      defaultBranch: "main",
      branch: "release",
      htmlUrl: "https://github.com/waqas60/flowpin",
      latestCommitSha: "abc123def456-release",
      latestCommitMessage: "feat: initial commit",
      latestCommitDate: "2026-11-28T10:00:00Z",
    });

    const branches = await githubService.listBranches();
    assert.deepEqual(branches, [
      { name: "main", commitSha: "abc123def456", protected: true },
    ]);
  });

  it("maps Octokit 401, 403, 404, 429, and network errors to GitHubApiError", async () => {
    const cases = [
      { status: 401, expectedStatus: 401, expectedCode: "GITHUB_UNAUTHORIZED" },
      { status: 403, expectedStatus: 403, expectedCode: "GITHUB_FORBIDDEN" },
      { status: 404, expectedStatus: 404, expectedCode: "GITHUB_NOT_FOUND" },
      { status: 429, expectedStatus: 429, expectedCode: "GITHUB_RATE_LIMITED" },
      { status: undefined, expectedStatus: 502, expectedCode: "GITHUB_NETWORK_ERROR" },
    ];

    for (const testCase of cases) {
      const client = createGitHubClient({
        config: TEST_GITHUB_CONFIG,
        octokitFactory: async () => ({
          async request() {
            const err = new Error(`fail ${TEST_GITHUB_CONFIG.privateKey}`);
            if (testCase.status) err.status = testCase.status;
            throw err;
          },
        }),
      });

      await assert.rejects(
        () => client.getRepository({ owner: "waqas60", repo: "flowpin" }),
        (err) =>
          err instanceof GitHubApiError &&
          err.statusCode === testCase.expectedStatus &&
          err.code === testCase.expectedCode &&
          !err.message.includes("SECRET-KEY")
      );
    }
  });
});

describe("GitHub & FlowPin persistent workflow routes", () => {
  it("exposes GitHub repository and branch routes with query validation", async () => {
    const store = createFakePersistentStore();
    const app = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService(),
      snapshotRepository: store.createRepository(),
    });

    const repoRes = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/github/repository",
    });
    assert.equal(repoRes.status, 200);
    assert.equal(repoRes.body.success, true);
    assert.equal(repoRes.body.data.latestCommitSha, "abc123def456");

    const branchesRes = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/github/branches?owner=waqas60&repo=flowpin",
    });
    assert.equal(branchesRes.status, 200);
    assert.equal(branchesRes.body.data.length, 1);

    const invalidQuery = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/github/repository?owner=waqas60",
    });
    assert.equal(invalidQuery.status, 400);
    assert.equal(invalidQuery.body.error.code, "VALIDATION_ERROR");
  });

  it("persists snapshots across simulated app restarts and supports status updates & completion", async () => {
    const store = createFakePersistentStore();

    const appInstance1 = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService(),
      snapshotRepository: store.createRepository(),
    });

    const contextRes = await dispatchRequest(appInstance1, {
      method: "GET",
      url: "/api/workflow/context",
    });
    assert.equal(contextRes.status, 200);
    assert.equal(contextRes.body.data.flagsmith.project.name, "FlowPin");
    assert.equal(contextRes.body.data.repository.fullName, "waqas60/flowpin");

    const startRes = await dispatchRequest(appInstance1, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 101, workflowName: "checkout-deploy", branch: "release" },
    });
    assert.equal(startRes.status, 201);
    assert.equal(startRes.body.data.status, "active");
    assert.equal(startRes.body.data.repository.branch, "release");
    assert.equal(startRes.body.data.repository.commitSha, "abc123def456-release");
    assert.deepEqual(startRes.body.data.flags.new_checkout, {
      featureId: 1,
      type: "STANDARD",
      enabled: true,
      value: null,
    });

    const snapshotId = startRes.body.data.id;

    // Simulate server restart with a brand-new Express app & service instance sharing the store
    const appInstance2 = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService(),
      snapshotRepository: store.createRepository(),
    });

    const getRes = await dispatchRequest(appInstance2, {
      method: "GET",
      url: `/api/workflow/snapshots/${snapshotId}`,
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.id, snapshotId);

    const statusUpdateRes = await dispatchRequest(appInstance2, {
      method: "PATCH",
      url: `/api/workflow/snapshots/${snapshotId}/status`,
      body: { status: "failed" },
    });
    assert.equal(statusUpdateRes.status, 200);
    assert.equal(statusUpdateRes.body.data.status, "failed");
    assert.equal(statusUpdateRes.body.data.completedAt, null);

    const completeRes = await dispatchRequest(appInstance2, {
      method: "PATCH",
      url: `/api/workflow/snapshots/${snapshotId}/complete`,
    });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.status, "completed");
    assert.ok(completeRes.body.data.completedAt);

    const listRes = await dispatchRequest(appInstance2, {
      method: "GET",
      url: "/api/workflow/snapshots?status=completed",
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);

    const serialized = JSON.stringify(listRes.body);
    assert.equal(serialized.includes("secret-flagsmith-token"), false);
    assert.equal(serialized.includes("env-secret-key"), false);
    assert.equal(serialized.includes("SECRET-KEY"), false);
  });

  it("validates workflow snapshot inputs, rejects incomplete GitHub metadata, and propagates database errors", async () => {
    const store = createFakePersistentStore();
    const app = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService(),
      snapshotRepository: store.createRepository(),
    });

    const badBody = await dispatchRequest(app, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: -5, branch: "has spaces" },
    });
    assert.equal(badBody.status, 400);
    assert.equal(badBody.body.error.code, "VALIDATION_ERROR");

    const badStatus = await dispatchRequest(app, {
      method: "PATCH",
      url: "/api/workflow/snapshots/11111111-1111-4111-8111-111111111111/status",
      body: { status: "unknown" },
    });
    assert.equal(badStatus.status, 400);
    assert.equal(badStatus.body.error.code, "VALIDATION_ERROR");

    const badUuid = await dispatchRequest(app, {
      method: "GET",
      url: "/api/workflow/snapshots/not-a-uuid",
    });
    assert.equal(badUuid.status, 400);
    assert.equal(badUuid.body.error.code, "INVALID_PARAMETER");

    const notFound = await dispatchRequest(app, {
      method: "GET",
      url: "/api/workflow/snapshots/11111111-1111-4111-8111-111111111111",
    });
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.error.code, "SNAPSHOT_NOT_FOUND");

    const incompleteGitHubApp = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService({ commitSha: null }),
      snapshotRepository: store.createRepository(),
    });
    const missingShaRes = await dispatchRequest(incompleteGitHubApp, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 101 },
    });
    assert.equal(missingShaRes.status, 502);
    assert.equal(missingShaRes.body.error.code, "GITHUB_INCOMPLETE_METADATA");

    const failingDbApp = createApp({
      flagsmithService: createMockFlagsmithService(),
      githubService: createMockGitHubService(),
      snapshotRepository: {
        async findAll() {
          throw new DatabaseError("Database connection is not ready", "DATABASE_UNAVAILABLE");
        },
      },
    });
    const dbErrorRes = await dispatchRequest(failingDbApp, {
      method: "GET",
      url: "/api/workflow/snapshots",
    });
    assert.equal(dbErrorRes.status, 503);
    assert.equal(dbErrorRes.body.error.code, "DATABASE_UNAVAILABLE");
  });
});
