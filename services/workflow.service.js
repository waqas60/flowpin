import { randomUUID } from "node:crypto";
import { flagsmithService as defaultFlagsmithService } from "./flagsmith.service.js";
import { githubService as defaultGitHubService } from "./github.service.js";
import { createWorkflowSnapshotRepository } from "../repositories/workflowSnapshot.repository.js";
import { WORKFLOW_STATUSES } from "../models/workflowSnapshot.model.js";
import { GitHubApiError, NotFoundError, ValidationError } from "../utils/errors.js";

/**
 * Coordinates Flagsmith feature flags and GitHub repository state into persistent workflow snapshots.
 */
export function createWorkflowService({
  flagsmithService = defaultFlagsmithService,
  githubService = defaultGitHubService,
  snapshotRepository = createWorkflowSnapshotRepository(),
} = {}) {
  async function getWorkflowContext({ owner, repo, branch } = {}) {
    const [flagsmith, repository] = await Promise.all([
      flagsmithService.getFlagsmithOverview(),
      githubService.getRepositorySummary({ owner, repo, branch }),
    ]);

    return {
      flagsmith,
      repository,
    };
  }

  async function startWorkflowSnapshot({
    environmentId,
    owner,
    repo,
    branch,
    workflowName = "default-workflow",
  }) {
    const numericEnvironmentId = Number(environmentId);

    const [repository, features, states] = await Promise.all([
      githubService.getRepositorySummary({ owner, repo, branch }),
      flagsmithService.getFeatures(),
      flagsmithService.getEnvironmentFeatureStates(numericEnvironmentId),
    ]);

    if (!repository?.fullName || !repository?.branch || !repository?.latestCommitSha) {
      throw new GitHubApiError(
        "Unable to retrieve complete GitHub repository and commit metadata for workflow snapshot",
        502,
        "GITHUB_INCOMPLETE_METADATA"
      );
    }

    const stateByFeatureId = new Map(states.map((state) => [state.feature, state]));
    const pinnedFlags = {};

    for (const feature of features) {
      const state = stateByFeatureId.get(feature.id);
      pinnedFlags[feature.name] = {
        featureId: feature.id,
        type: feature.type,
        enabled: state ? state.enabled : Boolean(feature.defaultEnabled),
        value: state ? state.featureStateValue : feature.initialValue,
      };
    }

    return snapshotRepository.create({
      id: randomUUID(),
      workflowName: workflowName.trim(),
      status: "active",
      environmentId: numericEnvironmentId,
      repository: {
        id: repository.id ?? null,
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch ?? null,
        branch: repository.branch,
        commitSha: repository.latestCommitSha,
        htmlUrl: repository.htmlUrl ?? null,
      },
      flags: pinnedFlags,
      completedAt: null,
    });
  }

  async function listWorkflowSnapshots({ status, repositoryFullName } = {}) {
    return snapshotRepository.findAll({ status, repositoryFullName });
  }

  async function getWorkflowSnapshot(snapshotId) {
    const snapshot = await snapshotRepository.findBySnapshotId(snapshotId);
    if (!snapshot) {
      throw new NotFoundError(
        `Workflow snapshot ${snapshotId} was not found`,
        "SNAPSHOT_NOT_FOUND"
      );
    }
    return snapshot;
  }

  async function updateWorkflowSnapshotStatus(snapshotId, status) {
    if (!WORKFLOW_STATUSES.includes(status)) {
      throw new ValidationError(
        `Invalid workflow status: must be one of ${WORKFLOW_STATUSES.join(", ")}`,
        "VALIDATION_ERROR"
      );
    }

    const existing = await getWorkflowSnapshot(snapshotId);
    const completedAt =
      status === "completed"
        ? existing.completedAt ?? new Date()
        : null;

    const updated = await snapshotRepository.updateStatus(snapshotId, {
      status,
      completedAt,
    });
    if (!updated) {
      throw new NotFoundError(
        `Workflow snapshot ${snapshotId} was not found`,
        "SNAPSHOT_NOT_FOUND"
      );
    }
    return updated;
  }

  async function completeWorkflowSnapshot(snapshotId) {
    return updateWorkflowSnapshotStatus(snapshotId, "completed");
  }

  return {
    getWorkflowContext,
    startWorkflowSnapshot,
    listWorkflowSnapshots,
    getWorkflowSnapshot,
    updateWorkflowSnapshotStatus,
    completeWorkflowSnapshot,
  };
}

export const workflowService = createWorkflowService();
