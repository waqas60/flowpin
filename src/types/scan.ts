export type ScanStatusValue = "PENDING" | "COMPLETED" | "FAILED";
export type FlagsmithScanStatus = "connected" | "not_connected" | "unavailable";
export type FlagConfidence = "high" | "medium" | "low";

export interface SkippedBreakdown {
  excluded: number;
  tooLarge: number;
  overCap: number;
}

export interface DynamicFlagWarning {
  filePath: string;
  lineNumber: number;
  expression: string;
}

export interface FlagEnvironmentCheck {
  id: number;
  name: string;
  enabled: boolean;
  value: string | number | boolean | null;
}

export interface FlagCandidateEvidence {
  referenceCount: number;
  files: string[];
  environmentsChecked: FlagEnvironmentCheck[];
  reason: string;
}

export interface UnusedFlagCandidate {
  flagName: string;
  featureId: number;
  confidence: FlagConfidence;
  evidence: FlagCandidateEvidence;
  scoped?: boolean;
}

export interface StaleFlagCandidate {
  flagName: string;
  featureId: number;
  winningBranch: "enabled" | "disabled";
  confidence: FlagConfidence;
  evidence: FlagCandidateEvidence;
}

export interface DiscoveredFlagReferenceDto {
  id: number;
  flagName: string;
  filePath: string;
  lineNumber: number;
  pattern: string;
  snippet: string;
  matched: boolean;
  featureFlagId: number | null;
}

export interface DependencyEdgeDto {
  sourceFile: string;
  targetFile: string;
  importType: string;
}

export interface ScanSummaryDto {
  id: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  status: ScanStatusValue;
  filesScanned: number;
  filesSkipped: number;
  skippedBreakdown: SkippedBreakdown;
  flagsmithStatus: FlagsmithScanStatus;
  truncated: boolean;
  errorMessage: string | null;
  totalReferences: number;
  matchedReferences: number;
  unmatchedReferences: number;
  createdAt: string;
  completedAt: string | null;
  scanPath?: string | null;
  scopeLimitedNote?: string | null;
}

export interface ScanDetailDto extends ScanSummaryDto {
  results: DiscoveredFlagReferenceDto[];
  dependencies: DependencyEdgeDto[];
  dynamicWarnings: DynamicFlagWarning[];
  unusedFlags: UnusedFlagCandidate[];
  staleCandidates: StaleFlagCandidate[];
  scanPath?: string | null;
  scopeLimitedNote?: string | null;
}

export interface FlagImpactGroup {
  flagName: string;
  matched: boolean;
  directFiles: string[];
  inferredImpactedFiles: Array<{
    filePath: string;
    depth: number;
    via: string[];
  }>;
}

export interface ScanImpactDto {
  scanId: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  limitations: string[];
  impacts: FlagImpactGroup[];
}
