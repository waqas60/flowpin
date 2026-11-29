import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeAndReportPullRequest,
  generateFlagScenarios,
} from "../src/services/pullRequestAnalysis.service.js";
import { createGitHubClient } from "../src/integrations/github/github.client.js";

describe("Pull request flag analysis", () => {
  it("plans deterministic binary pairwise coverage and reports when capped", () => {
    const plan = generateFlagScenarios(["search", "checkout", "profile"]);
    assert.equal(plan.pairwiseCoverageComplete, true);

    for (let first = 0; first < 3; first += 1) {
      for (let second = first + 1; second < 3; second += 1) {
        for (const firstValue of [false, true]) {
          for (const secondValue of [false, true]) {
            assert.ok(plan.scenarios.some((scenario) => {
              const values = Object.values(scenario.overrides);
              return values[first] === firstValue && values[second] === secondValue;
            }));
          }
        }
      }
    }

    const capped = generateFlagScenarios(
      ["a", "b", "c", "d", "e", "f", "g"],
      4
    );
    assert.equal(capped.scenarios.length, 4);
    assert.equal(capped.pairwiseCoverageComplete, false);
  });

  it("maps changed-code flags to related tests and publishes an honest neutral check", async () => {
    const checks: Array<{ conclusion: string; title: string; summary: string }> = [];
    const files: Record<string, string> = {
      "src/checkout.ts": 'export const enabled = flagsmith.hasFeature("new_checkout");',
      "src/checkout.test.ts":
        'import { enabled } from "./checkout.js";\ntest("checkout", () => { flagsmith.hasFeature("new_checkout"); });',
      "src/profile.test.ts": 'test("profile", () => {});',
    };
    const result = await analyzeAndReportPullRequest({
      owner: "owner",
      repo: "repo",
      pullNumber: 8,
      headSha: "head-sha",
      client: {
        async listPullRequestFiles() {
          return [
            { filename: "src/checkout.ts", status: "modified", additions: 1, deletions: 0 },
          ];
        },
        async getRepositoryTree() {
          return {
            entries: Object.keys(files).map((path) => ({
              path,
              type: "blob" as const,
              size: files[path]?.length ?? 0,
              sha: "blob-sha",
            })),
            truncated: false,
          };
        },
        async getFileContent({ path }) {
          const content = files[path];
          if (content === undefined) throw new Error(`Missing test fixture: ${path}`);
          return content;
        },
        async createCheckRun(params) {
          checks.push({
            conclusion: params.conclusion,
            title: params.title,
            summary: params.summary,
          });
          return { id: 1, htmlUrl: "https://github.com/owner/repo/runs/1" };
        },
      },
      flagsmithService: {
        async getFeatures() {
          return [{
            id: 1,
            name: "new_checkout",
            description: null,
            type: "STANDARD",
            defaultEnabled: false,
            initialValue: null,
            createdDate: null,
            project: 1,
            isArchived: false,
            tags: [],
          }];
        },
      },
    });

    assert.deepEqual(result.analysis.detectedFlags.map((flag) => flag.name), ["new_checkout"]);
    assert.deepEqual(result.analysis.detectedFlags[0]?.tests, ["src/checkout.test.ts"]);
    assert.equal(result.analysis.pairwiseCoverageComplete, true);
    assert.equal(checks.length, 1);
    assert.equal(checks[0]?.conclusion, "neutral");
    assert.match(checks[0]?.title ?? "", /tests not run/i);
    assert.match(checks[0]?.summary ?? "", /isolated, credential-free runner is not configured/);
  });

  it("uses the GitHub pull-request files and check-run APIs with bounded pagination", async () => {
    const calls: Array<{ route: string; params: Record<string, unknown> | undefined }> = [];
    const client = createGitHubClient({
      config: {
        appId: "1",
        installationId: 2,
        privateKey: "test",
        defaultOwner: "owner",
        defaultRepo: "repo",
      },
      octokitFactory: async () => ({
        async request(route, params) {
          calls.push({ route, params });
          if (route === "GET /repos/{owner}/{repo}/pulls/{pull_number}/files") {
            return {
              data: [{ filename: "src/checkout.ts", status: "modified", additions: 1, deletions: 0 }],
            };
          }
          return { data: { id: 21, html_url: "https://github.com/owner/repo/runs/21" } };
        },
      }),
    });

    const listPullRequestFiles = client.listPullRequestFiles;
    const createCheckRun = client.createCheckRun;
    assert.ok(listPullRequestFiles);
    assert.ok(createCheckRun);
    const files = await listPullRequestFiles.call(client, {
      owner: "owner",
      repo: "repo",
      pullNumber: 8,
    });
    const check = await createCheckRun.call(client, {
      owner: "owner",
      repo: "repo",
      name: "FlowPin flag analysis",
      headSha: "head-sha",
      conclusion: "neutral",
      title: "Static analysis complete; tests not run",
      summary: "Tests were not executed.",
    });

    assert.equal(files.length, 1);
    assert.equal(calls[0]?.params?.page, 1);
    assert.equal(calls[0]?.params?.per_page, 100);
    assert.equal(calls[1]?.route, "POST /repos/{owner}/{repo}/check-runs");
    assert.equal(calls[1]?.params?.status, "completed");
    assert.equal(calls[1]?.params?.conclusion, "neutral");
    assert.equal(check.htmlUrl, "https://github.com/owner/repo/runs/21");
  });
});
