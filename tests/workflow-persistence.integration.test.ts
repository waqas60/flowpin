import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectDatabase, disconnectDatabase, getPrismaClient } from "../src/config/database.js";
import { createFlagsmithRepository } from "../src/repositories/flagsmith.repository.js";
import { createRepositoryRepository } from "../src/repositories/repository.repository.js";
import { createWorkflowRepository } from "../src/repositories/workflow.repository.js";
import { createWorkflowService } from "../src/services/workflow.service.js";
import type { FlagsmithService } from "../src/services/flagsmith.service.js";
import type { GitHubService } from "../src/services/github.service.js";

const TEST_DATABASE_URL = (process.env.TEST_DATABASE_URL || "").trim();

describe(
  "PostgreSQL real restart-persistence integration",
  { skip: TEST_DATABASE_URL ? false : "TEST_DATABASE_URL is not configured" },
  () => {
    it("persists workflow snapshots across PostgreSQL disconnect and reconnect", async () => {
      const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: TEST_DATABASE_URL };
      process.env.DATABASE_URL = TEST_DATABASE_URL;
      const prisma = getPrismaClient();
      await connectDatabase(env, prisma);

      let createdSnapshotId: string | null = null;
      let createdWorkflowId: string | null = null;

      try {
        const mockFlagsmith = {
          async getFeatures() {
            return [
              {
                id: 999001,
                name: "pg_test_flag",
                description: "Integration test flag",
                type: "STANDARD",
                defaultEnabled: false,
                initialValue: null,
                createdDate: null,
                project: 999,
                isArchived: false,
                tags: [],
              },
            ];
          },
          async getEnvironmentFeatureStates() {
            return [
              {
                id: 999002,
                feature: 999001,
                environment: 99901,
                enabled: true,
                featureStateValue: null,
                featureSegment: null,
                identity: null,
              },
            ];
          },
        } as unknown as FlagsmithService;

        const mockGitHub = {
          async getRepositorySummary() {
            return {
              id: 999999,
              name: "flowpin-pg-test",
              fullName: "test-owner/flowpin-pg-test",
              owner: "test-owner",
              private: false,
              defaultBranch: "main",
              branch: "main",
              htmlUrl: "https://github.com/test-owner/flowpin-pg-test",
              latestCommitSha: "pg-test-commit-sha",
              latestCommitMessage: "test commit",
              latestCommitDate: new Date().toISOString(),
            };
          },
        } as unknown as GitHubService;

        const service1 = createWorkflowService({
          flagsmithService: mockFlagsmith,
          githubService: mockGitHub,
          workflowRepository: createWorkflowRepository(prisma),
          repositoryRepo: createRepositoryRepository(prisma),
          flagsmithRepository: createFlagsmithRepository(prisma),
        });

        const created = await service1.startWorkflowSnapshot({
          environmentId: 99901,
          workflowName: "pg-restart-verification",
        });
        createdSnapshotId = created.id;
        createdWorkflowId = created.workflowId;

        await disconnectDatabase(prisma);
        await connectDatabase(env, prisma);

        const service2 = createWorkflowService({
          flagsmithService: mockFlagsmith,
          githubService: mockGitHub,
          workflowRepository: createWorkflowRepository(prisma),
          repositoryRepo: createRepositoryRepository(prisma),
          flagsmithRepository: createFlagsmithRepository(prisma),
        });

        const reloaded = await service2.getWorkflowSnapshot(createdSnapshotId);
        assert.equal(reloaded.id, createdSnapshotId);
        assert.equal(reloaded.commitSha, "pg-test-commit-sha");

        const completed = await service2.completeWorkflowSnapshot(createdSnapshotId);
        assert.equal(completed.status, "COMPLETED");
        assert.ok(completed.completedAt);
      } finally {
        if (createdWorkflowId) {
          await prisma.workflow.deleteMany({ where: { id: createdWorkflowId } });
        }
        await prisma.repository.deleteMany({
          where: { fullName: "test-owner/flowpin-pg-test" },
        });
        await disconnectDatabase(prisma);
      }
    });
  }
);
