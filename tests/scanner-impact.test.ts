import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { FeatureFlag, Repository, Scan } from "@prisma/client";
import { createApp } from "../src/app.js";
import { createGitHubClient } from "../src/integrations/github/github.client.js";
import type { FlagsmithRepository } from "../src/repositories/flagsmith.repository.js";
import type { RepositoryRepository } from "../src/repositories/repository.repository.js";
import type { ScanRepository } from "../src/repositories/scan.repository.js";
import { createGitHubService } from "../src/services/github.service.js";
import { createScannerService } from "../src/services/scanner.service.js";
import type { ScanDetailDto } from "../src/types/scan.js";
import {
  extractFeatureFlagReferences,
  extractImportEdges,
  isSupportedSourceFile,
} from "../src/utils/codeAnalyzer.js";
import {
  createTestAuthService,
  dispatchRequest,
  TEST_AUTH_HEADERS,
} from "./helpers/dispatch.js";

describe("Source-code analyzer & dependency extractor", () => {
  it("excludes node_modules, dist, build, and non-source files", () => {
    assert.equal(isSupportedSourceFile("src/checkout.ts"), true);
    assert.equal(isSupportedSourceFile("app/flags.py"), true);
    assert.equal(isSupportedSourceFile("node_modules/pkg/index.js"), false);
    assert.equal(isSupportedSourceFile("dist/server.js"), false);
    assert.equal(isSupportedSourceFile("README.md"), false);
  });

  it("extracts explicit feature-flag call patterns with line numbers", () => {
    const code = [
      "// flagsmith.hasFeature('commented_out')",
      "const enabled = flagsmith.hasFeature('new_checkout');",
      "const label = getFeatureValue('banner_text');",
      "const flags = useFlags(['dark_mode', 'beta_ui']);",
    ].join("\n");

    const refs = extractFeatureFlagReferences(code);
    assert.deepEqual(
      refs.map((r) => ({ flagName: r.flagName, lineNumber: r.lineNumber })),
      [
        { flagName: "new_checkout", lineNumber: 2 },
        { flagName: "banner_text", lineNumber: 3 },
        { flagName: "dark_mode", lineNumber: 4 },
        { flagName: "beta_ui", lineNumber: 4 },
      ]
    );
  });

  it("resolves relative ESM .js specifiers to .ts files and CommonJS/Python imports", () => {
    const files = new Set([
      "src/flags.ts",
      "src/checkout.ts",
      "src/routes.ts",
      "legacy/helper.js",
      "legacy/entry.js",
    ]);

    const edges1 = extractImportEdges(
      "src/checkout.ts",
      'import { getFlag } from "./flags.js";',
      files
    );
    assert.deepEqual(edges1, [
      { sourceFile: "src/checkout.ts", targetFile: "src/flags.ts", importType: "es_import" },
    ]);

    const edges2 = extractImportEdges(
      "legacy/entry.js",
      'const h = require("./helper");',
      files
    );
    assert.deepEqual(edges2, [
      { sourceFile: "legacy/entry.js", targetFile: "legacy/helper.js", importType: "commonjs_require" },
    ]);
  });
});

describe("Scanner & dependency impact API routes", () => {
  it("scans a GitHub repository, separates matched/unmatched flags, and computes direct vs inferred impact", async () => {
    const repoFiles: Record<string, string> = {
      "src/flags.ts": "export const useNewCheckout = () => flagsmith.hasFeature('new_checkout');",
      "src/checkout.ts": "import { useNewCheckout } from './flags.js';\nexport const run = () => useNewCheckout();",
      "src/app.ts": "import { run } from './checkout.js';\nconst experimental = isFeatureEnabled('unknown_flag');\nrun();",
      "node_modules/ignored/index.js": "flagsmith.hasFeature('should_not_scan');",
    };

    const githubClient = createGitHubClient({
      config: {
        appId: "1",
        installationId: 2,
        privateKey: "key",
        defaultOwner: "waqas60",
        defaultRepo: "flowpin",
      },
      octokitFactory: async () => ({
        async request(route, params) {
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
              data: [{ sha: "scan-commit-sha", commit: { message: "scan", author: { date: "2026-11-28T10:00:00Z" } } }],
            };
          }
          if (route === "GET /repos/{owner}/{repo}/git/trees/{tree_sha}") {
            return {
              data: {
                truncated: false,
                tree: Object.keys(repoFiles).map((filePath) => ({
                  path: filePath,
                  type: "blob",
                  size: repoFiles[filePath]?.length ?? 10,
                  sha: "blob-sha",
                })),
              },
            };
          }
          if (route === "GET /repos/{owner}/{repo}/contents/{path}") {
            const content = repoFiles[String(params?.path)] ?? "";
            return {
              data: {
                type: "file",
                encoding: "base64",
                content: Buffer.from(content, "utf8").toString("base64"),
              },
            };
          }
          throw new Error(`Unexpected route: ${route}`);
        },
      }),
    });

    const repos = new Map<string, Repository>();
    const scans = new Map<string, ScanDetailDto>();

    const repositoryRepo: RepositoryRepository = {
      async upsert(data) {
        const record: Repository = {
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

    const flagsmithRepository: FlagsmithRepository = {
      async syncEnvironments() { return []; },
      async findEnvironmentByFlagsmithId() { return null; },
      async syncFeatures() { return []; },
      async upsertFeature() { throw new Error("unused"); },
      async findFeaturesByProject(): Promise<FeatureFlag[]> {
        return [
          {
            id: 77,
            flagsmithFeatureId: 1001,
            flagsmithProjectId: 42,
            name: "new_checkout",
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
        return {
          id,
          repositoryId: input.repositoryId,
          branch: input.branch,
          commitSha: input.commitSha,
          status: "PENDING",
          filesScanned: 0,
          filesSkipped: 0,
          truncated: false,
          errorMessage: null,
          createdAt: now,
          completedAt: null,
        } as Scan;
      },
      async completeScan(input) {
        const existing = scans.get(input.scanId);
        if (!existing) throw new Error("Missing scan");
        const matchedCount = input.results.filter((r) => r.matched).length;
        const detail: ScanDetailDto = {
          ...existing,
          status: "COMPLETED",
          filesScanned: input.filesScanned,
          filesSkipped: input.filesSkipped,
          truncated: input.truncated,
          totalReferences: input.results.length,
          matchedReferences: matchedCount,
          unmatchedReferences: input.results.length - matchedCount,
          completedAt: new Date().toISOString(),
          results: input.results.map((r, i) => ({ id: i + 1, ...r })),
          dependencies: input.dependencies,
        };
        scans.set(input.scanId, detail);
        return detail;
      },
      async failScan() {},
      async findByRepoAndCommit() { return null; },
      async findAllScans() {
        return Array.from(scans.values());
      },
      async findScanById(scanId) {
        return scans.get(scanId) ?? null;
      },
    };

    const scannerService = createScannerService({
      githubService: createGitHubService({ client: githubClient, repositoryRepo }),
      flagsmithService: {
        async getFeatures() {
          return [
            {
              id: 7,
              name: "new_checkout",
              description: null,
              type: "STANDARD",
              defaultEnabled: false,
              initialValue: null,
              createdDate: null,
              project: 42,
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

    const app = createApp({
      authService: createTestAuthService(),
      scannerService,
    });

    const scanRes = await dispatchRequest<{ success: boolean; data: ScanDetailDto }>(app, {
      method: "POST",
      url: "/api/scans",
      body: { owner: "waqas60", repo: "flowpin" },
      headers: TEST_AUTH_HEADERS,
    });

    assert.equal(scanRes.status, 201);
    assert.equal(scanRes.body.data.filesScanned, 3);
    assert.equal(scanRes.body.data.filesSkipped, 1);
    assert.equal(scanRes.body.data.matchedReferences, 1);
    assert.equal(scanRes.body.data.unmatchedReferences, 1);

    const impactRes = await dispatchRequest<{
      success: boolean;
      data: {
        impacts: Array<{
          flagName: string;
          matched: boolean;
          directFiles: string[];
          inferredImpactedFiles: Array<{ filePath: string; depth: number }>;
        }>;
      };
    }>(app, {
      method: "GET",
      url: `/api/scans/${scanRes.body.data.id}/impact`,
      headers: TEST_AUTH_HEADERS,
    });

    assert.equal(impactRes.status, 200);
    const checkoutImpact = impactRes.body.data.impacts.find(
      (i) => i.flagName === "new_checkout"
    );
    assert.ok(checkoutImpact);
    assert.equal(checkoutImpact.matched, true);
    assert.deepEqual(checkoutImpact.directFiles, ["src/flags.ts"]);
    assert.deepEqual(
      checkoutImpact.inferredImpactedFiles.map((f) => ({
        filePath: f.filePath,
        depth: f.depth,
      })),
      [
        { filePath: "src/checkout.ts", depth: 1 },
        { filePath: "src/app.ts", depth: 2 },
      ]
    );
  });
});
