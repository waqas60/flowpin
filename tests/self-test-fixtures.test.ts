import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeDependencyImpact } from "../src/services/impact.service.js";
import type { ScanDetailDto } from "../src/types/scan.js";
import {
  extractFeatureFlagReferences,
  extractImportEdges,
  isSupportedSourceFile,
  MAX_FILES_TO_SCAN,
  MAX_FILE_SIZE_BYTES,
} from "../src/utils/codeAnalyzer.js";

const FIXTURE_ROOT = "tests/fixtures/self-test";

function loadFixtureFiles(): Map<string, string> {
  const files = new Map<string, string>();
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.posix.join(dir.replace(/\\/g, "/"), entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (isSupportedSourceFile(full)) {
        files.set(full, fs.readFileSync(full, "utf8"));
      }
    }
  }
  walk(FIXTURE_ROOT);
  return files;
}

describe("Self-test fixtures: Feature Flag Scanner", () => {
  it("detects all 5 self-test flags across multiple files with accurate paths and line numbers", () => {
    const files = loadFixtureFiles();
    assert.equal(files.size, 11);

    const allRefs: Array<{ filePath: string; flagName: string; lineNumber: number; pattern: string }> = [];
    for (const [filePath, content] of files.entries()) {
      for (const ref of extractFeatureFlagReferences(content)) {
        allRefs.push({
          filePath,
          flagName: ref.flagName,
          lineNumber: ref.lineNumber,
          pattern: ref.pattern,
        });
      }
    }

    const detectedFlags = new Set(allRefs.map((r) => r.flagName));
    assert.deepEqual(
      Array.from(detectedFlags).sort(),
      ["beta_checkout", "new_dashboard", "new_payment_ui", "show_demo_btn", "unused_feature"]
    );

    // Duplicate/multi-file occurrences of show_demo_btn and new_payment_ui
    const showDemoFiles = allRefs
      .filter((r) => r.flagName === "show_demo_btn")
      .map((r) => r.filePath)
      .sort();
    assert.deepEqual(showDemoFiles, [
      "tests/fixtures/self-test/components/DemoButton.tsx",
      "tests/fixtures/self-test/dashboard/DashboardHeader.tsx",
    ]);

    const demoBtnRef = allRefs.find(
      (r) => r.filePath === "tests/fixtures/self-test/components/DemoButton.tsx"
    );
    assert.equal(demoBtnRef?.lineNumber, 4);
    assert.equal(demoBtnRef?.pattern, "flagsmith.hasFeature");

    // Files without flags and commented/plain-string lines must not produce false positives
    const helperRefs = allRefs.filter(
      (r) =>
        r.filePath === "tests/fixtures/self-test/utils/helpers.ts" ||
        r.filePath === "tests/fixtures/self-test/components/NewChart.tsx" ||
        r.filePath === "tests/fixtures/self-test/utils/featureFlags.ts"
    );
    assert.deepEqual(helperRefs, []);
    assert.deepEqual(extractFeatureFlagReferences(""), []);
  });

  it("enforces file count and size limits cleanly", () => {
    assert.equal(MAX_FILES_TO_SCAN, 100);
    assert.equal(MAX_FILE_SIZE_BYTES, 200 * 1024);
    assert.equal(isSupportedSourceFile("tests/fixtures/self-test/README.md"), false);
  });
});

describe("Self-test fixtures: Dependency Impact Analysis", () => {
  it("computes direct vs inferred impact across Dashboard and Checkout imports and handles missing/circular edges", () => {
    const files = loadFixtureFiles();
    const available = new Set(files.keys());

    const results: ScanDetailDto["results"] = [];
    const dependencies: ScanDetailDto["dependencies"] = [];
    let id = 1;

    for (const [filePath, content] of files.entries()) {
      for (const ref of extractFeatureFlagReferences(content)) {
        results.push({
          id: id++,
          flagName: ref.flagName,
          filePath,
          lineNumber: ref.lineNumber,
          pattern: ref.pattern,
          snippet: ref.snippet,
          matched: ref.flagName !== "unused_feature",
          featureFlagId: ref.flagName !== "unused_feature" ? 1 : null,
        });
      }
      dependencies.push(...extractImportEdges(filePath, content, available));
    }

    const scanDetail: ScanDetailDto = {
      id: "11111111-1111-4111-8111-111111111111",
      repositoryFullName: "waqas60/flowpin",
      branch: "flowpin-self-testing",
      commitSha: "self-test-sha",
      status: "COMPLETED",
      filesScanned: files.size,
      filesSkipped: 1,
      truncated: false,
      errorMessage: null,
      totalReferences: results.length,
      matchedReferences: results.filter((r) => r.matched).length,
      unmatchedReferences: results.filter((r) => !r.matched).length,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      results,
      dependencies,
    };

    const impact = computeDependencyImpact(scanDetail);

    const paymentUiImpact = impact.impacts.find((i) => i.flagName === "new_payment_ui");
    assert.ok(paymentUiImpact);
    assert.deepEqual(paymentUiImpact.directFiles, [
      "tests/fixtures/self-test/checkout/PaymentButton.tsx",
      "tests/fixtures/self-test/checkout/PaymentForm.tsx",
    ]);
    assert.deepEqual(
      paymentUiImpact.inferredImpactedFiles.map((f) => f.filePath),
      ["tests/fixtures/self-test/checkout/Checkout.tsx"]
    );

    const showDemoImpact = impact.impacts.find((i) => i.flagName === "show_demo_btn");
    assert.ok(showDemoImpact);
    assert.deepEqual(
      showDemoImpact.inferredImpactedFiles.map((f) => f.filePath),
      ["tests/fixtures/self-test/dashboard/Dashboard.tsx"]
    );

    const unusedImpact = impact.impacts.find((i) => i.flagName === "unused_feature");
    assert.ok(unusedImpact);
    assert.equal(unusedImpact.matched, false);
    assert.deepEqual(unusedImpact.inferredImpactedFiles, []);

    // Missing imports and circular imports must not crash or infinite-loop
    const circularFiles = new Set(["a.ts", "b.ts"]);
    assert.deepEqual(
      extractImportEdges("a.ts", 'import "./b"; import "./missing";', circularFiles),
      [{ sourceFile: "a.ts", targetFile: "b.ts", importType: "es_import" }]
    );
    const circularImpact = computeDependencyImpact({
      ...scanDetail,
      results: [
        {
          id: 1,
          flagName: "circ_flag",
          filePath: "a.ts",
          lineNumber: 1,
          pattern: "hasFeature",
          snippet: "hasFeature('circ_flag')",
          matched: true,
          featureFlagId: 1,
        },
      ],
      dependencies: [
        { sourceFile: "a.ts", targetFile: "b.ts", importType: "es_import" },
        { sourceFile: "b.ts", targetFile: "a.ts", importType: "es_import" },
      ],
    });
    assert.deepEqual(
      circularImpact.impacts[0]?.inferredImpactedFiles.map((f) => f.filePath),
      ["b.ts"]
    );
  });
});
