export type WorkflowStatusValue = "ACTIVE" | "COMPLETED" | "FAILED" | "CANCELLED";

export interface PinnedFlagValue {
  featureId: number;
  type: string | null;
  enabled: boolean;
  value: string | number | boolean | null;
}

export type PinnedFlagsMap = Record<string, PinnedFlagValue>;

export interface WorkflowRepositoryDto {
  id: number;
  githubRepoId: number | null;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  htmlUrl: string | null;
}

export interface WorkflowSnapshotDto {
  id: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowStatusValue;
  environmentId: number;
  branch: string;
  commitSha: string;
  repository: WorkflowRepositoryDto;
  flags: PinnedFlagsMap;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface WorkflowDto {
  id: string;
  name: string;
  status: WorkflowStatusValue;
  branch: string;
  flagsmithProjectId: number | null;
  flagsmithEnvironmentId: number;
  repository: WorkflowRepositoryDto;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  snapshots?: WorkflowSnapshotDto[];
}

export interface StartWorkflowSnapshotInput {
  environmentId: number;
  workflowName?: string;
  owner?: string;
  repo?: string;
  branch?: string;
}
