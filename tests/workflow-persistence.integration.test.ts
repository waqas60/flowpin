import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectDatabase, disconnectDatabase, getPrismaClient } from "../src/config/database.js";
import { createFlagsmithRepository } from "../src/repositories/flagsmith.repository.js";
import { createRepositoryRepository } from "../src/repositories/repository.repository.js";
import { createScanRepository } from "../src/repositories/scan.repository.js";
import { createWebhookRepository } from "../src/repositories/webhook.repository.js";
import { createWorkflowRepository } from "../src/repositories/workflow.repository.js";
import { createWebhookService } from "../src/services/webhook.service.js";
import { createWorkflowService } from "../src/services/workflow.service.js";
import type { FlagsmithService } from "../src/services/flagsmith.service.js";
import type { GitHubService } from "../src/services/github.service.js";
import crypto from "node:crypto";

const TEST_DATABASE_URL = (process.env.TEST_DATABASE_URL || "").trim();

async function connectWithColdStartRetry(
  env: NodeJS.ProcessEnv,
  prisma: ReturnType<typeof getPrismaClient>,
  maxAttempts = 3
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await connectDatabase(env, prisma);
      return;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }
  throw lastError;
}

describe(
  "PostgreSQL real restart-persistence integration",
  { skip: TEST_DATABASE_URL ? false : "TEST_DATABASE_URL is not configured" },
  () => {
    it("persists workflows, multiple snapshots, scans, and deduplicated webhooks across DB reconnect", async () => {
      const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: TEST_DATABASE_URL };
      process.env.DATABASE_URL = TEST_DATABASE_URL;
      const prisma = getPrismaClient();
      await connectWithColdStartRetry(env, prisma);

      const createdWorkflowIds: string[] = [];
      let createdScanId: string | null = null;
      const testDeliveryId = `pg-test-delivery-${Date.now()}`;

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

        const repoRepository = createRepositoryRepository(prisma);
        const service1 = createWorkflowService({
          flagsmithService: mockFlagsmith,
          githubService: mockGitHub,
          workflowRepository: createWorkflowRepository(prisma),
          repositoryRepo: repoRepository,
          flagsmithRepository: createFlagsmithRepository(prisma),
        });

        const snap1 = await service1.startWorkflowSnapshot({
          environmentId: 99901,
          workflowName: "pg-restart-verification-1",
        });
        createdWorkflowIds.push(snap1.workflowId);

        const snap2 = await service1.startWorkflowSnapshot({
          environmentId: 99901,
          workflowName: "pg-restart-verification-2",
        });
        createdWorkflowIds.push(snap2.workflowId);

        // Persist a scan + result
        const persistedRepo = await repoRepository.findByFullName("test-owner/flowpin-pg-test");
        assert.ok(persistedRepo);
        const scanRepo = createScanRepository(prisma);
        const pendingScan = await scanRepo.createScan({
          repositoryId: persistedRepo.id,
          branch: "main",
          commitSha: "pg-test-commit-sha",
        });
        createdScanId = pendingScan.id;
        await scanRepo.completeScan({
          scanId: pendingScan.id,
          filesScanned: 2,
          filesSkipped: 0,
          truncated: false,
          results: [
            {
              featureFlagId: null,
              flagName: "pg_test_flag",
              filePath: "src/demo.ts",
              lineNumber: 3,
              pattern: "hasFeature",
              snippet: "hasFeature('pg_test_flag')",
              matched: false,
            },
          ],
          dependencies: [],
        });

        // Persist a webhook delivery and verify duplicate rejection
        const webhookService = createWebhookService({
          webhookRepository: createWebhookRepository(prisma),
          repositoryRepo: repoRepository,
          getSecret: () => "pg-webhook-secret",
        });
        const hookBody = { zen: "pg-test" };
        const rawBody = Buffer.from(JSON.stringify(hookBody), "utf8");
        const sig = `sha256=${crypto
          .createHmac("sha256", "pg-webhook-secret")
          .update(rawBody)
          .digest("hex")}`;

        const hook1 = await webhookService.processGitHubWebhook({
          deliveryId: testDeliveryId,
          event: "ping",
          signatureHeader: sig,
          rawBody,
          payload: hookBody,
        });
        assert.equal(hook1.duplicate, false);

        const hookDup = await webhookService.processGitHubWebhook({
          deliveryId: testDeliveryId,
          event: "ping",
          signatureHeader: sig,
          rawBody,
          payload: hookBody,
        });
        assert.equal(hookDup.duplicate, true);

        // Simulate full backend restart
        await disconnectDatabase(prisma);
        await connectDatabase(env, prisma);

        const service2 = createWorkflowService({
          flagsmithService: mockFlagsmith,
          githubService: mockGitHub,
          workflowRepository: createWorkflowRepository(prisma),
          repositoryRepo: createRepositoryRepository(prisma),
          flagsmithRepository: createFlagsmithRepository(prisma),
        });

        const reloaded1 = await service2.getWorkflowSnapshot(snap1.id);
        const reloaded2 = await service2.getWorkflowSnapshot(snap2.id);
        assert.equal(reloaded1.commitSha, "pg-test-commit-sha");
        assert.equal(reloaded2.workflowName, "pg-restart-verification-2");

        const failed = await service2.updateWorkflowSnapshotStatus(snap1.id, "FAILED");
        assert.equal(failed.status, "FAILED");
        const completed = await service2.completeWorkflowSnapshot(snap2.id);
        assert.equal(completed.status, "COMPLETED");
        assert.ok(completed.completedAt);

        const persistedScan = await createScanRepository(prisma).findScanById(createdScanId);
        assert.ok(persistedScan);
        assert.equal(persistedScan.results.length, 1);

        // Verify failed scan persistence and pagination
        const failedScanRecord = await scanRepo.createScan({
          repositoryId: persistedRepo.id,
          branch: "main",
          commitSha: "pg-failed-sha",
        });
        await scanRepo.failScan(failedScanRecord.id, "Simulated GitHub fetch failure");
        const reloadedFailed = await scanRepo.findScanById(failedScanRecord.id);
        assert.equal(reloadedFailed?.status, "FAILED");
        assert.equal(reloadedFailed?.errorMessage, "Simulated GitHub fetch failure");

        const pagedScans = await scanRepo.findAllScans("test-owner/flowpin-pg-test", {
          limit: 1,
          offset: 0,
        });
        assert.equal(pagedScans.length, 1);

        const emptyFilterScans = await scanRepo.findAllScans("non-existent/repo");
        assert.equal(emptyFilterScans.length, 0);

        await prisma.scan.deleteMany({ where: { id: failedScanRecord.id } });
      } finally {
        if (createdScanId) {
          await prisma.scan.deleteMany({ where: { id: createdScanId } });
        }
        if (createdWorkflowIds.length > 0) {
          await prisma.workflow.deleteMany({ where: { id: { in: createdWorkflowIds } } });
        }
        await prisma.webhookDelivery.deleteMany({ where: { deliveryId: testDeliveryId } });
        await prisma.repository.deleteMany({
          where: { fullName: "test-owner/flowpin-pg-test" },
        });
        await disconnectDatabase(prisma);
      }
    });

    it("preserves distinct flag configurations across concurrent workflow snapshots", async () => {
      const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: TEST_DATABASE_URL };
      process.env.DATABASE_URL = TEST_DATABASE_URL;
      const prisma = getPrismaClient();
      await connectWithColdStartRetry(env, prisma);

      const createdWorkflowIds: string[] = [];
      try {
        let currentEnabled = true;
        const dynamicFlagsmith = {
          async getFeatures() {
            return [
              {
                id: 888001,
                name: "concurrent_flag",
                description: null,
                type: "STANDARD",
                defaultEnabled: false,
                initialValue: null,
                createdDate: null,
                project: 888,
                isArchived: false,
                tags: [],
              },
            ];
          },
          async getEnvironmentFeatureStates() {
            const val = currentEnabled;
            currentEnabled = false;
            return [
              {
                id: 888002,
                feature: 888001,
                environment: 88801,
                enabled: val,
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
              id: 888999,
              name: "flowpin-concurrent-test",
              fullName: "test-owner/flowpin-concurrent-test",
              owner: "test-owner",
              private: false,
              defaultBranch: "main",
              branch: "main",
              htmlUrl: "https://github.com/test-owner/flowpin-concurrent-test",
              latestCommitSha: "concurrent-sha",
              latestCommitMessage: "test",
              latestCommitDate: new Date().toISOString(),
            };
          },
        } as unknown as GitHubService;

        const svc = createWorkflowService({
          flagsmithService: dynamicFlagsmith,
          githubService: mockGitHub,
          workflowRepository: createWorkflowRepository(prisma),
          repositoryRepo: createRepositoryRepository(prisma),
          flagsmithRepository: createFlagsmithRepository(prisma),
        });

        const [s1, s2] = await Promise.all([
          svc.startWorkflowSnapshot({ environmentId: 88801, workflowName: "concurrent-1" }),
          svc.startWorkflowSnapshot({ environmentId: 88801, workflowName: "concurrent-2" }),
        ]);
        createdWorkflowIds.push(s1.workflowId, s2.workflowId);

        assert.equal(s1.flags.concurrent_flag?.enabled, true);
        assert.equal(s2.flags.concurrent_flag?.enabled, false);
      } finally {
        if (createdWorkflowIds.length > 0) {
          await prisma.workflow.deleteMany({ where: { id: { in: createdWorkflowIds } } });
        }
        await prisma.repository.deleteMany({
          where: { fullName: "test-owner/flowpin-concurrent-test" },
        });
        await disconnectDatabase(prisma);
      }
    });
  }
);
