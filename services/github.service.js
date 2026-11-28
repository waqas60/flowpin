import { createGitHubClient } from "../clients/github.client.js";
import { ConfigurationError } from "../utils/errors.js";

/**
 * Normalizes GitHub repository and latest commit details.
 */
export function normalizeRepository(
  repoData,
  latestCommit = null,
  selectedBranch = null
) {
  if (!repoData || typeof repoData !== "object") {
    return null;
  }

  return {
    id: repoData.id ?? null,
    name: repoData.name ?? null,
    fullName: repoData.full_name ?? null,
    owner: repoData.owner?.login ?? null,
    private: Boolean(repoData.private),
    defaultBranch: repoData.default_branch ?? null,
    branch: selectedBranch ?? repoData.default_branch ?? null,
    htmlUrl: repoData.html_url ?? null,
    latestCommitSha: latestCommit?.sha ?? null,
    latestCommitMessage: latestCommit?.commit?.message ?? null,
    latestCommitDate: latestCommit?.commit?.author?.date ?? null,
  };
}

/**
 * Normalizes a GitHub branch summary object.
 */
export function normalizeBranch(branch) {
  if (!branch || typeof branch !== "object") {
    return null;
  }

  return {
    name: branch.name ?? null,
    commitSha: branch.commit?.sha ?? null,
    protected: Boolean(branch.protected),
  };
}

/**
 * Creates the GitHub integration service layer.
 */
export function createGitHubService({ client = createGitHubClient() } = {}) {
  function resolveTarget({ owner, repo } = {}) {
    const config = client.resolveConfig();
    const resolvedOwner = (owner || config.defaultOwner || "").trim();
    const resolvedRepo = (repo || config.defaultRepo || "").trim();

    if (!resolvedOwner || !resolvedRepo) {
      throw new ConfigurationError(
        "Missing GitHub repository target: provide owner and repo or set GITHUB_OWNER and GITHUB_REPO",
        "MISSING_GITHUB_REPOSITORY"
      );
    }

    return { owner: resolvedOwner, repo: resolvedRepo };
  }

  async function getRepositorySummary(target = {}) {
    const { owner, repo } = resolveTarget(target);
    const repoData = await client.getRepository({ owner, repo });
    const selectedBranch = (target.branch || "").trim() || repoData.default_branch;
    const latestCommit = await client.getLatestCommit({
      owner,
      repo,
      branch: selectedBranch,
    });
    return normalizeRepository(repoData, latestCommit, selectedBranch);
  }

  async function listBranches(target = {}) {
    const { owner, repo } = resolveTarget(target);
    const branches = await client.listBranches({ owner, repo });
    return branches.map(normalizeBranch).filter(Boolean);
  }

  return {
    getRepositorySummary,
    listBranches,
  };
}

export const githubService = createGitHubService();
