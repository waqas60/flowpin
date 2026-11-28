import type { FlagsmithService } from "./flagsmith.service.js";
import type { GitHubService, GitHubTargetInput } from "./github.service.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type { FlagsmithRepository } from "../repositories/flagsmith.repository.js";
import type {
  SnapshotListFilters,
  WorkflowRepository,
} from "../repositories/workflow.repository.js";
import { GitHubApiError, NotFoundError } from "../utils/errors.js";
import type { FlagsmithOverviewDto } from "../types/flagsmith.js";
import type { GitHubRepositorySummaryDto } from "../types/github.js";
import type {
  PinnedFlagsMap,
  StartWorkflowSnapshotInput,
  WorkflowDto,
  WorkflowSnapshotDto,
  WorkflowStatusValue,
} from "../types/workflow.js";

export interface WorkflowContextDto {
  flagsmith: FlagsmithOverviewDto;
  repository: GitHubRepositorySummaryDto;
}

export interface WorkflowService {
  getWorkflowContext(target?: GitHubTargetInput): Promise<WorkflowContextDto>;
  startWorkflowSnapshot(
    input: StartWorkflowSnapshotInput
  ): Promise<WorkflowSnapshotDto>;
  listWorkflowSnapshots(
    filters?: SnapshotListFilters
  ): Promise<WorkflowSnapshotDto[]>;
  listWorkflows(filters?: {
    status?: WorkflowStatusValue;
    repositoryFullName?: string;
  }): Promise<WorkflowDto[]>;
  getWorkflowSnapshot(snapshotId: string): Promise<WorkflowSnapshotDto>;
  updateWorkflowSnapshotStatus(
    snapshotId: string,
    status: WorkflowStatusValue
  ): Promise<WorkflowSnapshotDto>;
  completeWorkflowSnapshot(snapshotId: string): Promise<WorkflowSnapshotDto>;
}

export function createWorkflowService({
  flagsmithService,
  githubService,
  workflowRepository,
  repositoryRepo,
  flagsmithRepository = null,
}: {
  flagsmithService: FlagsmithService;
  githubService: GitHubService;
  workflowRepository: WorkflowRepository;
  repositoryRepo: RepositoryRepository;
  flagsmithRepository?: FlagsmithRepository | null;
}): WorkflowService {
  return {
    async getWorkflowContext(target = {}) {
      const [flagsmith, repository] = await Promise.all([
        flagsmithService.getFlagsmithOverview(),
        githubService.getRepositorySummary(target),
      ]);

      return { flagsmith, repository };
    },

    async startWorkflowSnapshot(input) {
      const [repositorySummary, features, states] = await Promise.all([
        githubService.getRepositorySummary({
          owner: input.owner,
          repo: input.repo,
          branch: input.branch,
        }),
        flagsmithService.getFeatures(),
        flagsmithService.getEnvironmentFeatureStates(input.environmentId),
      ]);

      if (
        !repositorySummary.fullName ||
        !repositorySummary.branch ||
        !repositorySummary.latestCommitSha
      ) {
        throw new GitHubApiError(
          "Unable to retrieve complete GitHub repository and commit metadata for workflow snapshot",
          502,
          "GITHUB_INCOMPLETE_METADATA"
        );
      }

      const persistedRepo = await repositoryRepo.upsert({
        githubRepoId: repositorySummary.id,
        owner: repositorySummary.owner,
        name: repositorySummary.name,
        fullName: repositorySummary.fullName,
        defaultBranch: repositorySummary.defaultBranch,
        isPrivate: repositorySummary.private,
        htmlUrl: repositorySummary.htmlUrl,
        lastCommitSha: repositorySummary.latestCommitSha,
      });

      const persistedEnv = flagsmithRepository
        ? await flagsmithRepository.findEnvironmentByFlagsmithId(input.environmentId)
        : null;

      const stateByFeatureId = new Map(states.map((state) => [state.feature, state]));
      const pinnedFlags: PinnedFlagsMap = {};

      for (const feature of features) {
        const state = stateByFeatureId.get(feature.id);
        pinnedFlags[feature.name] = {
          featureId: feature.id,
          type: feature.type,
          enabled: state ? state.enabled : Boolean(feature.defaultEnabled),
          value: state ? state.featureStateValue : feature.initialValue,
        };
      }

      const projectId = features[0]?.project ?? null;

      return workflowRepository.createWorkflowAndSnapshot({
        workflowName: (input.workflowName ?? "default-workflow").trim(),
        repositoryId: persistedRepo.id,
        environmentId: persistedEnv?.id ?? null,
        flagsmithProjectId: projectId,
        flagsmithEnvId: input.environmentId,
        branch: repositorySummary.branch,
        commitSha: repositorySummary.latestCommitSha,
        flags: pinnedFlags,
      });
    },

    async listWorkflowSnapshots(filters = {}) {
      return workflowRepository.findSnapshots(filters);
    },

    async listWorkflows(filters = {}) {
      return workflowRepository.findWorkflows(filters);
    },

    async getWorkflowSnapshot(snapshotId) {
      const snapshot = await workflowRepository.findSnapshotById(snapshotId);
      if (!snapshot) {
        throw new NotFoundError(
          `Workflow snapshot ${snapshotId} was not found`,
          "SNAPSHOT_NOT_FOUND"
        );
      }
      return snapshot;
    },

    async updateWorkflowSnapshotStatus(snapshotId, status) {
      const existing = await this.getWorkflowSnapshot(snapshotId);
      const completedAt =
        status === "COMPLETED"
          ? existing.completedAt
            ? new Date(existing.completedAt)
            : new Date()
          : null;

      const updated = await workflowRepository.updateSnapshotStatus(
        snapshotId,
        status,
        completedAt
      );
      if (!updated) {
        throw new NotFoundError(
          `Workflow snapshot ${snapshotId} was not found`,
          "SNAPSHOT_NOT_FOUND"
        );
      }
      return updated;
    },

    async completeWorkflowSnapshot(snapshotId) {
      return this.updateWorkflowSnapshotStatus(snapshotId, "COMPLETED");
    },
  };
}
