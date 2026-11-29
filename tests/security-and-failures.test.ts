import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { FeatureFlag, Repository, Scan } from "@prisma/client";
import { createApp } from "../src/app.js";
import { createGitHubClient } from "../src/integrations/github/github.client.js";
import { createRateLimitMiddleware } from "../src/middlewares/security.middleware.js";
import type { FlagsmithRepository } from "../src/repositories/flagsmith.repository.js";
import type { RepositoryRepository } from "../src/repositories/repository.repository.js";
import type { ScanRepository } from "../src/repositories/scan.repository.js";
import { createGitHubService } from "../src/services/github.service.js";
import { createScannerService } from "../src/services/scanner.service.js";
import type { ScanDetailDto } from "../src/types/scan.js";
import {
  createTestAuthService,
  dispatchRequest,
  TEST_AUTH_HEADERS,
} from "./helpers/dispatch.js";

describe("Security headers, rate limiting, and input sanitization", () => {
  it("sets defensive HTTP security headers and disables X-Powered-By", async () => {
    const app = createApp({
      checkDbHealth: async () => ({
        connected: true,
        provider: "postgresql",
        state: "connected",
      }),
    });

    const res = await dispatchRequest(app, { method: "GET", url: "/health" });
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["referrer-policy"], "no-referrer");
    assert.equal(res.headers["x-powered-by"], undefined);
  });

  it("enforces rate limiting when NODE_ENV is not test", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const limiter = createRateLimitMiddleware({ windowMs: 60_000, maxRequests: 2 });
      const statuses: number[] = [];
      let nextCalls = 0;

      const makeRes = () =>
        ({
          status(code: number) {
            statuses.push(code);
            return {
              json() {
                return undefined;
              },
            };
          },
        }) as unknown as Response;

      const req = { ip: "10.0.0.1" } as unknown as Request;
      limiter(req, makeRes(), () => { nextCalls += 1; });
      limiter(req, makeRes(), () => { nextCalls += 1; });
      limiter(req, makeRes(), () => { nextCalls += 1; });

      assert.equal(nextCalls, 2);
      assert.deepEqual(statuses, [429]);
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }
  });

  it("rejects path traversal in GitHub query parameters", async () => {
    const app = createApp({ authService: createTestAuthService() });
    const res = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "GET",
      url: "/api/integrations/github/repository?owner=..&repo=flowpin",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  });

  it("forwards limit and offset to scannerService.listScans and validates bounds", async () => {
    let capturedPagination: { limit?: number; offset?: number } | undefined;
    const app = createApp({
      authService: createTestAuthService(),
      scannerService: {
        async runScan() { throw new Error("unused"); },
        async listScans(_repo, pagination) {
          capturedPagination = pagination;
          return [];
        },
        async getScanById() { throw new Error("unused"); },
        async getScanImpact() { throw new Error("unused"); },
      },
    });

    const okRes = await dispatchRequest(app, {
      method: "GET",
      url: "/api/scans?limit=5&offset=10",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(capturedPagination, { limit: 5, offset: 10 });

    const badRes = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "GET",
      url: "/api/scans?limit=0",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.error.code, "VALIDATION_ERROR");
  });
});

describe("Scanner failure handling & case-sensitive Flagsmith matching", () => {
  it("marks scan FAILED with sanitized error message when file reads fail, and allows subsequent scan", async () => {
    let shouldFailContent = true;
    const failedCalls: Array<{ scanId: string; message: string }> = [];
    const scans = new Map<string, ScanDetailDto>();

    const githubClient = createGitHubClient({
      config: {
        appId: "1",
        installationId: 2,
        privateKey: "key",
        defaultOwner: "waqas60",
        defaultRepo: "flowpin",
      },
      octokitFactory: async () => ({
        async request(route) {
          if (route === "GET /repos/{owner}/{repo}") {
            return {
              data: {
                id: 99,
                name: "flowpin",
                full_name: "waqas60/flowpin",
                owner: { login: "waqas60" },
                private: false,
                default_branch: "main",
                html_url: "https://github.com/waqas60/flowpin",
              },
            };
          }
          if (route === "GET /repos/{owner}/{repo}/commits") {
            return {
              data: [{ sha: "sha-1", commit: { message: "msg", author: { date: "2026-11-28T10:00:00Z" } } }],
            };
          }
          if (route === "GET /repos/{owner}/{repo}/git/trees/{tree_sha}") {
            return {
              data: {
                truncated: false,
                tree: [{ path: "src/app.ts", type: "blob", size: 50, sha: "blob-1" }],
              },
            };
          }
          if (route === "GET /repos/{owner}/{repo}/contents/{path}") {
            if (shouldFailContent) {
              const err = new Error("Forbidden") as Error & { status: number };
              err.status = 403;
              throw err;
            }
            const code = [
              "const a = flagsmith.hasFeature('show_demo_btn');",
              "const b = flagsmith.hasFeature('Show_Demo_Btn');",
            ].join("\n");
            return {
              data: {
                type: "file",
                encoding: "base64",
                content: Buffer.from(code, "utf8").toString("base64"),
              },
            };
          }
          throw new Error(`Unexpected route: ${route}`);
        },
      }),
    });

    const repositoryRepo: RepositoryRepository = {
      async upsert(data) {
        return {
          id: 1,
          githubRepoId: data.githubRepoId ?? null,
          owner: data.owner,
          name: data.name,
          fullName: data.fullName,
          defaultBranch: data.defaultBranch,
          isPrivate: data.isPrivate,
          htmlUrl: data.htmlUrl ?? null,
          lastCommitSha: data.lastCommitSha ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as Repository;
      },
      async findByFullName() { return null; },
      async findAll() { return []; },
    };

    const flagsmithRepository: FlagsmithRepository = {
      async syncEnvironments() { return []; },
      async findEnvironmentByFlagsmithId() { return null; },
      async syncFeatures() { return []; },
      async upsertFeature() { throw new Error("unused"); },
      async findFeaturesByProject(): Promise<FeatureFlag[]> {
        return [
          {
            id: 10,
            flagsmithFeatureId: 303920,
            flagsmithProjectId: 56106,
            name: "show_demo_btn",
            description: null,
            type: "STANDARD",
            defaultEnabled: true,
            initialValue: null,
            isArchived: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ];
      },
    };

    const scanRepository: ScanRepository = {
      async createScan(input) {
        const id = randomUUID();
        const now = new Date();
        scans.set(id, {
          id,
          repositoryFullName: "waqas60/flowpin",
          branch: input.branch,
          commitSha: input.commitSha,
          status: "PENDING",
          filesScanned: 0,
          filesSkipped: 0,
          skippedBreakdown: { excluded: 0, tooLarge: 0, overCap: 0 },
          flagsmithStatus: "not_connected",
          truncated: false,
          errorMessage: null,
          totalReferences: 0,
          matchedReferences: 0,
          unmatchedReferences: 0,
          createdAt: now.toISOString(),
          completedAt: null,
          results: [],
          dependencies: [],
          dynamicWarnings: [],
          unusedFlags: [],
          staleCandidates: [],
        });
        return { id, ...input, status: "PENDING" } as unknown as Scan;
      },
      async completeScan(input) {
        const existing = scans.get(input.scanId);
        if (!existing) throw new Error("Missing");
        const detail: ScanDetailDto = {
          ...existing,
          status: "COMPLETED",
          filesScanned: input.filesScanned,
          filesSkipped: input.filesSkipped,
          totalReferences: input.results.length,
          matchedReferences: input.results.filter((r) => r.matched).length,
          unmatchedReferences: input.results.filter((r) => !r.matched).length,
          results: input.results.map((r, i) => ({ id: i + 1, ...r })),
          dependencies: input.dependencies,
        };
        scans.set(input.scanId, detail);
        return detail;
      },
      async failScan(scanId, message) {
        failedCalls.push({ scanId, message });
      },
      async findByRepoAndCommit() { return null; },
      async findAllScans() { return []; },
      async findScanById(id) { return scans.get(id) ?? null; },
    };

    const scannerService = createScannerService({
      githubService: createGitHubService({ client: githubClient, repositoryRepo }),
      flagsmithService: {
        async getFeatures() {
          return [
            {
              id: 10,
              name: "Demo_Flag",
              description: null,
              type: "STANDARD",
              defaultEnabled: false,
              initialValue: null,
              createdDate: null,
              project: 56106,
              isArchived: false,
              tags: [],
            },
          ];
        },
        async getEnvironments() {
          return [];
        },
      } as never,
      flagsmithRepository,
      repositoryRepo,
      scanRepository,
    });

    await assert.rejects(
      () => scannerService.runScan({ owner: "waqas60", repo: "flowpin" }),
      /Failed to retrieve readable source files/
    );
    assert.equal(failedCalls.length, 1);
    assert.equal(failedCalls[0]?.message.includes("C:\\"), false);

    // Subsequent scan recovers cleanly and enforces case-sensitive Flagsmith matching
    shouldFailContent = false;
    const second = await scannerService.runScan({ owner: "waqas60", repo: "flowpin" });
    assert.equal(second.status, "COMPLETED");
    assert.equal(second.matchedReferences, 1);
    assert.equal(second.unmatchedReferences, 1);
  });
});

describe("Frontend API client contract", () => {
  it("parses success and error payloads cleanly", async () => {
    const prevFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    (globalThis as { fetch: unknown }).fetch = async (url: string) => {
      requestedUrls.push(url);
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              status: "success",
              message: "ok",
              database: { connected: true, provider: "postgresql", state: "connected" },
            };
          },
        };
      }
      if (url.includes("limit=5&offset=10")) {
        return {
          ok: true,
          status: 200,
          async json() {
            return { success: true, data: [] };
          },
        };
      }
      return {
        ok: false,
        status: 503,
        async json() {
          return {
            success: false,
            error: { code: "DATABASE_UNAVAILABLE", message: "DB offline" },
          };
        },
      };
    };

    try {
      const apiUrl = new URL("../frontend/src/api/flowpinApi.ts", import.meta.url).href;
      const { flowpinApi, ApiClientError } = (await import(apiUrl)) as {
        flowpinApi: {
          getHealth: () => Promise<{ database: { connected: boolean } }>;
          listScans: (params?: { limit?: number; offset?: number }) => Promise<unknown>;
        };
        ApiClientError: new (...args: unknown[]) => Error & { code: string; status: number };
      };
      const health = await flowpinApi.getHealth();
      assert.equal(health.database.connected, true);

      await flowpinApi.listScans({ limit: 5, offset: 10 });
      assert.ok(requestedUrls.some((u) => u.endsWith("/api/scans?limit=5&offset=10")));

      await assert.rejects(
        () => flowpinApi.listScans(),
        (err: unknown) =>
          err instanceof ApiClientError &&
          err.code === "DATABASE_UNAVAILABLE" &&
          err.status === 503
      );
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
