import type { ScanDetail, ScanImpact } from "../types/api.js";

export const TERM_EXPLANATIONS = {
  reference: "A location in source code where a feature flag is used.",
  matched:
    "FlowPin found a corresponding feature flag in the connected Flagsmith environment. Existing in Flagsmith does not necessarily mean the flag is currently enabled.",
  unmatched:
    "FlowPin could not find a corresponding flag in the connected environment. This does not automatically mean the code is broken.",
  directDependency:
    "A file that directly contains a reference to the feature flag.",
  inferredDependency:
    "A file that may depend on code containing the feature flag, based on analyzed dependency relationships. Inferred dependencies are not guaranteed runtime dependencies.",
  dependencyDepth:
    "The number of dependency levels separating a file from the direct reference (for example, d1 depends on a direct file; d2 depends on a d1 file).",
} as const;

export interface ReportSummaryStats {
  totalReferences: number;
  matchedReferences: number;
  unmatchedReferences: number;
  uniqueFlagsCount: number;
  filesScanned: number;
  filesSkipped: number;
}

export interface DetectionMethodInfo {
  label: string;
  description: string;
}

export interface GuidanceItem {
  id: string;
  tone: "ok" | "warn" | "info";
  title: string;
  description: string;
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

export function computeReportStats(scan: ScanDetail): ReportSummaryStats {
  const uniqueFlags = new Set(scan.results.map((r) => r.flagName));
  return {
    totalReferences: scan.totalReferences,
    matchedReferences: scan.matchedReferences,
    unmatchedReferences: scan.unmatchedReferences,
    uniqueFlagsCount: uniqueFlags.size,
    filesScanned: scan.filesScanned,
    filesSkipped: scan.filesSkipped,
  };
}

export function buildOverviewSummary(scan: ScanDetail): {
  headline: string;
  matchingNote: string;
  attentionRequired: boolean;
} {
  const stats = computeReportStats(scan);
  const headline = `FlowPin analyzed ${stats.filesScanned} ${pluralize(
    stats.filesScanned,
    "file"
  )} in ${scan.repositoryFullName} (${scan.branch}) and discovered ${
    stats.totalReferences
  } feature flag ${pluralize(stats.totalReferences, "reference")} across ${
    stats.uniqueFlagsCount
  } unique ${pluralize(stats.uniqueFlagsCount, "flag")}.`;

  if (stats.totalReferences === 0) {
    return {
      headline,
      matchingNote:
        "No feature flag references were detected in the scanned files, so nothing needed to be matched against Flagsmith.",
      attentionRequired: false,
    };
  }

  if (stats.unmatchedReferences === 0) {
    return {
      headline,
      matchingNote: `All ${stats.matchedReferences} ${pluralize(
        stats.matchedReferences,
        "reference"
      )} matched flags in your connected Flagsmith environment.`,
      attentionRequired: false,
    };
  }

  return {
    headline,
    matchingNote: `${stats.matchedReferences} ${pluralize(
      stats.matchedReferences,
      "reference"
    )} matched flags in your connected Flagsmith environment, while ${
      stats.unmatchedReferences
    } could not be matched. Unmatched flags do not automatically mean the code is broken, but they are worth reviewing.`,
    attentionRequired: true,
  };
}

export function buildGitHubFileUrl(
  repositoryFullName: string,
  commitSha: string,
  filePath: string,
  lineNumber?: number
): string | null {
  const repo = repositoryFullName.trim();
  const sha = commitSha.trim();
  const cleanPath = filePath.trim().replace(/^\/+/, "");

  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    return null;
  }
  if (!sha || sha === "none" || sha === "unknown" || !cleanPath) {
    return null;
  }

  const encodedPath = cleanPath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  if (!encodedPath) {
    return null;
  }

  const lineAnchor =
    typeof lineNumber === "number" && Number.isInteger(lineNumber) && lineNumber > 0
      ? `#L${lineNumber}`
      : "";

  return `https://github.com/${repo}/blob/${encodeURIComponent(sha)}/${encodedPath}${lineAnchor}`;
}

export function describeDetectionMethod(pattern: string): DetectionMethodInfo {
  const normalized = pattern.trim();
  switch (normalized) {
    case "flagsmith.hasFeature":
      return {
        label: "Boolean flag check",
        description:
          "Checks whether a feature flag is enabled using flagsmith.hasFeature(...).",
      };
    case "flagsmith.getValue":
      return {
        label: "Flag value lookup",
        description:
          "Reads a remote config value or payload for a flag using flagsmith.getValue(...).",
      };
    case "useFlags":
      return {
        label: "React hook (useFlags)",
        description:
          "Reads feature flags inside a React component via the useFlags(...) hook.",
      };
    case "featureFlagHelper":
      return {
        label: "Flag helper call",
        description:
          "Calls a shared or custom feature-flag helper function in your codebase.",
      };
    default:
      return {
        label: normalized || "Pattern match",
        description: normalized
          ? `Detected in source code via the "${normalized}" pattern.`
          : "Detected via source-code feature flag pattern analysis.",
      };
  }
}

export function buildDeveloperGuidance(
  scan: ScanDetail,
  impact: ScanImpact | null
): GuidanceItem[] {
  const items: GuidanceItem[] = [];

  if (scan.totalReferences === 0) {
    items.push({
      id: "no-flags",
      tone: "info",
      title: "Verify supported flag patterns",
      description:
        "No feature flag references were detected. Check whether the repository uses a supported feature flag SDK or helper pattern.",
    });
  } else if (scan.unmatchedReferences > 0) {
    items.push({
      id: "unmatched-flags",
      tone: "warn",
      title: `Review ${scan.unmatchedReferences} unmatched ${pluralize(
        scan.unmatchedReferences,
        "reference"
      )}`,
      description:
        "Review these flags and verify that you connected the correct Flagsmith project and environment. If the flags are genuinely missing, create them in Flagsmith.",
    });
  } else {
    items.push({
      id: "all-matched",
      tone: "ok",
      title: "All references matched in Flagsmith",
      description:
        "All discovered references have corresponding flags in the connected environment. You can now review their usage and dependencies.",
    });
  }

  const hasLimitations =
    scan.truncated ||
    scan.filesSkipped > 0 ||
    (impact !== null && impact.limitations.length > 0);

  if (hasLimitations) {
    const reasons: string[] = [];
    if (scan.filesSkipped > 0) {
      reasons.push(`${scan.filesSkipped} ${pluralize(scan.filesSkipped, "file")} skipped`);
    }
    if (scan.truncated) {
      reasons.push("repository scan limit reached");
    }
    if (impact && impact.limitations.length > 0) {
      reasons.push("some dependency edges could not be resolved");
    }

    items.push({
      id: "incomplete-analysis",
      tone: "info",
      title: "Account for incomplete analysis",
      description: `Some dependencies or files could not be resolved (${reasons.join(
        "; "
      )}). Review the available source references before making changes.`,
    });
  }

  return items;
}
