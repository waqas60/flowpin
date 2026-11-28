import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Repository } from "@prisma/client";
import { getGitHubConfig, type GitHubConfig } from "../src/config/env.js";
import { createGitHubClient } from "../src/integrations/github/github.client.js";
import { createGitHubService } from "../src/services/github.service.js";
import { createFlagsmithClient } from "../src/integrations/flagsmith/flagsmith.client.js";
import { createFlagsmithService } from "../src/services/flagsmith.service.js";
import { createWorkflowService } from "../src/services/workflow.service.js";
import type { RepositoryRepository } from "../src/repositories/repository.repository.js";
import type { WorkflowRepository } from "../src/repositories/workflow.repository.js";
import { ConfigurationError, DatabaseError, GitHubApiError } from "../src/utils/errors.js";
import { createApp } from "../src/app.js";
import {
  createTestAuthService,
  dispatchRequest,
  TEST_AUTH_HEADERS,
} from "./helpers/dispatch.js";
import type { WorkflowSnapshotDto } from "../src/types/workflow.js";

const TEST_GITHUB_CONFIG: GitHubConfig = {
  appId: "12345",
  installationId: 67890,
  privateKey: "-----BEGIN PRIVATE KEY-----\nSECRET-KEY\n-----END PRIVATE KEY-----",
  defaultOwner: "waqas60",
  defaultRepo: "flowpin",
};

function makeJsonResponse(body: unknown, status = 200) {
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
    config: {
      baseUrl: "https://api.flagsmith.com",
      apiToken: "secret-flagsmith-token",
      projectId: "42",
      timeoutMs: 5000,
    },
    fetchFn: async (url) => {
      if (url.endsWith("/projects/42/")) {
        return makeJsonResponse({ id: 42, name: "FlowPin", uuid: "u-1", organisation: 1 });
      }
      if (url.includes("/environments/?project=42")) {
        return makeJsonResponse([{ id: 101, name: "Development", api_key: "env-secret-key", project: 42 }]);
      }
      if (url.endsWith("/projects/42/features/")) {
        return makeJsonResponse({
          results: [
            { id: 1, name: "new_checkout", type: "STANDARD", default_enabled: false, initial_value: null, project: 42 },
            { id: 2, name: "banner_text", type: "MULTIVARIATE", default_enabled: true, initial_value: "hello", project: 42 },
          ],
          next: null,
        });
      }
      return makeJsonResponse([
        { id: 901, feature: 1, environment: 101, enabled: true, feature_state_value: null },
        { id: 902, feature: 2, environment: 101, enabled: true, feature_state_value: "promo-v2" },
      ]);
    },
  });

  return createFlagsmithService({ client });
}

function createMockGitHubService({ commitSha = "abc123def456" }: { commitSha?: string | null } = {}) {
  const client = createGitHubClient({
    config: TEST_GITHUB_CONFIG,
    octokitFactory: async () => ({
      async request(route, params) {
        if (route === "GET /installation/repositories") {
          return {
            data: {
              repositories: [
                {
                  id: 99,
                  name: "flowpin",
                  full_name: "waqas60/flowpin",
                  owner: { login: "waqas60" },
                  private: false,
                  default_branch: "main",
                  html_url: "https://github.com/waqas60/flowpin",
                },
              ],
            },
          };
        }
        if (route === "GET /repos/{owner}/{repo}") {
          return {
            data: {
              id: 99,
              name: String(params?.repo ?? "flowpin"),
              full_name: `${params?.owner}/${params?.repo}`,
              owner: { login: String(params?.owner ?? "waqas60") },
              private: false,
              default_branch: "main",
              html_url: `https://github.com/${params?.owner}/${params?.repo}`,
            },
          };
        }
        if (route === "GET /repos/{owner}/{repo}/commits") {
          const shaSuffix = params?.sha && params.sha !== "main" ? `-${params.sha}` : "";
          return {
            data: commitSha
              ? [
                  {
                    sha: `${commitSha}${shaSuffix}`,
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

function createFakeRelationalRepositories() {
  const repos = new Map<string, Repository>();
  const snapshots = new Map<string, WorkflowSnapshotDto>();
  let nextRepoId = 1;

  const repositoryRepo: RepositoryRepository = {
    async upsert(data) {
      const existing = repos.get(data.fullName);
      const now = new Date();
      const record: Repository = {
        id: existing?.id ?? nextRepoId++,
        githubRepoId: data.githubRepoId ?? null,
        owner: data.owner,
        name: data.name,
        fullName: data.fullName,
        defaultBranch: data.defaultBranch,
        isPrivate: data.isPrivate,
        htmlUrl: data.htmlUrl ?? null,
        lastCommitSha: data.lastCommitSha ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      repos.set(data.fullName, record);
      return record;
    },
    async findByFullName(fullName) {
      return repos.get(fullName) ?? null;
    },
    async findAll() {
      return Array.from(repos.values());
    },
  };

  const workflowRepository: WorkflowRepository = {
    async createWorkflowAndSnapshot(input) {
      const repoRecord = Array.from(repos.values()).find(
        (r) => r.id === input.repositoryId
      );
      if (!repoRecord) throw new Error("Missing repository");

      const now = new Date().toISOString();
      const snapshot: WorkflowSnapshotDto = {
        id: randomUUID(),
        workflowId: randomUUID(),
        workflowName: input.workflowName,
        status: "ACTIVE",
        environmentId: input.flagsmithEnvId,
        branch: input.branch,
        commitSha: input.commitSha,
        repository: {
          id: repoRecord.id,
          githubRepoId: repoRecord.githubRepoId,
          owner: repoRecord.owner,
          name: repoRecord.name,
          fullName: repoRecord.fullName,
          defaultBranch: repoRecord.defaultBranch,
          htmlUrl: repoRecord.htmlUrl,
        },
        flags: structuredClone(input.flags),
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      snapshots.set(snapshot.id, snapshot);
      return structuredClone(snapshot);
    },
    async findSnapshots(filters = {}) {
      let list = Array.from(snapshots.values());
      if (filters.status) list = list.filter((s) => s.status === filters.status);
      if (filters.repositoryFullName) {
        list = list.filter((s) => s.repository.fullName === filters.repositoryFullName);
      }
      if (filters.branch) list = list.filter((s) => s.branch === filters.branch);
      if (filters.workflowId) list = list.filter((s) => s.workflowId === filters.workflowId);
      return list.reverse().map((s) => structuredClone(s));
    },
    async findSnapshotById(snapshotId) {
      const found = snapshots.get(snapshotId);
      return found ? structuredClone(found) : null;
    },
    async updateSnapshotStatus(snapshotId, status, completedAt) {
      const found = snapshots.get(snapshotId);
      if (!found) return null;
      found.status = status;
      found.updatedAt = new Date().toISOString();
      found.completedAt = completedAt ? completedAt.toISOString() : null;
      return structuredClone(found);
    },
    async findWorkflows() {
      return [];
    },
  };

  return { repositoryRepo, workflowRepository };
}

describe("GitHub config & client", () => {
  it("validates GitHub App environment variables with Zod", () => {
    assert.throws(
      () =>
        getGitHubConfig({
          GITHUB_APP_ID: "abc",
          GITHUB_INSTALLATION_ID: "1",
          GITHUB_PRIVATE_KEY_PATH: "k.pem",
        }),
      (err: unknown) =>
        err instanceof ConfigurationError && err.code === "INVALID_GITHUB_APP_ID"
    );

    assert.throws(
      () =>
        getGitHubConfig(
          {
            GITHUB_APP_ID: "123",
            GITHUB_INSTALLATION_ID: "456",
            GITHUB_PRIVATE_KEY_PATH: "missing.pem",
          },
          () => {
            throw new Error("ENOENT");
          }
        ),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "INVALID_GITHUB_PRIVATE_KEY"
    );
  });

  it("maps GitHub 401/403/404/429 errors without exposing private key", async () => {
    const cases = [
      { status: 401, expectedCode: "GITHUB_UNAUTHORIZED" },
      { status: 403, expectedCode: "GITHUB_FORBIDDEN" },
      { status: 404, expectedCode: "GITHUB_NOT_FOUND" },
      { status: 429, expectedCode: "GITHUB_RATE_LIMITED" },
    ];

    for (const tc of cases) {
      const client = createGitHubClient({
        config: TEST_GITHUB_CONFIG,
        octokitFactory: async () => ({
          async request() {
            const err = new Error(`fail ${TEST_GITHUB_CONFIG.privateKey}`) as Error & {
              status: number;
            };
            err.status = tc.status;
            throw err;
          },
        }),
      });

      await assert.rejects(
        () => client.getRepository({ owner: "waqas60", repo: "flowpin" }),
        (err: unknown) =>
          err instanceof GitHubApiError &&
          err.code === tc.expectedCode &&
          !err.message.includes("SECRET-KEY")
      );
    }
  });
});

describe("GitHub & Workflow routes", () => {
  it("persists workflow snapshots across simulated restarts and supports filtering & status updates", async () => {
    const { repositoryRepo, workflowRepository } = createFakeRelationalRepositories();
    const flagsmithService = createMockFlagsmithService();
    const githubService = createMockGitHubService();

    const authService = createTestAuthService();
    const app1 = createApp({
      authService,
      flagsmithService,
      githubService,
      workflowService: createWorkflowService({
        flagsmithService,
        githubService,
        workflowRepository,
        repositoryRepo,
      }),
      checkDbHealth: async () => ({ connected: true, provider: "postgresql", state: "connected" }),
    });

    const installed = await dispatchRequest<{ success: boolean; data: unknown[] }>(app1, {
      method: "GET",
      url: "/api/integrations/github/installations/repositories",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(installed.status, 200);
    assert.equal(installed.body.data.length, 1);

    const created = await dispatchRequest<{
      success: boolean;
      data: WorkflowSnapshotDto;
    }>(app1, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 101, workflowName: "deploy-v1", branch: "release" },
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.status, "ACTIVE");
    assert.equal(created.body.data.branch, "release");
    assert.equal(created.body.data.commitSha, "abc123def456-release");

    const snapshotId = created.body.data.id;

    // Simulate process restart with new Express app sharing the same repository
    const app2 = createApp({
      authService,
      flagsmithService,
      githubService,
      workflowService: createWorkflowService({
        flagsmithService,
        githubService,
        workflowRepository,
        repositoryRepo,
      }),
      checkDbHealth: async () => ({ connected: true, provider: "postgresql", state: "connected" }),
    });

    const fetched = await dispatchRequest<{ data: WorkflowSnapshotDto }>(app2, {
      method: "GET",
      url: `/api/workflow/snapshots/${snapshotId}`,
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.data.id, snapshotId);

    const completed = await dispatchRequest<{ data: WorkflowSnapshotDto }>(app2, {
      method: "PATCH",
      url: `/api/workflow/snapshots/${snapshotId}/complete`,
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.status, "COMPLETED");
    assert.ok(completed.body.data.completedAt);

    const filtered = await dispatchRequest<{ data: WorkflowSnapshotDto[] }>(app2, {
      method: "GET",
      url: "/api/workflow/snapshots?status=COMPLETED&repo=waqas60/flowpin",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.length, 1);
  });

  it("handles database errors and incomplete GitHub metadata cleanly", async () => {
    const { repositoryRepo, workflowRepository } = createFakeRelationalRepositories();
    const flagsmithService = createMockFlagsmithService();
    const incompleteGitHub = createMockGitHubService({ commitSha: null });
    const authService = createTestAuthService();

    const app = createApp({
      authService,
      flagsmithService,
      githubService: incompleteGitHub,
      workflowService: createWorkflowService({
        flagsmithService,
        githubService: incompleteGitHub,
        workflowRepository,
        repositoryRepo,
      }),
      checkDbHealth: async () => ({ connected: false, provider: "postgresql", state: "disconnected" }),
    });

    const healthRes = await dispatchRequest<{ status: string }>(app, {
      method: "GET",
      url: "/health",
    });
    assert.equal(healthRes.status, 503);
    assert.equal(healthRes.body.status, "degraded");

    const missingSha = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "POST",
      url: "/api/workflow/snapshots",
      body: { environmentId: 101 },
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(missingSha.status, 502);
    assert.equal(missingSha.body.error.code, "GITHUB_INCOMPLETE_METADATA");

    const dbFailApp = createApp({
      authService,
      flagsmithService,
      githubService: incompleteGitHub,
      workflowService: {
        ...createWorkflowService({
          flagsmithService,
          githubService: incompleteGitHub,
          workflowRepository,
          repositoryRepo,
        }),
        async listWorkflowSnapshots() {
          throw new DatabaseError("PostgreSQL unavailable", "DATABASE_UNAVAILABLE");
        },
      },
    });

    const dbRes = await dispatchRequest<{ error: { code: string } }>(dbFailApp, {
      method: "GET",
      url: "/api/workflow/snapshots",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(dbRes.status, 503);
    assert.equal(dbRes.body.error.code, "DATABASE_UNAVAILABLE");
  });
});
