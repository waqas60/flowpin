import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeDependencyImpact } from "../src/services/impact.service.js";
import type { ScanDetailDto } from "../src/types/scan.js";
import {
  extractFeatureFlagReferences,
  extractImportEdges,
  extractUnsupportedDynamicCalls,
  isBinaryContent,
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

describe("Self-test fixtures: File filtering & Comment handling", () => {
  it("does not detect flag calls inside string or display-text literals", () => {
    const source = [
      'const guide = \'hasFeature("x")\';',
      'const text = `flagsmith.hasFeature("x")`;',
      'const real = flagsmith.hasFeature("x");',
    ].join("\n");
    const refs = extractFeatureFlagReferences(source, "sample.js");
    assert.deepEqual(refs.map((r) => r.flagName), ["x"]);
  });

  it("does not exclude playground by default", () => {
    assert.equal(isSupportedSourceFile("playground/checkout-app/src/checkout.js"), true);
  });
  it("excludes automated test files, build outputs, and node_modules while keeping self-test fixtures", () => {
    assert.equal(isSupportedSourceFile("tests/scanner-impact.test.ts"), false);
    assert.equal(isSupportedSourceFile("tests/self-test-fixtures.test.ts"), false);
    assert.equal(isSupportedSourceFile("tests/e2e/feature-flag.spec.js"), false);
    assert.equal(isSupportedSourceFile("src/__tests__/helper.ts"), false);
    assert.equal(isSupportedSourceFile("node_modules/pkg/index.js"), false);
    assert.equal(isSupportedSourceFile("dist/src/server.js"), false);
    assert.equal(isSupportedSourceFile("tests/fixtures/self-test/README.md"), false);

    assert.equal(isSupportedSourceFile("tests/fixtures/self-test/dashboard/Dashboard.tsx"), true);
    assert.equal(isSupportedSourceFile("tests/fixtures/self-test/utils/featureFlags.ts"), true);
  });

  it("ignores single-line and multiline comments while preserving exact line numbers", () => {
    const source = [
      "// flagsmith.hasFeature('ignored_line_comment')",
      "/* flagsmith.hasFeature('ignored_inline_block') */",
      "/*",
      " * flagsmith.hasFeature('ignored_multiline_block')",
      " * isFeatureEnabled('ignored_multiline_2')",
      " */",
      "const ok1 = flagsmith.hasFeature('real_flag_1'); // hasFeature('ignored_trailing')",
      "const ok2 = hasFeature('real_flag_2') && getFeatureValue('real_flag_3');",
      "const dyn = flagsmith.hasFeature(dynamicVar);",
      "const empty = flagsmith.hasFeature('');",
      "const url = 'https://example.com'; const ok3 = isFeatureEnabled('real_flag_4');",
    ].join("\n");

    const refs = extractFeatureFlagReferences(source, "sample.ts");
    assert.deepEqual(
      refs.map((r) => ({ flagName: r.flagName, lineNumber: r.lineNumber })),
      [
        { flagName: "real_flag_1", lineNumber: 7 },
        { flagName: "real_flag_2", lineNumber: 8 },
        { flagName: "real_flag_3", lineNumber: 8 },
        { flagName: "real_flag_4", lineNumber: 11 },
      ]
    );
  });
});

describe("Self-test fixtures: Feature Flag Scanner", () => {
  it("detects all 5 self-test flags across multiple files with accurate paths and line numbers", () => {
    const files = loadFixtureFiles();
    assert.equal(files.size, 11);

    const allRefs: Array<{ filePath: string; flagName: string; lineNumber: number; pattern: string }> = [];
    for (const [filePath, content] of files.entries()) {
      for (const ref of extractFeatureFlagReferences(content, filePath)) {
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

    const helperRefs = allRefs.filter(
      (r) =>
        r.filePath === "tests/fixtures/self-test/utils/helpers.ts" ||
        r.filePath === "tests/fixtures/self-test/components/NewChart.tsx" ||
        r.filePath === "tests/fixtures/self-test/utils/featureFlags.ts"
    );
    assert.deepEqual(helperRefs, []);
    assert.deepEqual(extractFeatureFlagReferences("", "empty.ts"), []);
  });

  it("enforces file count, size limits, binary detection, and unsupported dynamic call detection", () => {
    assert.equal(MAX_FILES_TO_SCAN, 100);
    assert.equal(MAX_FILE_SIZE_BYTES, 200 * 1024);
    assert.equal(isBinaryContent("normal text"), false);
    assert.equal(isBinaryContent("binary\u0000data"), true);
    assert.deepEqual(
      extractUnsupportedDynamicCalls("const a = flagsmith.hasFeature(flagName);", "app.ts"),
      [{ lineNumber: 1, expression: "flagName" }]
    );
  });
});

describe("Self-test fixtures: Dependency Impact Analysis", () => {
  it("computes direct vs inferred impact across Dashboard and Checkout imports and handles missing/circular/alias edges", () => {
    const files = loadFixtureFiles();
    const available = new Set(files.keys());

    const results: ScanDetailDto["results"] = [];
    const dependencies: ScanDetailDto["dependencies"] = [];
    let id = 1;

    for (const [filePath, content] of files.entries()) {
      for (const ref of extractFeatureFlagReferences(content, filePath)) {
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
      skippedBreakdown: { excluded: 1, tooLarge: 0, overCap: 0 },
      flagsmithStatus: "connected",
      truncated: false,
      errorMessage: null,
      totalReferences: results.length,
      matchedReferences: results.filter((r) => r.matched).length,
      unmatchedReferences: results.filter((r) => !r.matched).length,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      results,
      dependencies,
      dynamicWarnings: [],
      unusedFlags: [],
      staleCandidates: [],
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

    // Resolves @/ alias when target exists in src/, ignores missing imports
    const testFiles = new Set(["src/flags.ts", "src/a.ts", "b.ts", "c.ts"]);
    assert.deepEqual(
      extractImportEdges(
        "c.ts",
        'import "./b"; import "@/flags"; import "@/missing_alias"; import "./missing";',
        testFiles
      ),
      [
        { sourceFile: "c.ts", targetFile: "b.ts", importType: "es_import" },
        { sourceFile: "c.ts", targetFile: "src/flags.ts", importType: "es_import" },
      ]
    );

    // Multi-hop indirect impact (a.ts -> b.ts -> c.ts) & circular safety (a.ts <-> b.ts)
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
        { sourceFile: "b.ts", targetFile: "a.ts", importType: "es_import" },
        { sourceFile: "a.ts", targetFile: "b.ts", importType: "es_import" },
        { sourceFile: "c.ts", targetFile: "b.ts", importType: "es_import" },
      ],
    });
    assert.deepEqual(
      circularImpact.impacts[0]?.inferredImpactedFiles.map((f) => ({
        filePath: f.filePath,
        depth: f.depth,
      })),
      [
        { filePath: "b.ts", depth: 1 },
        { filePath: "c.ts", depth: 2 },
      ]
    );
  });
});
