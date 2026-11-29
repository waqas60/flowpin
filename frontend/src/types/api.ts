export interface AuthUser {
  id: string;
  githubId: number;
  githubUsername: string;
  githubDisplayName: string | null;
  githubAvatarUrl: string | null;
  email: string | null;
  onboardingCompleted: boolean;
}

export interface GitHubConnectionStatus {
  connected: boolean;
  installationId: number | null;
  githubLogin: string | null;
  avatarUrl: string | null;
  scope: string | null;
  status: string;
  lastSyncedAt: string | null;
}

export interface FlagsmithConnectionStatus {
  connected: boolean;
  apiUrl: string | null;
  projectId: number | null;
  projectName: string | null;
  status: string;
  lastSyncedAt: string | null;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface HealthStatus {
  status: string;
  message: string;
  database: {
    connected: boolean;
    provider: string;
    state: string;
  };
}

export interface GitHubRepositorySummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  branch: string;
  htmlUrl: string;
  latestCommitSha: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
}

export interface GitHubBranch {
  name: string;
  commitSha: string;
  protected: boolean;
}

export interface WebhookDelivery {
  id: number;
  deliveryId: string;
  event: string;
  action: string | null;
  repositoryFullName: string | null;
  status: string;
  summary: string | null;
  receivedAt: string;
}

export interface FlagsmithEnvironment {
  id: number;
  name: string;
  description: string | null;
  project: number | null;
}

export interface FlagsmithFeature {
  id: number;
  name: string;
  description: string | null;
  type: string | null;
  defaultEnabled: boolean | null;
  initialValue: string | number | boolean | null;
  isArchived: boolean | null;
}

export interface FlagsmithFeatureState {
  id: number;
  feature: number;
  environment: number | null;
  enabled: boolean;
  featureStateValue: string | number | boolean | null;
}

export interface FlagsmithOverview {
  project: {
    id: number;
    name: string;
    uuid: string | null;
  };
  environments: FlagsmithEnvironment[];
  features: FlagsmithFeature[];
}

export type WorkflowStatus = "ACTIVE" | "COMPLETED" | "FAILED" | "CANCELLED";

export interface WorkflowSnapshot {
  id: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowStatus;
  environmentId: number;
  branch: string;
  commitSha: string;
  repository: {
    id: number;
    owner: string;
    name: string;
    fullName: string;
  };
  flags: Record<
    string,
    {
      featureId: number;
      type: string | null;
      enabled: boolean;
      value: string | number | boolean | null;
    }
  >;
  createdAt: string;
  completedAt: string | null;
}

export interface ScanSummary {
  id: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  filesScanned: number;
  filesSkipped: number;
  truncated: boolean;
  errorMessage: string | null;
  totalReferences: number;
  matchedReferences: number;
  unmatchedReferences: number;
  createdAt: string;
}

export interface ScanDetail extends ScanSummary {
  results: Array<{
    id: number;
    flagName: string;
    filePath: string;
    lineNumber: number;
    pattern: string;
    snippet: string;
    matched: boolean;
  }>;
  dependencies: Array<{
    sourceFile: string;
    targetFile: string;
    importType: string;
  }>;
}

export interface ScanImpact {
  scanId: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  limitations: string[];
  impacts: Array<{
    flagName: string;
    matched: boolean;
    directFiles: string[];
    inferredImpactedFiles: Array<{
      filePath: string;
      depth: number;
      via: string[];
    }>;
  }>;
}
