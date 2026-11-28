export interface GitHubRepositorySummaryDto {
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

export interface GitHubBranchDto {
  name: string;
  commitSha: string;
  protected: boolean;
}

export interface GitHubTreeEntry {
  path: string;
  type: "blob" | "tree";
  size?: number;
  sha: string;
}

export interface WebhookProcessResultDto {
  deliveryId: string;
  event: string;
  duplicate: boolean;
  status: string;
  summary: string;
}
