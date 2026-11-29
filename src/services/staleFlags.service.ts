import type {
  FlagsmithEnvironmentDto,
  FlagsmithFeatureDto,
  FlagsmithFeatureStateDto,
} from "../types/flagsmith.js";
import type {
  DiscoveredFlagReferenceDto,
  DynamicFlagWarning,
  FlagConfidence,
  FlagEnvironmentCheck,
  SkippedBreakdown,
  StaleFlagCandidate,
  UnusedFlagCandidate,
} from "../types/scan.js";

export interface StaleAnalysisInput {
  features: FlagsmithFeatureDto[];
  environments: FlagsmithEnvironmentDto[];
  envStates: Map<number, FlagsmithFeatureStateDto[]>;
  references: Array<Pick<DiscoveredFlagReferenceDto, "flagName" | "filePath" | "matched">>;
  truncated: boolean;
  dynamicWarnings: DynamicFlagWarning[];
  skippedBreakdown: SkippedBreakdown;
  skippedPaths?: string[];
  scanPath?: string;
  failedEnvironments?: string[];
  dependencies?: Array<{ sourceFile: string; targetFile: string }>;
}

function normalizeStateValue(
  value: string | number | boolean | null | undefined
): string {
  if (value === undefined || value === null || value === "") {
    return "null";
  }
  return JSON.stringify(value);
}

function computeConfidence({
  truncated,
  hasDynamicWarnings,
  flagInSkippedFiles,
  envCount,
  hasUnscannedCodeFiles,
  scoped,
  failedEnvironmentNames,
}: {
  truncated: boolean;
  hasDynamicWarnings: boolean;
  flagInSkippedFiles: boolean;
  envCount: number;
  hasUnscannedCodeFiles: boolean;
  scoped: boolean;
  failedEnvironmentNames: string[];
}): { confidence: FlagConfidence; downgradeReasons: string[] } {
  const reasons: string[] = [];
  let penalties = 0;

  if (truncated) {
    penalties += 1;
    reasons.push("repository scan hit file cap");
  }
  if (hasDynamicWarnings) {
    penalties += 1;
    reasons.push("unresolved dynamic flag calls exist");
  }
  if (flagInSkippedFiles) {
    penalties += 1;
    reasons.push("flag name appears in a skipped file path");
  }
  if (hasUnscannedCodeFiles) {
    penalties += 1;
    reasons.push("some source files were skipped due to size or cap");
  }
  if (envCount < 2) {
    penalties += 1;
    reasons.push("fewer than 2 Flagsmith environments were checked");
  }
  if (failedEnvironmentNames.length > 0) {
    penalties += 2;
    reasons.push(`could not check environments: ${failedEnvironmentNames.join(", ")}`);
  }
  if (scoped) {
    penalties += 1;
    reasons.push("scan was limited to a folder prefix");
  }

  if (penalties === 0) {
    return { confidence: "high", downgradeReasons: reasons };
  }
  if (penalties === 1) {
    return { confidence: "medium", downgradeReasons: reasons };
  }
  return { confidence: "low", downgradeReasons: reasons };
}

export function analyzeStaleAndUnusedFlags(input: StaleAnalysisInput): {
  unusedFlags: UnusedFlagCandidate[];
  staleCandidates: StaleFlagCandidate[];
} {
  if (input.features.length === 0) {
    return { unusedFlags: [], staleCandidates: [] };
  }

  const refsByFlag = new Map<string, Set<string>>();
  const refCountByFlag = new Map<string, number>();

  for (const ref of input.references) {
    let files = refsByFlag.get(ref.flagName);
    if (!files) {
      files = new Set<string>();
      refsByFlag.set(ref.flagName, files);
    }
    files.add(ref.filePath);
    refCountByFlag.set(ref.flagName, (refCountByFlag.get(ref.flagName) ?? 0) + 1);
  }

  const hasUnscannedCodeFiles =
    input.skippedBreakdown.tooLarge > 0 || input.skippedBreakdown.overCap > 0;
  const skippedPaths = input.skippedPaths ?? [];

  const unusedFlags: UnusedFlagCandidate[] = [];
  const staleCandidates: StaleFlagCandidate[] = [];

  for (const feature of input.features) {
    if (feature.isArchived) continue;

    const refCount = refCountByFlag.get(feature.name) ?? 0;
    const files = Array.from(refsByFlag.get(feature.name) ?? []).sort();
    const flagInSkippedFiles = skippedPaths.some((p) =>
      p.toLowerCase().includes(feature.name.toLowerCase())
    );
    const flagFiles = new Set(files);
    const dynamicWarnings = input.dynamicWarnings.filter((warning) => {
      if (flagFiles.has(warning.filePath)) return true;
      return (input.dependencies ?? []).some((edge) =>
        (edge.sourceFile === warning.filePath && flagFiles.has(edge.targetFile)) ||
        (edge.targetFile === warning.filePath && flagFiles.has(edge.sourceFile))
      );
    });
    const hasDynamicWarnings = dynamicWarnings.length > 0;

    const envChecks: FlagEnvironmentCheck[] = input.environments.map((env) => {
      const states = input.envStates.get(env.id) ?? [];
      const state = states.find((s) => s.feature === feature.id);
      return state
        ? {
            id: env.id,
            name: env.name,
            enabled: state.enabled,
            value: state.featureStateValue,
          }
        : null;
    }).filter((check): check is FlagEnvironmentCheck => check !== null);

    if (refCount === 0) {
      const computed = computeConfidence({
        truncated: input.truncated,
        hasDynamicWarnings,
        flagInSkippedFiles,
        envCount: envChecks.length,
        hasUnscannedCodeFiles,
        scoped: Boolean(input.scanPath),
        failedEnvironmentNames: input.failedEnvironments ?? [],
      });
      const confidence: FlagConfidence =
        input.scanPath && computed.confidence === "high" ? "medium" : computed.confidence;
      const downgradeReasons = computed.downgradeReasons;

      const baseReason =
        "Flag exists in Flagsmith but has 0 references in scanned source files.";
      const reason =
        downgradeReasons.length > 0
          ? `${baseReason} Confidence reduced because ${downgradeReasons.join("; ")}.`
          : baseReason;

      unusedFlags.push({
        flagName: feature.name,
        featureId: feature.id,
        confidence,
        evidence: {
          referenceCount: 0,
          files: [],
          environmentsChecked: envChecks,
          reason,
        },
      });
      continue;
    }

    if (
      envChecks.length === 0 ||
      (input.failedEnvironments ?? []).length > 0 ||
      envChecks.length !== input.environments.length
    ) {
      continue;
    }

    const allEnabled = envChecks.every((e) => e.enabled === true);
    const allDisabled = envChecks.every((e) => e.enabled === false);
    const distinctValues = new Set(envChecks.map((e) => normalizeStateValue(e.value)));

    if ((allEnabled || allDisabled) && distinctValues.size === 1) {
      const { confidence, downgradeReasons } = computeConfidence({
        truncated: input.truncated,
        hasDynamicWarnings,
        flagInSkippedFiles,
        envCount: envChecks.length,
        hasUnscannedCodeFiles,
        scoped: Boolean(input.scanPath),
        failedEnvironmentNames: input.failedEnvironments ?? [],
      });

      const baseReason = `Referenced ${refCount} time(s) across ${files.length} file(s), and ${allEnabled ? "enabled" : "disabled"} with the same value across all ${envChecks.length} Flagsmith environment(s).`;
      const reason =
        downgradeReasons.length > 0
          ? `${baseReason} Confidence reduced because ${downgradeReasons.join("; ")}.`
          : baseReason;

      staleCandidates.push({
        flagName: feature.name,
        featureId: feature.id,
        winningBranch: allEnabled ? "enabled" : "disabled",
        confidence,
        evidence: {
          referenceCount: refCount,
          files,
          environmentsChecked: envChecks,
          reason,
        },
      });
    }
  }

  unusedFlags.sort((a, b) => a.flagName.localeCompare(b.flagName));
  staleCandidates.sort((a, b) => a.flagName.localeCompare(b.flagName));

  return { unusedFlags, staleCandidates };
}
