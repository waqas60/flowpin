import { Octokit } from "octokit";
import { createAppAuth } from "@octokit/auth-app";
import { GitHubApiError } from "../../utils/errors.js";
import { getGitHubConfig, type GitHubConfig } from "../../config/env.js";
import type { GitHubTreeEntry } from "../../types/github.js";

export interface RawGitHubRepository {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
  html_url: string;
}

export interface RawGitHubCommit {
  sha: string;
  commit: {
    message: string;
    author?: { date?: string } | null;
  };
}

export interface RawGitHubBranch {
  name: string;
  commit: { sha: string };
  protected: boolean;
}

export interface OctokitLike {
  request(
    route: string,
    params?: Record<string, unknown>
  ): Promise<{ data: unknown; headers?: Record<string, string | number | undefined> }>;
}

export type OctokitFactory = (config: GitHubConfig) => Promise<OctokitLike>;

function mapGitHubError(
  error: unknown,
  isWrite = false,
  route = ""
): GitHubApiError {
  const errObj = error as { status?: number; response?: { status?: number } };
  const status = errObj?.status ?? errObj?.response?.status;

  if (status === 401) {
    return new GitHubApiError(
      "GitHub authentication failed: check App ID, installation ID, or private key",
      401,
      "GITHUB_UNAUTHORIZED"
    );
  }
  if (status === 403) {
    if (isWrite) {
      const permissions = route.includes("/check-runs")
        ? "'checks: write'"
        : "'contents: write' and 'pull_requests: write'";
      return new GitHubApiError(
        `GitHub denied write access: ensure the FlowPin GitHub App has ${permissions} permissions.`,
        403,
        "GITHUB_WRITE_FORBIDDEN"
      );
    }
    return new GitHubApiError(
      "GitHub access denied: insufficient App permissions or rate limit exceeded",
      403,
      "GITHUB_FORBIDDEN"
    );
  }
  if (status === 404) {
    if (isWrite) {
      return new GitHubApiError(
        route.includes("/check-runs")
          ? "GitHub check-run target not found or inaccessible: verify repository access and the GitHub App's 'checks: write' permission."
          : "GitHub write target not found or inaccessible: verify repository access and GitHub App permissions ('contents: write', 'pull_requests: write').",
        404,
        "GITHUB_WRITE_NOT_FOUND"
      );
    }
    return new GitHubApiError(
      "GitHub repository, branch, or installation was not found",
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

async function defaultOctokitFactory(config: GitHubConfig): Promise<OctokitLike> {
  const appOctokit = new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: config.appId,
      privateKey: config.privateKey,
    },
  });

  const installationAuth = (await appOctokit.auth({
    type: "installation",
    installationId: config.installationId,
  })) as { token: string };

  return new Octokit({
    auth: installationAuth.token,
  }) as unknown as OctokitLike;
}

export interface GitHubClient {
  resolveConfig(): GitHubConfig;
  listInstalledRepositories(): Promise<RawGitHubRepository[]>;
  getRepository(params: { owner: string; repo: string }): Promise<RawGitHubRepository>;
  getLatestCommit(params: {
    owner: string;
    repo: string;
    branch?: string;
  }): Promise<RawGitHubCommit | null>;
  listBranches(params: { owner: string; repo: string }): Promise<RawGitHubBranch[]>;
  getRepositoryTree(params: {
    owner: string;
    repo: string;
    treeSha: string;
  }): Promise<{ entries: GitHubTreeEntry[]; truncated: boolean }>;
  getFileContent(params: {
    owner: string;
    repo: string;
    path: string;
    ref: string;
  }): Promise<string>;
  getRef(params: { owner: string; repo: string; ref: string }): Promise<{ sha: string }>;
  createBranch(params: {
    owner: string;
    repo: string;
    branch: string;
    sha: string;
  }): Promise<void>;
  commitFiles(params: {
    owner: string;
    repo: string;
    branch: string;
    baseCommitSha: string;
    message: string;
    files: Array<{ path: string; content: string }>;
  }): Promise<{ commitSha: string }>;
  findOpenPullRequest(params: {
    owner: string;
    repo: string;
    head: string;
    base: string;
  }): Promise<{ number: number; htmlUrl: string } | null>;
  createPullRequest(params: {
    owner: string;
    repo: string;
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<{ number: number; htmlUrl: string }>;
  deleteBranch(params: { owner: string; repo: string; branch: string }): Promise<void>;
  getRepositoryInstallation?(params: {
    owner: string;
    repo: string;
  }): Promise<{ id: number; permissions: Record<string, string>; repositorySelection: string }>;
  listPullRequestFiles?(params: {
    owner: string;
    repo: string;
    pullNumber: number;
  }): Promise<Array<{ filename: string; status: string; additions: number; deletions: number }>>;
  createCheckRun?(params: {
    owner: string;
    repo: string;
    name: string;
    headSha: string;
    conclusion: "success" | "neutral" | "failure" | "cancelled" | "timed_out" | "action_required";
    title: string;
    summary: string;
    text?: string;
  }): Promise<{ id: number; htmlUrl: string }>;
}

const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 10_000;

function parseRetryAfterMs(error: unknown): number | null {
  const errObj = error as {
    status?: number;
    response?: {
      status?: number;
      headers?: Record<string, string | number | undefined>;
    };
  };
  const status = errObj?.status ?? errObj?.response?.status;
  const headers = errObj?.response?.headers;
  const retryAfterRaw = headers?.["retry-after"];
  const remaining = headers?.["x-ratelimit-remaining"];

  if (status === 429 || (status === 403 && (retryAfterRaw !== undefined || remaining === "0"))) {
    if (retryAfterRaw !== undefined) {
      const seconds = Number(retryAfterRaw);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
      }
    }
    return 1000;
  }
  return null;
}

export function createGitHubClient({
  config = null,
  accessToken = null,
  octokitFactory = defaultOctokitFactory,
  sleepFn = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  config?: GitHubConfig | null;
  accessToken?: string | null;
  octokitFactory?: OctokitFactory;
  sleepFn?: (ms: number) => Promise<void>;
} = {}): GitHubClient {
  let cachedOctokit: OctokitLike | null = null;

  function resolveConfig(): GitHubConfig {
    if (accessToken) {
      return {
        appId: "oauth",
        installationId: 0,
        privateKey: "",
        defaultOwner: null,
        defaultRepo: null,
      };
    }
    return config ?? getGitHubConfig();
  }

  async function getOctokit(): Promise<OctokitLike> {
    if (cachedOctokit) {
      return cachedOctokit;
    }
    if (accessToken) {
      cachedOctokit = new Octokit({ auth: accessToken }) as unknown as OctokitLike;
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

  async function runRequest<T>(
    route: string,
    params?: Record<string, unknown>,
    { isWrite = false }: { isWrite?: boolean } = {}
  ): Promise<T> {
    const octokit = await getOctokit();
    for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt += 1) {
      try {
        const response = await octokit.request(route, params);
        return response.data as T;
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status === 401) {
          cachedOctokit = null;
        }
        const retryMs = parseRetryAfterMs(error);
        if (retryMs !== null && attempt < MAX_RATE_LIMIT_RETRIES) {
          await sleepFn(retryMs);
          continue;
        }
        throw mapGitHubError(error, isWrite, route);
      }
    }
    throw new GitHubApiError("Failed to communicate with GitHub API", 502, "GITHUB_NETWORK_ERROR");
  }

  return {
    resolveConfig,

    async listInstalledRepositories() {
      const allRepos: RawGitHubRepository[] = [];
      if (accessToken) {
        for (let page = 1; page <= 10; page += 1) {
          const batch = await runRequest<RawGitHubRepository[]>("GET /user/repos", {
            per_page: 100,
            page,
            sort: "updated",
            affiliation: "owner,collaborator,organization_member",
          });
          const items = Array.isArray(batch) ? batch : [];
          allRepos.push(...items);
          if (items.length < 100) {
            break;
          }
        }
        return allRepos;
      }

      for (let page = 1; page <= 10; page += 1) {
        const data = await runRequest<{ repositories?: RawGitHubRepository[] }>(
          "GET /installation/repositories",
          { per_page: 100, page }
        );
        const batch = Array.isArray(data.repositories) ? data.repositories : [];
        allRepos.push(...batch);
        if (batch.length < 100) break;
      }
      return allRepos;
    },

    async getRepository({ owner, repo }) {
      return runRequest<RawGitHubRepository>("GET /repos/{owner}/{repo}", {
        owner,
        repo,
      });
    },

    async getLatestCommit({ owner, repo, branch }) {
      const params: Record<string, unknown> = { owner, repo, per_page: 1 };
      if (branch) {
        params.sha = branch;
      }
      const commits = await runRequest<RawGitHubCommit[]>(
        "GET /repos/{owner}/{repo}/commits",
        params
      );
      return Array.isArray(commits) ? (commits[0] ?? null) : null;
    },

    async listBranches({ owner, repo }) {
      const allBranches: RawGitHubBranch[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const batch = await runRequest<RawGitHubBranch[]>(
          "GET /repos/{owner}/{repo}/branches",
          { owner, repo, per_page: 100, page }
        );
        if (!Array.isArray(batch) || batch.length === 0) break;
        allBranches.push(...batch);
        if (batch.length < 100) break;
      }
      return allBranches;
    },

    async getRepositoryTree({ owner, repo, treeSha }) {
      const data = await runRequest<{
        tree?: Array<{ path?: string; type?: string; size?: number; sha?: string }>;
        truncated?: boolean;
      }>("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", {
        owner,
        repo,
        tree_sha: treeSha,
        recursive: "1",
      });

      const entries: GitHubTreeEntry[] = (data.tree ?? [])
        .filter(
          (item): item is { path: string; type: "blob" | "tree"; size?: number; sha: string } =>
            typeof item.path === "string" &&
            typeof item.sha === "string" &&
            (item.type === "blob" || item.type === "tree")
        )
        .map((item) => ({
          path: item.path,
          type: item.type,
          size: item.size,
          sha: item.sha,
        }));

      return {
        entries,
        truncated: Boolean(data.truncated),
      };
    },

    async getFileContent({ owner, repo, path, ref }) {
      const data = await runRequest<{
        content?: string;
        encoding?: string;
        type?: string;
      }>("GET /repos/{owner}/{repo}/contents/{path}", {
        owner,
        repo,
        path,
        ref,
      });

      if (data.type !== "file" || typeof data.content !== "string") {
        throw new GitHubApiError(
          `Unsupported GitHub content type for ${path}`,
          422,
          "GITHUB_UNSUPPORTED_CONTENT"
        );
      }

      if (data.encoding === "base64") {
        return Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8");
      }

      return data.content;
    },

    async getRef({ owner, repo, ref }) {
      const data = await runRequest<{ object?: { sha?: string } }>(
        "GET /repos/{owner}/{repo}/git/ref/{ref}",
        { owner, repo, ref }
      );
      const sha = data.object?.sha;
      if (!sha) {
        throw new GitHubApiError("GitHub ref SHA missing", 502, "GITHUB_INVALID_RESPONSE");
      }
      return { sha };
    },

    async createBranch({ owner, repo, branch, sha }) {
      await runRequest(
        "POST /repos/{owner}/{repo}/git/refs",
        { owner, repo, ref: `refs/heads/${branch}`, sha },
        { isWrite: true }
      );
    },

    async commitFiles({ owner, repo, branch, baseCommitSha, message, files }) {
      const baseCommit = await runRequest<{ tree?: { sha?: string } }>(
        "GET /repos/{owner}/{repo}/git/commits/{commit_sha}",
        { owner, repo, commit_sha: baseCommitSha },
        { isWrite: true }
      );
      const baseTreeSha = baseCommit.tree?.sha;
      if (!baseTreeSha) {
        throw new GitHubApiError("Base commit tree SHA missing", 502, "GITHUB_INVALID_RESPONSE");
      }

      const treeItems: Array<{ path: string; mode: string; type: string; sha: string }> = [];
      const baseTree = await runRequest<{
        tree?: Array<{ path?: string; mode?: string; type?: string }>;
      }>(
        "GET /repos/{owner}/{repo}/git/trees/{tree_sha}",
        { owner, repo, tree_sha: baseTreeSha, recursive: "1" },
        { isWrite: true }
      );
      const baseModes = new Map(
        (baseTree.tree ?? [])
          .filter((item) => typeof item.path === "string")
          .map((item) => [item.path as string, item.mode || "100644"])
      );
      for (const file of files) {
        const blob = await runRequest<{ sha: string }>(
          "POST /repos/{owner}/{repo}/git/blobs",
          {
            owner,
            repo,
            content: Buffer.from(file.content, "utf8").toString("base64"),
            encoding: "base64",
          },
          { isWrite: true }
        );
        treeItems.push({
          path: file.path,
          mode: baseModes.get(file.path) ?? "100644",
          type: "blob",
          sha: blob.sha,
        });
      }

      const newTree = await runRequest<{ sha: string }>(
        "POST /repos/{owner}/{repo}/git/trees",
        {
          owner,
          repo,
          base_tree: baseTreeSha,
          tree: treeItems,
        },
        { isWrite: true }
      );

      const newCommit = await runRequest<{ sha: string }>(
        "POST /repos/{owner}/{repo}/git/commits",
        {
          owner,
          repo,
          message,
          tree: newTree.sha,
          parents: [baseCommitSha],
        },
        { isWrite: true }
      );

      await runRequest(
        "PATCH /repos/{owner}/{repo}/git/refs/heads/{ref}",
        {
          owner,
          repo,
          ref: branch,
          sha: newCommit.sha,
        },
        { isWrite: true }
      );

      return { commitSha: newCommit.sha };
    },

    async findOpenPullRequest({ owner, repo, head, base }) {
      const pulls = await runRequest<Array<{ number: number; html_url: string }>>(
        "GET /repos/{owner}/{repo}/pulls",
        {
          owner,
          repo,
          state: "open",
          head,
          base,
        }
      );
      const first = Array.isArray(pulls) ? pulls[0] : undefined;
      return first ? { number: first.number, htmlUrl: first.html_url } : null;
    },

    async createPullRequest({ owner, repo, title, body, head, base }) {
      const pr = await runRequest<{ number: number; html_url: string }>(
        "POST /repos/{owner}/{repo}/pulls",
        { owner, repo, title, body, head, base },
        { isWrite: true }
      );
      return { number: pr.number, htmlUrl: pr.html_url };
    },

    async deleteBranch({ owner, repo, branch }) {
      await runRequest(
        "DELETE /repos/{owner}/{repo}/git/refs/heads/{ref}",
        { owner, repo, ref: branch },
        { isWrite: true }
      );
    },
    async getRepositoryInstallation({ owner, repo }) {
      const appConfig = accessToken ? getGitHubConfig() : resolveConfig();
      const appOctokit = new Octokit({
        authStrategy: createAppAuth,
        auth: {
          appId: appConfig.appId,
          privateKey: appConfig.privateKey,
        },
      });
      try {
        const { data } = await appOctokit.request(
          "GET /repos/{owner}/{repo}/installation",
          { owner, repo }
        );
        const installation = data as {
          id: number;
          permissions?: Record<string, string>;
          repository_selection?: string;
        };
        return {
          id: installation.id,
          permissions: installation.permissions ?? {},
          repositorySelection: installation.repository_selection ?? "selected",
        };
      } catch (error) {
        throw mapGitHubError(error);
      }
    },
    async listPullRequestFiles({ owner, repo, pullNumber }) {
      const files: Array<{ filename: string; status: string; additions: number; deletions: number }> = [];
      for (let page = 1; page <= 10; page += 1) {
        const batch = await runRequest<Array<{
          filename: string;
          status: string;
          additions: number;
          deletions: number;
        }>>("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100,
          page,
        });
        if (!Array.isArray(batch)) break;
        files.push(...batch);
        if (batch.length < 100) break;
      }
      return files;
    },
    async createCheckRun({ owner, repo, name, headSha, conclusion, title, summary, text }) {
      const startedAt = new Date().toISOString();
      const result = await runRequest<{ id: number; html_url: string }>(
        "POST /repos/{owner}/{repo}/check-runs",
        {
          owner,
          repo,
          name,
          head_sha: headSha,
          status: "completed",
          conclusion,
          started_at: startedAt,
          completed_at: new Date().toISOString(),
          output: {
            title,
            summary: summary.slice(0, 65_000),
            ...(text ? { text: text.slice(0, 65_000) } : {}),
          },
        },
        { isWrite: true }
      );
      return { id: result.id, htmlUrl: result.html_url };
    },
  };
}
