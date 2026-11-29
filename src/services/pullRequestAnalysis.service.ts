import {
  extractFeatureFlagReferences,
  extractImportEdges,
  extractUnsupportedDynamicCalls,
  isSupportedSourceFile,
} from "../utils/codeAnalyzer.js";
import type { FlagsmithFeatureDto } from "../types/flagsmith.js";
import type { GitHubClient } from "../integrations/github/github.client.js";
import type { FlagsmithService } from "./flagsmith.service.js";

const MAX_CHANGED_SOURCE_FILES = 100;
const MAX_TEST_CANDIDATES = 30;
const MAX_SCENARIOS = 64;
const TEST_PATH_PATTERN =
  /(?:^|\/)(?:__tests__|tests?|specs?)\/|(?:\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs|py)$)|(?:^|\/)test_[^/]+\.py$|(?:^|\/)[^/]+_test\.py$/i;
const HIGH_RISK_FLAG_PATTERN =
  /(auth|permission|access|security|admin|payment|checkout|billing|price|refund)/i;

export interface PullRequestAnalysisInput {
  owner: string;
  repo: string;
  pullNumber: number;
  headSha: string;
}

export interface PlannedFlagScenario {
  name: string;
  overrides: Record<string, boolean>;
  kind: "pairwise" | "baseline" | "risk";
}

export interface PullRequestAnalysisResult {
  changedFiles: string[];
  detectedFlags: Array<{
    name: string;
    references: Array<{ file: string; line: number }>;
    tests: string[];
    inFlagsmith: boolean;
  }>;
  unsupportedDynamicCalls: Array<{
    file: string;
    line: number;
    expression: string;
  }>;
  scenarios: PlannedFlagScenario[];
  pairwiseCoverageComplete: boolean;
  skippedReason: string;
  limitations: string[];
}

export function generateFlagScenarios(
  flagNames: string[],
  maxScenarios = MAX_SCENARIOS
): { scenarios: PlannedFlagScenario[]; pairwiseCoverageComplete: boolean } {
  const flags = [...new Set(flagNames)].sort((a, b) => a.localeCompare(b));
  if (flags.length === 0) {
    return { scenarios: [], pairwiseCoverageComplete: true };
  }

  const scenarios: PlannedFlagScenario[] = [];
  const seen = new Set<string>();
  const addScenario = (
    overrides: Record<string, boolean>,
    kind: PlannedFlagScenario["kind"],
    name: string
  ) => {
    const key = flags.map((flag) => (overrides[flag] ? "1" : "0")).join("");
    if (!seen.has(key) && scenarios.length < maxScenarios) {
      seen.add(key);
      scenarios.push({ name, overrides, kind });
    }
  };

  addScenario(Object.fromEntries(flags.map((flag) => [flag, false])), "baseline", "all-flags-off");
  addScenario(Object.fromEntries(flags.map((flag) => [flag, true])), "baseline", "all-flags-on");

  for (const flag of flags.filter((name) => HIGH_RISK_FLAG_PATTERN.test(name))) {
    addScenario(
      Object.fromEntries(flags.map((candidate) => [candidate, candidate === flag])),
      "risk",
      `risk-${flag}-on`
    );
  }

  const dimensions = Math.ceil(Math.log2(flags.length + 1));
  const pairwiseRowCount = 2 ** dimensions;
  const pairwiseKeys = new Set<string>();
  const rowsToGenerate = Math.min(pairwiseRowCount, maxScenarios * 4);
  for (let row = 0; row < rowsToGenerate; row += 1) {
    const values = flags.map((_, index) => {
      const mask = BigInt(index + 1);
      let bits = BigInt(row) & mask;
      let parity = false;
      while (bits !== 0n) {
        parity = !parity;
        bits &= bits - 1n;
      }
      return parity;
    });
    const overrides = Object.fromEntries(
      flags.map((flag, index) => [flag, values[index] ?? false])
    );
    pairwiseKeys.add(flags.map((flag) => (overrides[flag] ? "1" : "0")).join(""));
    addScenario(
      overrides,
      "pairwise",
      `pairwise-${row + 1}`
    );
  }

  return {
    scenarios,
    pairwiseCoverageComplete: pairwiseRowCount <= rowsToGenerate &&
      pairwiseKeys.size === pairwiseRowCount &&
      [...pairwiseKeys].every((key) => seen.has(key)),
  };
}

function isTestPath(filePath: string): boolean {
  return TEST_PATH_PATTERN.test(filePath.replace(/\\/g, "/"));
}

export async function analyzePullRequest({
  client,
  flagsmithService,
  owner,
  repo,
  pullNumber,
  headSha,
}: PullRequestAnalysisInput & {
  client: Pick<
    GitHubClient,
    "listPullRequestFiles" | "getRepositoryTree" | "getFileContent"
  >;
  flagsmithService: Pick<FlagsmithService, "getFeatures">;
}): Promise<PullRequestAnalysisResult> {
  if (!client.listPullRequestFiles) {
    throw new Error("GitHub client does not support listing pull request files");
  }

  const prFiles = await client.listPullRequestFiles({ owner, repo, pullNumber });
  const changedPaths = prFiles.map((file) => file.filename);
  const changedPathSet = new Set(changedPaths);
  const sourceCandidates = prFiles
    .filter((file) => file.status !== "removed" && isSupportedSourceFile(file.filename))
    .map((file) => file.filename);
  const tree = await client.getRepositoryTree({ owner, repo, treeSha: headSha });
  const treeEntriesByPath = new Map(tree.entries.map((entry) => [entry.path, entry]));
  const treeFiles = tree.entries
    .filter((entry) => entry.type === "blob")
    .map((entry) => entry.path);
  const sourcePaths = sourceCandidates
    .filter((filePath) => {
      const entry = treeEntriesByPath.get(filePath);
      return entry && (entry.size === undefined || entry.size <= 200 * 1024);
    })
    .slice(0, MAX_CHANGED_SOURCE_FILES);
  const testPaths = treeFiles
    .filter((filePath) => isTestPath(filePath))
    .filter((filePath) => {
      const entry = treeEntriesByPath.get(filePath);
      return entry?.size === undefined || entry.size <= 200 * 1024;
    })
    .sort((a, b) => a.localeCompare(b))
    .filter((filePath) => !changedPathSet.has(filePath));
  const changedTestPaths = prFiles
    .filter((file) => file.status !== "removed" && isTestPath(file.filename))
    .map((file) => file.filename)
    .filter((filePath) => treeEntriesByPath.has(filePath));
  const candidateTestPaths = [
    ...new Set([...changedTestPaths, ...testPaths]),
  ].slice(0, MAX_TEST_CANDIDATES);
  const availableFiles = new Set([...treeFiles, ...sourcePaths]);

  const [sourceContents, testContents, featureList] = await Promise.all([
    Promise.all(
      sourcePaths.map(async (path) => ({
        path,
        content: await client.getFileContent({ owner, repo, path, ref: headSha }),
      }))
    ),
    Promise.all(
      candidateTestPaths.map(async (path) => ({
        path,
        content: await client.getFileContent({ owner, repo, path, ref: headSha }),
      }))
    ),
    flagsmithService.getFeatures(),
  ]);

  const references = new Map<string, Array<{ file: string; line: number }>>();
  const flagFiles = new Map<string, Set<string>>();
  const unsupportedDynamicCalls: PullRequestAnalysisResult["unsupportedDynamicCalls"] = [];
  const changedSourceSet = new Set(sourcePaths);
  for (const source of sourceContents) {
    unsupportedDynamicCalls.push(
      ...extractUnsupportedDynamicCalls(source.content, source.path).map((call) => ({
        file: source.path,
        line: call.lineNumber,
        expression: call.expression,
      }))
    );
    for (const reference of extractFeatureFlagReferences(source.content, source.path)) {
      const entries = references.get(reference.flagName) ?? [];
      entries.push({ file: source.path, line: reference.lineNumber });
      references.set(reference.flagName, entries);
      const files = flagFiles.get(reference.flagName) ?? new Set<string>();
      files.add(source.path);
      flagFiles.set(reference.flagName, files);
    }
  }

  const testsByFlag = new Map<string, Set<string>>();
  const changedSourceImports = new Set<string>();
  for (const source of sourceContents) {
    for (const edge of extractImportEdges(source.path, source.content, availableFiles)) {
      changedSourceImports.add(edge.targetFile);
    }
  }
  const changedFilesAndImports = new Set([...changedSourceSet, ...changedSourceImports]);
  for (const test of testContents) {
    const importedChangedCode = new Set(extractImportEdges(
      test.path,
      test.content,
      availableFiles
    ).map((edge) => edge.targetFile).filter((target) => changedFilesAndImports.has(target)));
    const testFlags = new Set(
      extractFeatureFlagReferences(test.content, test.path).map((reference) => reference.flagName)
    );
    for (const flagName of references.keys()) {
      const importsFlagSource = [...(flagFiles.get(flagName) ?? [])].some((file) =>
        importedChangedCode.has(file)
      );
      if (importsFlagSource || testFlags.has(flagName)) {
        const tests = testsByFlag.get(flagName) ?? new Set<string>();
        tests.add(test.path);
        testsByFlag.set(flagName, tests);
      }
    }
  }

  const featuresByName = new Set(
    featureList.filter((feature) => !feature.isArchived).map((feature) => feature.name)
  );
  const detectedFlags = [...references.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, occurrences]) => ({
      name,
      references: occurrences,
      tests: [...(testsByFlag.get(name) ?? [])].sort((a, b) => a.localeCompare(b)),
      inFlagsmith: featuresByName.has(name),
    }));
  const plan = generateFlagScenarios(detectedFlags.map((flag) => flag.name));
  const limitations: string[] = [
    "PR code was analyzed statically; tests were not executed because an isolated, credential-free runner is not configured.",
    "Test mapping uses statically resolved imports and explicit flag references; dynamic imports and unsupported aliases may be missed.",
    "Scenario overrides are binary on/off; multivariate flag values are not planned.",
  ];
  if (prFiles.length === 1000) {
    limitations.push("GitHub pull request file retrieval is capped at 1,000 files.");
  }
  if (sourceCandidates.length > MAX_CHANGED_SOURCE_FILES) {
    limitations.push(`Changed source analysis is capped at ${MAX_CHANGED_SOURCE_FILES} files.`);
  }
  if (sourcePaths.length < Math.min(sourceCandidates.length, MAX_CHANGED_SOURCE_FILES)) {
    limitations.push("Some changed source files were omitted because they are too large or absent from the head tree.");
  }
  if (candidateTestPaths.length === MAX_TEST_CANDIDATES) {
    limitations.push(`Test discovery is capped at ${MAX_TEST_CANDIDATES} candidate files.`);
  }
  if (tree.truncated) {
    limitations.push("GitHub truncated the repository tree; test discovery may be incomplete.");
  }
  if (!plan.pairwiseCoverageComplete) {
    limitations.push(`Scenario plan is capped at ${MAX_SCENARIOS}; pairwise coverage is incomplete.`);
  }

  return {
    changedFiles: changedPaths,
    detectedFlags,
    unsupportedDynamicCalls,
    scenarios: plan.scenarios,
    pairwiseCoverageComplete: plan.pairwiseCoverageComplete,
    skippedReason: "No isolated test runner is configured; PR code was not executed.",
    limitations,
  };
}

export async function analyzeAndReportPullRequest(
  input: PullRequestAnalysisInput & {
    client: Pick<
      GitHubClient,
      | "listPullRequestFiles"
      | "getRepositoryTree"
      | "getFileContent"
      | "createCheckRun"
    >;
    flagsmithService: Pick<FlagsmithService, "getFeatures">;
  }
): Promise<{ analysis: PullRequestAnalysisResult; checkUrl: string }> {
  const { client, owner, repo, pullNumber, headSha } = input;
  if (!client.createCheckRun) {
    throw new Error("GitHub client does not support publishing check runs");
  }

  let analysis: PullRequestAnalysisResult;
  try {
    analysis = await analyzePullRequest(input);
  } catch (error) {
    await client.createCheckRun({
      owner,
      repo,
      name: "FlowPin flag analysis",
      headSha,
      conclusion: "failure",
      title: "PR analysis could not complete",
      summary: "FlowPin could not complete static PR analysis. See the backend logs for the error; no PR code was executed.",
    });
    throw error;
  }

  const flagSummary = analysis.detectedFlags.length === 0
    ? "No supported feature-flag references were found in changed source files."
    : analysis.detectedFlags.map((flag) => {
        const tests = flag.tests.length > 0
          ? flag.tests.map((test) => `\`${test}\``).join(", ")
          : "No related test found";
        const locations = flag.references
          .map((reference) => `\`${reference.file}:${reference.line}\``)
          .join(", ");
        return `- **${flag.name}** (${flag.inFlagsmith ? "in Flagsmith" : "not found in Flagsmith"}): ${locations}; tests: ${tests}`;
      }).join("\n");
  const scenarioText = analysis.scenarios.length === 0
    ? "No scenarios generated."
    : analysis.scenarios.map((scenario) => {
        const values = Object.entries(scenario.overrides)
          .map(([name, enabled]) => `${name}=${enabled ? "on" : "off"}`)
          .join(", ");
        return `- ${scenario.name} (${scenario.kind}): ${values}`;
      }).join("\n");
  const dynamicWarnings = analysis.unsupportedDynamicCalls.length === 0
    ? "No unsupported dynamic flag calls detected."
    : analysis.unsupportedDynamicCalls
        .map((call) => `- \`${call.file}:${call.line}\`: \`${call.expression}\``)
        .join("\n");
  const summary = [
    `Changed files: ${analysis.changedFiles.length}`,
    `Feature flags found: ${analysis.detectedFlags.length}`,
    `Planned scenarios: ${analysis.scenarios.length}`,
    `Pairwise plan: ${analysis.pairwiseCoverageComplete ? "complete" : "incomplete"}`,
    "",
    "### Flag references and candidate tests",
    flagSummary,
    "",
    "### Planned flag scenarios",
    scenarioText,
    "",
    "### Dynamic flag calls requiring manual review",
    dynamicWarnings,
    "",
    `**Execution status:** ${analysis.skippedReason}`,
    ...analysis.limitations.map((limitation) => `- ${limitation}`),
  ].join("\n");
  const check = await client.createCheckRun({
    owner,
    repo,
    name: "FlowPin flag analysis",
    headSha,
    conclusion: "neutral",
    title: "Static analysis complete; tests not run",
    summary,
  });

  return { analysis, checkUrl: check.htmlUrl };
}
