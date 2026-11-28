export type ScanStatusValue = "PENDING" | "COMPLETED" | "FAILED";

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
  truncated: boolean;
  errorMessage: string | null;
  totalReferences: number;
  matchedReferences: number;
  unmatchedReferences: number;
  createdAt: string;
  completedAt: string | null;
}

export interface ScanDetailDto extends ScanSummaryDto {
  results: DiscoveredFlagReferenceDto[];
  dependencies: DependencyEdgeDto[];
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
