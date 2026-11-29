import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScanDetail, ScanImpact } from "../frontend/src/types/api.js";
import {
  TERM_EXPLANATIONS,
  buildDeveloperGuidance,
  buildGitHubFileUrl,
  buildOverviewSummary,
  computeReportStats,
  describeDetectionMethod,
} from "../frontend/src/utils/scanReportHelpers.js";

function makeScan(overrides: Partial<ScanDetail> = {}): ScanDetail {
  return {
    id: "scan-1",
    repositoryFullName: "waqas60/flowpin",
    branch: "main",
    commitSha: "6c4e61072cabcdef1234567890",
    status: "COMPLETED",
    filesScanned: 81,
    filesSkipped: 12,
    truncated: false,
    errorMessage: null,
    totalReferences: 4,
    matchedReferences: 2,
    unmatchedReferences: 2,
    createdAt: "2026-11-29T10:00:00Z",
    results: [
      {
        id: 1,
        flagName: "show_demo_btn",
        filePath: "src/App.tsx",
        lineNumber: 42,
        pattern: "flagsmith.hasFeature",
        snippet: 'flagsmith.hasFeature("show_demo_btn")',
        matched: true,
      },
      {
        id: 2,
        flagName: "show_demo_btn",
        filePath: "src/components/Header.tsx",
        lineNumber: 18,
        pattern: "useFlags",
        snippet: 'useFlags(["show_demo_btn"])',
        matched: true,
      },
      {
        id: 3,
        flagName: "legacy_banner",
        filePath: "src/Banner.tsx",
        lineNumber: 9,
        pattern: "flagsmith.getValue",
        snippet: 'flagsmith.getValue("legacy_banner")',
        matched: false,
      },
      {
        id: 4,
        flagName: "legacy_banner",
        filePath: "src/Footer.tsx",
        lineNumber: 25,
        pattern: "featureFlagHelper",
        snippet: 'isFeatureEnabled("legacy_banner")',
        matched: false,
      },
    ],
    dependencies: [],
    ...overrides,
  };
}

describe("scanReportHelpers", () => {
  it("computes summary counts and distinguishes unique flags from total references", () => {
    const scan = makeScan();
    const stats = computeReportStats(scan);
    assert.equal(stats.totalReferences, 4);
    assert.equal(stats.matchedReferences, 2);
    assert.equal(stats.unmatchedReferences, 2);
    assert.equal(stats.uniqueFlagsCount, 2);
    assert.equal(stats.filesScanned, 81);
    assert.equal(stats.filesSkipped, 12);
  });

  it("builds human-readable overview summary using actual scan data", () => {
    const mixed = buildOverviewSummary(makeScan());
    assert.match(mixed.headline, /81 files/);
    assert.match(mixed.headline, /4 feature flag references/);
    assert.match(mixed.headline, /2 unique flags/);
    assert.equal(mixed.attentionRequired, true);
    assert.match(mixed.matchingNote, /not automatically mean the code is broken/);

    const allMatched = buildOverviewSummary(
      makeScan({ totalReferences: 2, matchedReferences: 2, unmatchedReferences: 0 })
    );
    assert.equal(allMatched.attentionRequired, false);
    assert.match(allMatched.matchingNote, /All 2 references matched/);

    const empty = buildOverviewSummary(
      makeScan({
        totalReferences: 0,
        matchedReferences: 0,
        unmatchedReferences: 0,
        results: [],
      })
    );
    assert.equal(empty.attentionRequired, false);
    assert.match(empty.matchingNote, /No feature flag references were detected/);
  });

  it("builds GitHub file URLs with exact commit, path, and line, and returns null when missing", () => {
    assert.equal(
      buildGitHubFileUrl("waqas60/flowpin", "abc1234", "src/components/App.tsx", 42),
      "https://github.com/waqas60/flowpin/blob/abc1234/src/components/App.tsx#L42"
    );
    assert.equal(
      buildGitHubFileUrl("waqas60/flowpin", "abc1234", "/src/file name.ts"),
      "https://github.com/waqas60/flowpin/blob/abc1234/src/file%20name.ts"
    );
    assert.equal(buildGitHubFileUrl("waqas60/flowpin", "", "src/App.tsx", 10), null);
    assert.equal(buildGitHubFileUrl("waqas60/flowpin", "none", "src/App.tsx", 10), null);
    assert.equal(buildGitHubFileUrl("invalid-repo", "abc1234", "src/App.tsx", 10), null);
  });

  it("explains detection methods in plain developer language", () => {
    assert.equal(describeDetectionMethod("flagsmith.hasFeature").label, "Boolean flag check");
    assert.equal(describeDetectionMethod("flagsmith.getValue").label, "Flag value lookup");
    assert.equal(describeDetectionMethod("useFlags").label, "React hook (useFlags)");
    assert.equal(describeDetectionMethod("featureFlagHelper").label, "Flag helper call");
    assert.match(
      describeDetectionMethod("customPattern").description,
      /customPattern/
    );
  });

  it("generates context-aware developer guidance based on scan and impact results", () => {
    const unmatchedGuidance = buildDeveloperGuidance(makeScan({ filesSkipped: 0 }), null);
    assert.equal(unmatchedGuidance[0]?.tone, "warn");
    assert.match(unmatchedGuidance[0]?.description ?? "", /Flagsmith project and environment/);

    const matchedGuidance = buildDeveloperGuidance(
      makeScan({ matchedReferences: 4, unmatchedReferences: 0, filesSkipped: 0 }),
      null
    );
    assert.equal(matchedGuidance[0]?.tone, "ok");

    const emptyGuidance = buildDeveloperGuidance(
      makeScan({
        totalReferences: 0,
        matchedReferences: 0,
        unmatchedReferences: 0,
        filesSkipped: 0,
        results: [],
      }),
      null
    );
    assert.equal(emptyGuidance[0]?.tone, "info");
    assert.match(emptyGuidance[0]?.description ?? "", /supported feature flag SDK/);

    const impactWithLimitations: ScanImpact = {
      scanId: "scan-1",
      repositoryFullName: "waqas60/flowpin",
      branch: "main",
      commitSha: "abc123",
      limitations: ["Dynamic imports were skipped"],
      impacts: [],
    };
    const limitedGuidance = buildDeveloperGuidance(
      makeScan({ truncated: true, filesSkipped: 5 }),
      impactWithLimitations
    );
    assert.equal(limitedGuidance.some((g) => g.id === "incomplete-analysis"), true);
  });

  it("provides plain-language term explanations", () => {
    assert.match(TERM_EXPLANATIONS.unmatched, /does not automatically mean/);
    assert.match(TERM_EXPLANATIONS.inferredDependency, /not guaranteed runtime/);
    assert.ok(TERM_EXPLANATIONS.dependencyDepth.includes("d1"));
  });
});
