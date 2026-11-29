import { getGitHubConfig } from "../config/env.js";
import {
  createGitHubClient,
  type GitHubClient,
  type RawGitHubBranch,
  type RawGitHubCommit,
  type RawGitHubRepository,
} from "../integrations/github/github.client.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type { ConnectionsRepository } from "../repositories/connections.repository.js";
import { ConfigurationError, UnauthorizedError } from "../utils/errors.js";
import type { GitHubBranchDto, GitHubRepositorySummaryDto } from "../types/github.js";

export function normalizeRepository(
  repoData: RawGitHubRepository,
  latestCommit: RawGitHubCommit | null = null,
  selectedBranch: string | null = null
): GitHubRepositorySummaryDto {
  return {
    id: repoData.id,
    name: repoData.name,
    fullName: repoData.full_name,
    owner: repoData.owner.login,
    private: Boolean(repoData.private),
    defaultBranch: repoData.default_branch,
    branch: selectedBranch ?? repoData.default_branch,
    htmlUrl: repoData.html_url,
    latestCommitSha: latestCommit?.sha ?? null,
    latestCommitMessage: latestCommit?.commit?.message ?? null,
    latestCommitDate: latestCommit?.commit?.author?.date ?? null,
  };
}

export function normalizeBranch(branch: RawGitHubBranch): GitHubBranchDto {
  return {
    name: branch.name,
    commitSha: branch.commit.sha,
    protected: Boolean(branch.protected),
  };
}

export interface GitHubTargetInput {
  owner?: string;
  repo?: string;
  branch?: string;
}

export interface GitHubService {
  listInstalledRepositories(): Promise<GitHubRepositorySummaryDto[]>;
  getRepositorySummary(target?: GitHubTargetInput): Promise<GitHubRepositorySummaryDto>;
  listBranches(target?: GitHubTargetInput): Promise<GitHubBranchDto[]>;
  getClient(): GitHubClient;
  forUser?(userId: string): Promise<GitHubService>;
}

export function createGitHubService({
  client = createGitHubClient(),
  repositoryRepo = null,
  connectionsRepository = null,
}: {
  client?: GitHubClient;
  repositoryRepo?: RepositoryRepository | null;
  connectionsRepository?: ConnectionsRepository | null;
} = {}): GitHubService {
  function resolveTarget(target: GitHubTargetInput = {}): {
    owner: string;
    repo: string;
  } {
    const config = client.resolveConfig();
    const owner = (target.owner || config.defaultOwner || "").trim();
    const repo = (target.repo || config.defaultRepo || "").trim();

    if (!owner || !repo) {
      throw new ConfigurationError(
        "Missing GitHub repository target: provide owner and repo or set GITHUB_OWNER and GITHUB_REPO",
        "MISSING_GITHUB_REPOSITORY"
      );
    }

    return { owner, repo };
  }

  return {
    getClient() {
      return client;
    },

    async listInstalledRepositories() {
      const repos = await client.listInstalledRepositories();
      const summaries = repos.map((repoData) => normalizeRepository(repoData));
      if (repositoryRepo) {
        for (const summary of summaries) {
          await repositoryRepo.upsert({
            githubRepoId: summary.id,
            owner: summary.owner,
            name: summary.name,
            fullName: summary.fullName,
            defaultBranch: summary.defaultBranch,
            isPrivate: summary.private,
            htmlUrl: summary.htmlUrl,
          });
        }
      }
      return summaries;
    },

    async getRepositorySummary(target = {}) {
      const { owner, repo } = resolveTarget(target);
      const repoData = await client.getRepository({ owner, repo });
      const selectedBranch = (target.branch || "").trim() || repoData.default_branch;
      const latestCommit = await client.getLatestCommit({
        owner,
        repo,
        branch: selectedBranch,
      });
      const summary = normalizeRepository(repoData, latestCommit, selectedBranch);

      if (repositoryRepo) {
        await repositoryRepo.upsert({
          githubRepoId: summary.id,
          owner: summary.owner,
          name: summary.name,
          fullName: summary.fullName,
          defaultBranch: summary.defaultBranch,
          isPrivate: summary.private,
          htmlUrl: summary.htmlUrl,
          lastCommitSha: summary.latestCommitSha,
        });
      }

      return summary;
    },

    async listBranches(target = {}) {
      const { owner, repo } = resolveTarget(target);
      const branches = await client.listBranches({ owner, repo });
      return branches.map(normalizeBranch);
    },

    async forUser(userId: string) {
      if (!connectionsRepository) {
        return this;
      }
      const conn = await connectionsRepository.getGitHubConnection(userId);
      if (!conn || conn.record.status !== "CONNECTED") {
        throw new UnauthorizedError(
          "GitHub App is not installed. Install the FlowPin GitHub App to access repositories.",
          "GITHUB_NOT_CONNECTED"
        );
      }
      await connectionsRepository.touchGitHubSync(userId);

      if (conn.installationId) {
        const baseConfig = getGitHubConfig();
        return createGitHubService({
          client: createGitHubClient({
            config: { ...baseConfig, installationId: conn.installationId },
          }),
          repositoryRepo,
        });
      }

      if (conn.accessToken) {
        return createGitHubService({
          client: createGitHubClient({ accessToken: conn.accessToken }),
          repositoryRepo,
        });
      }

      throw new UnauthorizedError(
        "GitHub App installation is incomplete. Please reinstall the GitHub App.",
        "GITHUB_NOT_CONNECTED"
      );
    },
  };
}
