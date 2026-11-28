import { randomUUID } from "node:crypto";
import { flagsmithService as defaultFlagsmithService } from "./flagsmith.service.js";
import { githubService as defaultGitHubService } from "./github.service.js";
import { NotFoundError } from "../utils/errors.js";

/**
 * Coordinates Flagsmith feature flags and GitHub repository state into pinned workflow snapshots.
 */
export function createWorkflowService({
  flagsmithService = defaultFlagsmithService,
  githubService = defaultGitHubService,
} = {}) {
  const snapshots = new Map();

  async function getWorkflowContext({ owner, repo } = {}) {
    const [flagsmith, repository] = await Promise.all([
      flagsmithService.getFlagsmithOverview(),
      githubService.getRepositorySummary({ owner, repo }),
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
    workflowName = "default-workflow",
  }) {
    const numericEnvironmentId = Number(environmentId);

    const [repository, features, states] = await Promise.all([
      githubService.getRepositorySummary({ owner, repo }),
      flagsmithService.getFeatures(),
      flagsmithService.getEnvironmentFeatureStates(numericEnvironmentId),
    ]);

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

    const snapshot = {
      id: randomUUID(),
      workflowName: workflowName.trim(),
      status: "active",
      environmentId: numericEnvironmentId,
      repository: {
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        commitSha: repository.latestCommitSha,
      },
      flags: pinnedFlags,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };

    snapshots.set(snapshot.id, snapshot);
    return snapshot;
  }

  function listWorkflowSnapshots() {
    return Array.from(snapshots.values()).reverse();
  }

  function getWorkflowSnapshot(snapshotId) {
    const snapshot = snapshots.get(snapshotId);
    if (!snapshot) {
      throw new NotFoundError(
        `Workflow snapshot ${snapshotId} was not found`,
        "SNAPSHOT_NOT_FOUND"
      );
    }
    return snapshot;
  }

  function completeWorkflowSnapshot(snapshotId) {
    const snapshot = getWorkflowSnapshot(snapshotId);
    if (snapshot.status !== "completed") {
      snapshot.status = "completed";
      snapshot.completedAt = new Date().toISOString();
    }
    return snapshot;
  }

  return {
    getWorkflowContext,
    startWorkflowSnapshot,
    listWorkflowSnapshots,
    getWorkflowSnapshot,
    completeWorkflowSnapshot,
  };
}

export const workflowService = createWorkflowService();
