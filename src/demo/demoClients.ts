import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FlagsmithClient } from "../integrations/flagsmith/flagsmith.client.js";
import type {
  GitHubClient,
  RawGitHubBranch,
  RawGitHubCommit,
  RawGitHubRepository,
} from "../integrations/github/github.client.js";
import type { AuthRepository } from "../repositories/auth.repository.js";
import type { ConnectionsRepository } from "../repositories/connections.repository.js";
import type { FlagsmithRepository } from "../repositories/flagsmith.repository.js";
import type { ProposalRepository } from "../repositories/proposal.repository.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type { ScanRepository } from "../repositories/scan.repository.js";
import type { ScanJobRepository } from "../repositories/scanJob.repository.js";
import type { WebhookRepository } from "../repositories/webhook.repository.js";
import type { WorkflowRepository } from "../repositories/workflow.repository.js";
import type { AuthenticatedUser } from "../services/auth.service.js";
import type { FlagsmithFeatureDto } from "../types/flagsmith.js";
import type { GitHubTreeEntry } from "../types/github.js";
import type { FlagCleanupProposalDto } from "../types/proposal.js";
import type { ScanDetailDto, ScanSummaryDto } from "../types/scan.js";
import type { WorkflowDto, WorkflowSnapshotDto } from "../types/workflow.js";
import { FlagsmithApiError, GitHubApiError } from "../utils/errors.js";

const DEMO_OWNER = "flowpin-demo";
const DEMO_REPO = "checkout-app";
const DEMO_FULL_NAME = `${DEMO_OWNER}/${DEMO_REPO}`;
const DEMO_COMMIT_SHA = "demo1234567890abcdef1234567890abcdef1234";

export const DEMO_USER: AuthenticatedUser = {
  id: "demo-user-1",
  githubId: 1001,
  githubUsername: "demo-dev",
  githubDisplayName: "FlowPin Demo Developer",
  githubAvatarUrl: null,
  email: "demo@flowpin.local",
  onboardingCompleted: true,
};

function readSeedRepoFiles(seedRoot = path.resolve(process.cwd(), "demo/seed-repo")): Map<string, string> {
  const files = new Map<string, string>();
  if (!fs.existsSync(seedRoot)) {
    return files;
  }

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const rel = path.relative(seedRoot, fullPath).replace(/\\/g, "/");
        files.set(rel, fs.readFileSync(fullPath, "utf8"));
      }
    }
  }

  walk(seedRoot);
  return files;
}

export function createDemoGitHubClient(
  seedRoot?: string
): GitHubClient {
  const baseFiles = readSeedRepoFiles(seedRoot);
  const branches = new Map<string, string>([["main", DEMO_COMMIT_SHA]]);
  const branchFiles = new Map<string, Map<string, string>>([
    ["main", new Map(baseFiles)],
    [DEMO_COMMIT_SHA, new Map(baseFiles)],
  ]);
  const openPrs: Array<{ number: number; htmlUrl: string; head: string; base: string }> = [];
  let nextPrNumber = 101;

  const demoRepo: RawGitHubRepository = {
    id: 900001,
    name: DEMO_REPO,
    full_name: DEMO_FULL_NAME,
    owner: { login: DEMO_OWNER },
    private: false,
    default_branch: "main",
    html_url: `https://github.com/${DEMO_FULL_NAME}`,
  };

  return {
    resolveConfig() {
      return {
        appId: "demo-app",
        installationId: 90001,
        privateKey: "demo-key",
        defaultOwner: DEMO_OWNER,
        defaultRepo: DEMO_REPO,
      };
    },

    async listInstalledRepositories() {
      return [demoRepo];
    },

    async getRepository({ owner, repo }) {
      if (`${owner}/${repo}` !== DEMO_FULL_NAME) {
        throw new GitHubApiError("Demo repository not found", 404, "GITHUB_NOT_FOUND");
      }
      return demoRepo;
    },

    async getLatestCommit({ branch = "main" }) {
      const sha = branches.get(branch) ?? DEMO_COMMIT_SHA;
      const commit: RawGitHubCommit = {
        sha,
        commit: {
          message: "chore: seed demo repository with stale legacy_checkout flag",
          author: { date: new Date().toISOString() },
        },
      };
      return commit;
    },

    async listBranches() {
      return Array.from(branches.entries()).map(([name, sha]): RawGitHubBranch => ({
        name,
        commit: { sha },
        protected: name === "main",
      }));
    },

    async getRepositoryTree({ treeSha }) {
      const fileMap = branchFiles.get(treeSha) ?? baseFiles;
      const entries: GitHubTreeEntry[] = Array.from(fileMap.entries()).map(
        ([filePath, content]) => ({
          path: filePath,
          type: "blob",
          size: Buffer.byteLength(content, "utf8"),
          sha: crypto.createHash("sha1").update(content).digest("hex"),
        })
      );
      return { entries, truncated: false };
    },

    async getFileContent({ path: filePath, ref }) {
      const fileMap = branchFiles.get(ref) ?? baseFiles;
      const content = fileMap.get(filePath);
      if (content === undefined) {
        throw new GitHubApiError(`File ${filePath} not found`, 404, "GITHUB_NOT_FOUND");
      }
      return content;
    },

    async getRef({ ref }) {
      const branch = ref.replace(/^heads\//, "");
      const sha = branches.get(branch);
      if (!sha) {
        throw new GitHubApiError(`Ref ${ref} not found`, 404, "GITHUB_NOT_FOUND");
      }
      return { sha };
    },

    async createBranch({ branch, sha }) {
      branches.set(branch, sha);
      const base = branchFiles.get(sha) ?? baseFiles;
      branchFiles.set(branch, new Map(base));
    },

    async commitFiles({ branch, files }) {
      const commitSha = `demo-${crypto.randomBytes(8).toString("hex")}`;
      const existing = new Map(branchFiles.get(branch) ?? baseFiles);
      for (const file of files) {
        existing.set(file.path, file.content);
      }
      branches.set(branch, commitSha);
      branchFiles.set(branch, existing);
      branchFiles.set(commitSha, existing);
      return { commitSha };
    },

    async findOpenPullRequest({ owner, head, base }) {
      const normalizedHead = head.includes(":") ? head.split(":")[1] ?? head : head;
      const found = openPrs.find(
        (pr) =>
          (pr.head === head || pr.head === `${owner}:${normalizedHead}` || pr.head === normalizedHead) &&
          pr.base === base
      );
      return found ? { number: found.number, htmlUrl: found.htmlUrl } : null;
    },

    async createPullRequest({ head, base }) {
      const prNumber = nextPrNumber++;
      const htmlUrl = `https://github.com/${DEMO_FULL_NAME}/pull/${prNumber}`;
      openPrs.push({ number: prNumber, htmlUrl, head, base });
      return { number: prNumber, htmlUrl };
    },

    async deleteBranch({ branch }) {
      branches.delete(branch);
      branchFiles.delete(branch);
    },
  };
}

export function createDemoFlagsmithClient(): FlagsmithClient {
  const environments = [
    {
      id: 900101,
      name: "Development",
      api_key: "demo-dev-env-key",
      description: "Demo development environment",
      project: 9001,
    },
    {
      id: 900102,
      name: "Staging",
      api_key: "demo-stg-env-key",
      description: "Demo staging environment",
      project: 9001,
    },
    {
      id: 900103,
      name: "Production",
      api_key: "demo-prod-env-key",
      description: "Demo production environment",
      project: 9001,
    },
  ];

  const features = [
    {
      id: 9101,
      name: "legacy_checkout",
      description: "Stale flag enabled across all environments",
      type: "STANDARD",
      default_enabled: true,
      initial_value: null,
      created_date: "2026-01-10T00:00:00Z",
      project: 9001,
      is_archived: false,
      tags: [],
    },
    {
      id: 9102,
      name: "old_banner",
      description: "Unused Flagsmith flag with zero code references",
      type: "STANDARD",
      default_enabled: false,
      initial_value: null,
      created_date: "2026-01-10T00:00:00Z",
      project: 9001,
      is_archived: false,
      tags: [],
    },
    {
      id: 9103,
      name: "new_pricing_ui",
      description: "Live rollout flag enabled in Development only",
      type: "STANDARD",
      default_enabled: false,
      initial_value: null,
      created_date: "2026-02-01T00:00:00Z",
      project: 9001,
      is_archived: false,
      tags: [],
    },
  ];

  const statesByEnvKey = new Map([
    [
      "demo-dev-env-key",
      [
        { id: 1, feature: 9101, environment: 900101, enabled: true, feature_state_value: null, feature_segment: null, identity: null },
        { id: 2, feature: 9102, environment: 900101, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
        { id: 3, feature: 9103, environment: 900101, enabled: true, feature_state_value: null, feature_segment: null, identity: null },
      ],
    ],
    [
      "demo-stg-env-key",
      [
        { id: 4, feature: 9101, environment: 900102, enabled: true, feature_state_value: null, feature_segment: null, identity: null },
        { id: 5, feature: 9102, environment: 900102, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
        { id: 6, feature: 9103, environment: 900102, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
      ],
    ],
    [
      "demo-prod-env-key",
      [
        { id: 7, feature: 9101, environment: 900103, enabled: true, feature_state_value: null, feature_segment: null, identity: null },
        { id: 8, feature: 9102, environment: 900103, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
        { id: 9, feature: 9103, environment: 900103, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
      ],
    ],
  ]);

  function forbidWrite(): never {
    throw new FlagsmithApiError(
      "FlowPin never modifies Flagsmith flags automatically in demo mode.",
      403,
      "FLAGSMITH_READONLY_DEMO"
    );
  }

  return {
    resolveConfig() {
      return {
        baseUrl: "https://demo.flagsmith.local",
        apiToken: "demo-token",
        projectId: "9001",
        timeoutMs: 5000,
      };
    },
    async getProject() {
      return { id: 9001, name: "FlowPin Demo Project", uuid: "demo-project-uuid" };
    },
    async getEnvironments() {
      return environments;
    },
    async getFeatures() {
      return features;
    },
    async getFeature(featureId) {
      const found = features.find((f) => f.id === Number(featureId));
      if (!found) {
        throw new FlagsmithApiError("Feature not found", 404, "FLAGSMITH_NOT_FOUND");
      }
      return found;
    },
    async createFeature() {
      return forbidWrite();
    },
    async updateFeature() {
      return forbidWrite();
    },
    async getEnvironmentFeatureStates(envKey) {
      return statesByEnvKey.get(envKey) ?? [];
    },
    async updateEnvironmentFeatureState() {
      return forbidWrite();
    },
    async updateEnvironmentFeatureV2() {
      return forbidWrite();
    },
  };
}

export function createDemoRepositories() {
  const users = new Map<string, AuthenticatedUser>([[DEMO_USER.id, { ...DEMO_USER }]]);
  let repoIdCounter = 1;
  const repositories = new Map<string, {
    id: number;
    githubRepoId: number | null;
    owner: string;
    name: string;
    fullName: string;
    defaultBranch: string;
    isPrivate: boolean;
    htmlUrl: string | null;
    lastCommitSha: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>();

  const cachedFeatures = new Map<number, FlagsmithFeatureDto[]>();
  const scans = new Map<string, { userId?: string; detail: ScanDetailDto }>();
  const proposals = new Map<string, FlagCleanupProposalDto>();
  const workflows = new Map<string, WorkflowDto>();
  const snapshots = new Map<string, WorkflowSnapshotDto & { userId?: string }>();
  const deliveries = new Map<
    string,
    {
      id: number;
      deliveryId: string;
      event: string;
      action: string | null;
      repositoryId: number | null;
      repositoryFullName: string | null;
      status: string;
      summary: string | null;
      payload: Record<string, unknown>;
      receivedAt: Date;
    }
  >();

  let githubConnected = true;
  let flagsmithConnected = true;

  const toUserRecord = (u: AuthenticatedUser) => ({
    ...u,
    lastLoginAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const authRepo: AuthRepository = {
    async upsertGitHubUser(input) {
      const existing = Array.from(users.values()).find((u) => u.githubId === input.githubId);
      if (existing) {
        existing.githubUsername = input.githubUsername;
        existing.githubDisplayName = input.githubDisplayName;
        existing.githubAvatarUrl = input.githubAvatarUrl;
        existing.email = input.email;
        return toUserRecord(existing);
      }
      const created: AuthenticatedUser = {
        id: `user-${input.githubId}`,
        githubId: input.githubId,
        githubUsername: input.githubUsername,
        githubDisplayName: input.githubDisplayName,
        githubAvatarUrl: input.githubAvatarUrl,
        email: input.email,
        onboardingCompleted: true,
      };
      users.set(created.id, created);
      return toUserRecord(created);
    },
    async findUserById(id) {
      const u = users.get(id);
      return u ? toUserRecord(u) : null;
    },
    async createSession(input) {
      return {
        id: crypto.randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        createdAt: new Date(),
      };
    },
    async findSessionByTokenHash(tokenHash) {
      const user = toUserRecord(users.get(DEMO_USER.id) ?? DEMO_USER);
      return {
        id: "demo-session",
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 86_400_000),
        createdAt: new Date(),
        user,
      };
    },
    async deleteSessionByTokenHash() {},
    async markOnboardingComplete(userId) {
      const u = users.get(userId) ?? DEMO_USER;
      u.onboardingCompleted = true;
      return toUserRecord(u);
    },
  };

  const connectionsRepo: ConnectionsRepository = {
    async upsertGitHubConnection(input) {
      githubConnected = true;
      return {
        connected: true,
        installationId: input.installationId ?? 90001,
        githubLogin: input.githubLogin,
        avatarUrl: input.avatarUrl ?? null,
        scope: input.scope ?? null,
        status: "CONNECTED",
        lastSyncedAt: new Date().toISOString(),
      };
    },
    async getGitHubConnection(userId) {
      if (!githubConnected || userId !== DEMO_USER.id) return null;
      return {
        record: {
          id: "demo-gh-conn",
          userId,
          installationId: 90001,
          githubUserId: DEMO_USER.githubId,
          githubLogin: DEMO_OWNER,
          avatarUrl: null,
          encryptedAccessToken: null,
          encryptedRefreshToken: null,
          tokenExpiresAt: null,
          scope: null,
          status: "CONNECTED",
          lastSyncedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        installationId: 90001,
        accessToken: null,
        refreshToken: null,
      };
    },
    async getGitHubStatus(userId) {
      if (!githubConnected || userId !== DEMO_USER.id) {
        return {
          connected: false,
          installationId: null,
          githubLogin: null,
          avatarUrl: null,
          scope: null,
          status: "DISCONNECTED",
          lastSyncedAt: null,
        };
      }
      return {
        connected: true,
        installationId: 90001,
        githubLogin: DEMO_OWNER,
        avatarUrl: null,
        scope: null,
        status: "CONNECTED",
        lastSyncedAt: new Date().toISOString(),
      };
    },
    async touchGitHubSync() {},
    async deleteGitHubConnection() {
      githubConnected = false;
    },
    async findUserIdsByGitHubInstallation() {
      return githubConnected ? [DEMO_USER.id] : [];
    },
    async upsertFlagsmithConnection(input) {
      flagsmithConnected = true;
      return {
        connected: true,
        apiUrl: input.apiUrl,
        projectId: input.projectId,
        projectName: input.projectName ?? "FlowPin Demo Project",
        status: "CONNECTED",
        lastSyncedAt: new Date().toISOString(),
      };
    },
    async getFlagsmithConnection(userId) {
      if (!flagsmithConnected || userId !== DEMO_USER.id) return null;
      return {
        record: {
          id: "demo-fs-conn",
          userId,
          apiUrl: "https://demo.flagsmith.local",
          encryptedApiToken: "demo",
          projectId: 9001,
          projectName: "FlowPin Demo Project",
          status: "CONNECTED",
          lastSyncedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        apiToken: "demo-token",
      };
    },
    async getFlagsmithStatus(userId) {
      if (!flagsmithConnected || userId !== DEMO_USER.id) {
        return {
          connected: false,
          apiUrl: null,
          projectId: null,
          projectName: null,
          status: "DISCONNECTED",
          lastSyncedAt: null,
        };
      }
      return {
        connected: true,
        apiUrl: "https://demo.flagsmith.local",
        projectId: 9001,
        projectName: "FlowPin Demo Project",
        status: "CONNECTED",
        lastSyncedAt: new Date().toISOString(),
      };
    },
    async touchFlagsmithSync() {},
    async deleteFlagsmithConnection() {
      flagsmithConnected = false;
    },
  };

  const repositoryRepo: RepositoryRepository = {
    async upsert(input) {
      const existing = repositories.get(input.fullName);
      if (existing) {
        existing.lastCommitSha = input.lastCommitSha ?? existing.lastCommitSha;
        existing.updatedAt = new Date();
        return existing;
      }
      const created = {
        id: repoIdCounter++,
        githubRepoId: input.githubRepoId ?? null,
        owner: input.owner,
        name: input.name,
        fullName: input.fullName,
        defaultBranch: input.defaultBranch ?? "main",
        isPrivate: Boolean(input.isPrivate),
        htmlUrl: input.htmlUrl ?? null,
        lastCommitSha: input.lastCommitSha ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      repositories.set(created.fullName, created);
      return created;
    },
    async findByFullName(fullName) {
      return repositories.get(fullName) ?? null;
    },
    async findAll() {
      return Array.from(repositories.values());
    },
  };

  const toFeatureRecord = (projectId: number, f: FlagsmithFeatureDto) => ({
    id: f.id,
    flagsmithFeatureId: f.id,
    flagsmithProjectId: projectId,
    name: f.name,
    description: f.description,
    type: f.type ?? "STANDARD",
    defaultEnabled: Boolean(f.defaultEnabled),
    initialValue: f.initialValue === null ? null : String(f.initialValue),
    isArchived: Boolean(f.isArchived),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const flagsmithRepository: FlagsmithRepository = {
    async syncEnvironments(projectId, environments) {
      return environments.map((e) => ({
        id: e.id,
        flagsmithEnvId: e.id,
        flagsmithProjectId: projectId,
        name: e.name,
        description: e.description,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
    },
    async syncFeatures(projectId, features) {
      cachedFeatures.set(projectId, features);
      return features.map((f) => toFeatureRecord(projectId, f));
    },
    async upsertFeature(projectId, feature) {
      const list = cachedFeatures.get(projectId) ?? [];
      const idx = list.findIndex((f) => f.id === feature.id);
      if (idx >= 0) list[idx] = feature;
      else list.push(feature);
      cachedFeatures.set(projectId, list);
      return toFeatureRecord(projectId, feature);
    },
    async findEnvironmentByFlagsmithId() {
      return null;
    },
    async findFeaturesByProject(projectId) {
      return (cachedFeatures.get(projectId) ?? []).map((f) => toFeatureRecord(projectId, f));
    },
  };

  const workflowRepository: WorkflowRepository = {
    async createWorkflowAndSnapshot(input) {
      const existing = Array.from(snapshots.values()).find(
        (s) =>
          (s.userId ?? null) === (input.userId ?? null) &&
          s.repository.id === input.repositoryId &&
          s.commitSha === input.commitSha &&
          s.environmentId === input.flagsmithEnvId &&
          s.status === "ACTIVE" &&
          s.workflowName === input.workflowName
      );
      if (existing) return existing;

      const repo = Array.from(repositories.values()).find((r) => r.id === input.repositoryId)!;
      const now = new Date().toISOString();
      const workflowId = crypto.randomUUID();
      const snapshotId = crypto.randomUUID();

      const repoSummary = {
        id: repo.id,
        githubRepoId: repo.githubRepoId,
        owner: repo.owner,
        name: repo.name,
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        htmlUrl: repo.htmlUrl,
      };

      workflows.set(workflowId, {
        id: workflowId,
        name: input.workflowName,
        status: "ACTIVE",
        branch: input.branch,
        flagsmithProjectId: input.flagsmithProjectId,
        flagsmithEnvironmentId: input.flagsmithEnvId,
        repository: repoSummary,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      });

      const snap: WorkflowSnapshotDto & { userId?: string } = {
        id: snapshotId,
        workflowId,
        workflowName: input.workflowName,
        status: "ACTIVE",
        environmentId: input.flagsmithEnvId,
        branch: input.branch,
        commitSha: input.commitSha,
        repository: repoSummary,
        flags: input.flags,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        userId: input.userId,
      };
      snapshots.set(snapshotId, snap);
      return snap;
    },
    async findSnapshots(filters = {}) {
      return Array.from(snapshots.values()).filter((s) => {
        if (filters.userId && s.userId !== filters.userId) return false;
        if (filters.status && s.status !== filters.status) return false;
        if (filters.branch && s.branch !== filters.branch) return false;
        if (filters.workflowId && s.workflowId !== filters.workflowId) return false;
        if (filters.repositoryFullName && s.repository.fullName !== filters.repositoryFullName) {
          return false;
        }
        return true;
      });
    },
    async findSnapshotById(snapshotId, userId) {
      const s = snapshots.get(snapshotId);
      if (!s) return null;
      if (userId && s.userId !== userId) return null;
      return s;
    },
    async updateSnapshotStatus(snapshotId, status, completedAt, userId) {
      const s = snapshots.get(snapshotId);
      if (!s || (userId && s.userId !== userId)) return null;
      s.status = status;
      s.completedAt = completedAt ? completedAt.toISOString() : null;
      s.updatedAt = new Date().toISOString();
      const w = workflows.get(s.workflowId);
      if (w) {
        w.status = status;
        w.completedAt = s.completedAt;
      }
      return s;
    },
    async findWorkflows() {
      return Array.from(workflows.values());
    },
  };

  const webhookRepository: WebhookRepository = {
    async findByDeliveryId(deliveryId) {
      return (deliveries.get(deliveryId) as unknown as Awaited<ReturnType<WebhookRepository["findByDeliveryId"]>>) ?? null;
    },
    async createDelivery(input) {
      const rec = {
        id: deliveries.size + 1,
        deliveryId: input.deliveryId,
        event: input.event,
        action: input.action ?? null,
        repositoryId: input.repositoryId ?? null,
        repositoryFullName: input.repositoryFullName ?? null,
        status: input.status,
        summary: input.summary ?? null,
        payload: input.payload,
        receivedAt: new Date(),
      };
      deliveries.set(input.deliveryId, rec);
      return rec as unknown as Awaited<ReturnType<WebhookRepository["createDelivery"]>>;
    },
    async listRecentDeliveries(limit = 25) {
      return Array.from(deliveries.values())
        .slice(0, limit)
        .map((d) => ({
          id: d.id,
          deliveryId: d.deliveryId,
          event: d.event,
          action: d.action,
          repositoryFullName: d.repositoryFullName,
          status: d.status,
          summary: d.summary,
          receivedAt: d.receivedAt.toISOString(),
        }));
    },
  };

  const scanRepository: ScanRepository = {
    async createScan(input) {
      const id = crypto.randomUUID();
      const repo = Array.from(repositories.values()).find((r) => r.id === input.repositoryId)!;
      const now = new Date();
      const detail: ScanDetailDto = {
        id,
        repositoryFullName: repo.fullName,
        branch: input.branch,
        commitSha: input.commitSha,
        status: "PENDING",
        filesScanned: 0,
        filesSkipped: 0,
        skippedBreakdown: { excluded: 0, tooLarge: 0, overCap: 0 },
        flagsmithStatus: "not_connected",
        truncated: false,
        errorMessage: null,
        totalReferences: 0,
        matchedReferences: 0,
        unmatchedReferences: 0,
        createdAt: now.toISOString(),
        completedAt: null,
        results: [],
        dependencies: [],
        dynamicWarnings: [],
        unusedFlags: [],
        staleCandidates: [],
        scanPath: input.scanPath ?? null,
        scopeLimitedNote: input.scanPath
          ? `Scanned only ${input.scanPath}; flags used elsewhere in the repo are not counted.`
          : null,
      };
      scans.set(id, { userId: input.userId, detail });
      return {
        id,
        userId: input.userId ?? null,
        repositoryId: input.repositoryId,
        branch: input.branch,
        commitSha: input.commitSha,
        status: "PENDING",
        filesScanned: 0,
        filesSkipped: 0,
        skippedBreakdown: null,
        flagsmithStatus: "not_connected",
        truncated: false,
        errorMessage: null,
        dynamicWarnings: null,
        unusedFlags: null,
        staleCandidates: null,
        scanPath: input.scanPath ?? null,
        createdAt: now,
        completedAt: null,
      };
    },
    async completeScan(input) {
      const entry = scans.get(input.scanId);
      if (!entry) throw new Error("Scan not found");
      const matched = input.results.filter((r) => r.matched).length;
      const updated: ScanDetailDto = {
        ...entry.detail,
        status: "COMPLETED",
        filesScanned: input.filesScanned,
        filesSkipped: input.filesSkipped,
        skippedBreakdown: input.skippedBreakdown ?? {
          excluded: input.filesSkipped,
          tooLarge: 0,
          overCap: 0,
        },
        flagsmithStatus: input.flagsmithStatus ?? "not_connected",
        truncated: input.truncated,
        totalReferences: input.results.length,
        matchedReferences: matched,
        unmatchedReferences: input.results.length - matched,
        completedAt: new Date().toISOString(),
        results: input.results.map((r, i) => ({ id: i + 1, ...r })),
        dependencies: input.dependencies,
        dynamicWarnings: input.dynamicWarnings ?? [],
        unusedFlags: input.unusedFlags ?? [],
        staleCandidates: input.staleCandidates ?? [],
      };
      entry.detail = updated;
      return updated;
    },
    async failScan(scanId, errorMessage) {
      const entry = scans.get(scanId);
      if (entry) {
        entry.detail.status = "FAILED";
        entry.detail.errorMessage = errorMessage;
        entry.detail.completedAt = new Date().toISOString();
      }
    },
    async findByRepoAndCommit(repositoryId, commitSha) {
      const repo = Array.from(repositories.values()).find((r) => r.id === repositoryId);
      if (!repo) return null;
      const found = Array.from(scans.values()).find(
        (s) =>
          s.detail.repositoryFullName === repo.fullName &&
          s.detail.commitSha === commitSha
      );
      if (!found) return null;
      return {
        id: found.detail.id,
        userId: found.userId ?? null,
        repositoryId,
        branch: found.detail.branch,
        commitSha: found.detail.commitSha,
        status: found.detail.status,
        filesScanned: found.detail.filesScanned,
        filesSkipped: found.detail.filesSkipped,
        skippedBreakdown: null,
        flagsmithStatus: found.detail.flagsmithStatus,
        truncated: found.detail.truncated,
        errorMessage: found.detail.errorMessage,
        dynamicWarnings: null,
        unusedFlags: null,
        staleCandidates: null,
        scanPath: found.detail.scanPath ?? null,
        createdAt: new Date(found.detail.createdAt),
        completedAt: found.detail.completedAt ? new Date(found.detail.completedAt) : null,
      };
    },
    async findAllScans(repoFullName, pagination = {}) {
      const list: ScanSummaryDto[] = Array.from(scans.values())
        .filter((s) => {
          if (pagination.userId && s.userId !== pagination.userId) return false;
          if (repoFullName && s.detail.repositoryFullName !== repoFullName) return false;
          return true;
        })
        .map((s) => s.detail)
        .reverse();
      const offset = pagination.offset ?? 0;
      const limit = pagination.limit ?? 50;
      return list.slice(offset, offset + limit);
    },
    async findScanById(scanId, userId) {
      const entry = scans.get(scanId);
      if (!entry) return null;
      if (userId && entry.userId !== userId) return null;
      return entry.detail;
    },
  };

  const proposalRepository: ProposalRepository = {
    async createOrReturnExisting(input) {
      const existing = Array.from(proposals.values()).find(
        (p) =>
          p.userId === input.userId &&
          p.repositoryId === input.repositoryId &&
          p.flagName === input.flagName &&
          p.baseCommitSha === input.baseCommitSha
      );
      if (existing) {
        return { proposal: existing, created: false };
      }

      const repo = Array.from(repositories.values()).find((r) => r.id === input.repositoryId);
      const now = new Date().toISOString();
      const created: FlagCleanupProposalDto = {
        id: crypto.randomUUID(),
        userId: input.userId,
        repositoryId: input.repositoryId,
        repositoryFullName: repo?.fullName ?? DEMO_FULL_NAME,
        scanId: input.scanId,
        flagName: input.flagName,
        branchBase: input.branchBase,
        baseCommitSha: input.baseCommitSha,
        status: input.status,
        confidence: input.confidence,
        summary: input.summary,
        riskNotes: input.riskNotes,
        edits: input.edits,
        diff: input.diff,
        testResults: input.testResults,
        approvedByUserId: null,
        approvedAt: null,
        prUrl: null,
        prNumber: null,
        error: input.error ?? null,
        createdAt: now,
        updatedAt: now,
      };
      proposals.set(created.id, created);
      return { proposal: created, created: true };
    },
    async findById(id, userId) {
      const p = proposals.get(id);
      if (!p || p.userId !== userId) return null;
      return p;
    },
    async findAllByUser(userId, filters = {}) {
      return Array.from(proposals.values())
        .filter((p) => {
          if (p.userId !== userId) return false;
          if (filters.scanId && p.scanId !== filters.scanId) return false;
          if (filters.flagName && p.flagName !== filters.flagName) return false;
          return true;
        })
        .reverse();
    },
    async updateProposal(id, userId, data) {
      const p = proposals.get(id);
      if (!p || p.userId !== userId) return null;
      Object.assign(p, {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.confidence !== undefined ? { confidence: data.confidence } : {}),
        ...(data.summary !== undefined ? { summary: data.summary } : {}),
        ...(data.riskNotes !== undefined ? { riskNotes: data.riskNotes } : {}),
        ...(data.edits !== undefined ? { edits: data.edits } : {}),
        ...(data.diff !== undefined ? { diff: data.diff } : {}),
        ...(data.testResults !== undefined ? { testResults: data.testResults } : {}),
        ...(data.approvedByUserId !== undefined ? { approvedByUserId: data.approvedByUserId } : {}),
        ...(data.approvedAt !== undefined
          ? { approvedAt: data.approvedAt ? data.approvedAt.toISOString() : null }
          : {}),
        ...(data.prUrl !== undefined ? { prUrl: data.prUrl } : {}),
        ...(data.prNumber !== undefined ? { prNumber: data.prNumber } : {}),
        ...(data.error !== undefined ? { error: data.error } : {}),
        updatedAt: new Date().toISOString(),
      });
      return p;
    },
  };

  const scanJobRepository: ScanJobRepository = {
    async createJob(input) {
      return {
        id: crypto.randomUUID(),
        ...input,
        status: "PENDING",
        attempts: 0,
        lastError: null,
      };
    },
    async markRunning(id) {
      return {
        id,
        userId: DEMO_USER.id,
        repositoryId: 1,
        owner: DEMO_OWNER,
        repo: DEMO_REPO,
        branch: "main",
        commitSha: DEMO_COMMIT_SHA,
        status: "RUNNING",
        attempts: 1,
        lastError: null,
      };
    },
    async markDone() {},
    async markFailed() {},
    async findRecoverableJobs() {
      return [];
    },
  };

  return {
    authRepo,
    connectionsRepo,
    repositoryRepo,
    flagsmithRepository,
    workflowRepository,
    webhookRepository,
    scanRepository,
    proposalRepository,
    scanJobRepository,
  };
}
