import { Octokit } from "octokit";
import { createAppAuth } from "@octokit/auth-app";
import { GitHubApiError } from "../utils/errors.js";
import { getGitHubConfig } from "../utils/github.config.js";

/**
 * Maps Octokit / GitHub API errors into safe, consistent GitHubApiError instances.
 */
function mapGitHubError(error) {
  const status = error?.status ?? error?.response?.status;

  if (status === 401) {
    return new GitHubApiError(
      "GitHub authentication failed: check App ID, installation ID, or private key",
      401,
      "GITHUB_UNAUTHORIZED"
    );
  }
  if (status === 403) {
    return new GitHubApiError(
      "GitHub access denied: insufficient App permissions or rate limit exceeded",
      403,
      "GITHUB_FORBIDDEN"
    );
  }
  if (status === 404) {
    return new GitHubApiError(
      "GitHub repository or resource not found",
      404,
      "GITHUB_NOT_FOUND"
    );
  }
  if (status === 422) {
    return new GitHubApiError(
      "GitHub rejected the request parameters",
      400,
      "GITHUB_VALIDATION_ERROR"
    );
  }
  if (status === 429) {
    return new GitHubApiError(
      "GitHub API rate limit exceeded; please retry later",
      429,
      "GITHUB_RATE_LIMITED"
    );
  }
  if (status && status >= 500) {
    return new GitHubApiError(
      `GitHub service error (HTTP ${status})`,
      502,
      "GITHUB_UPSTREAM_ERROR"
    );
  }
  return new GitHubApiError(
    "Failed to communicate with GitHub API",
    502,
    "GITHUB_NETWORK_ERROR"
  );
}

async function defaultOctokitFactory(config) {
  const appOctokit = new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: config.appId,
      privateKey: config.privateKey,
    },
  });

  const installationAuth = await appOctokit.auth({
    type: "installation",
    installationId: config.installationId,
  });

  return new Octokit({
    auth: installationAuth.token,
  });
}

/**
 * Creates a read-only GitHub App API client.
 */
export function createGitHubClient({
  config = null,
  octokitFactory = defaultOctokitFactory,
} = {}) {
  let cachedOctokit = null;

  function resolveConfig() {
    return config ?? getGitHubConfig();
  }

  async function getOctokit() {
    if (cachedOctokit) {
      return cachedOctokit;
    }
    const resolvedConfig = resolveConfig();
    try {
      cachedOctokit = await octokitFactory(resolvedConfig);
      return cachedOctokit;
    } catch (error) {
      throw mapGitHubError(error);
    }
  }

  async function runRequest(route, params) {
    const octokit = await getOctokit();
    try {
      const response = await octokit.request(route, params);
      return response.data;
    } catch (error) {
      if (error?.status === 401) {
        cachedOctokit = null;
      }
      throw mapGitHubError(error);
    }
  }

  return {
    resolveConfig,

    async getRepository({ owner, repo }) {
      return runRequest("GET /repos/{owner}/{repo}", { owner, repo });
    },

    async getLatestCommit({ owner, repo, branch }) {
      const params = { owner, repo, per_page: 1 };
      if (branch) {
        params.sha = branch;
      }
      const commits = await runRequest("GET /repos/{owner}/{repo}/commits", params);
      return Array.isArray(commits) ? commits[0] ?? null : null;
    },

    async listBranches({ owner, repo }) {
      const branches = await runRequest("GET /repos/{owner}/{repo}/branches", {
        owner,
        repo,
        per_page: 30,
      });
      return Array.isArray(branches) ? branches : [];
    },
  };
}
