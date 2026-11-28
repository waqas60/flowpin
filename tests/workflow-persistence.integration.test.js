import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { WorkflowSnapshot } from "../models/workflowSnapshot.model.js";
import { createWorkflowSnapshotRepository } from "../repositories/workflowSnapshot.repository.js";
import { createWorkflowService } from "../services/workflow.service.js";

const TEST_DB_URI = (process.env.MONGODB_TEST_URI || "").trim();

describe(
  "MongoDB real persistence integration",
  { skip: TEST_DB_URI ? false : "MONGODB_TEST_URI is not configured" },
  () => {
    it("persists workflow snapshots across database disconnect and reconnect", async () => {
      const env = { MONGODB_URI: TEST_DB_URI, MONGODB_DB_NAME: "flowpin_test" };
      await connectDatabase({ env });

      let createdId = null;
      try {
        const service1 = createWorkflowService({
          flagsmithService: {
            async getFeatures() {
              return [{ id: 1, name: "test_flag", type: "STANDARD", defaultEnabled: false, initialValue: null }];
            },
            async getEnvironmentFeatureStates() {
              return [{ id: 10, feature: 1, environment: 101, enabled: true, featureStateValue: null }];
            },
          },
          githubService: {
            async getRepositorySummary() {
              return {
                id: 99,
                owner: "waqas60",
                name: "flowpin",
                fullName: "waqas60/flowpin",
                defaultBranch: "main",
                branch: "main",
                latestCommitSha: "integration-test-sha",
                htmlUrl: "https://github.com/waqas60/flowpin",
              };
            },
          },
          snapshotRepository: createWorkflowSnapshotRepository(),
        });

        const created = await service1.startWorkflowSnapshot({
          environmentId: 101,
          workflowName: "integration-restart-check",
        });
        createdId = created.id;

        // Simulate process restart by closing and reopening DB connection with a fresh service
        await disconnectDatabase();
        await connectDatabase({ env });

        const service2 = createWorkflowService({
          snapshotRepository: createWorkflowSnapshotRepository(),
        });
        const reloaded = await service2.getWorkflowSnapshot(createdId);
        assert.equal(reloaded.id, createdId);
        assert.equal(reloaded.repository.commitSha, "integration-test-sha");

        const completed = await service2.completeWorkflowSnapshot(createdId);
        assert.equal(completed.status, "completed");
        assert.ok(completed.completedAt);
      } finally {
        if (createdId) {
          await WorkflowSnapshot.deleteOne({ snapshotId: createdId });
        }
        await disconnectDatabase();
      }
    });
  }
);
