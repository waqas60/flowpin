import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Repository, WebhookDelivery } from "@prisma/client";
import { createApp } from "../src/app.js";
import type { RepositoryRepository } from "../src/repositories/repository.repository.js";
import type {
  CreateWebhookDeliveryInput,
  WebhookRepository,
} from "../src/repositories/webhook.repository.js";
import { createWebhookService } from "../src/services/webhook.service.js";
import {
  createTestAuthService,
  dispatchRequest,
  TEST_AUTH_HEADERS,
} from "./helpers/dispatch.js";

const WEBHOOK_SECRET = "test-github-webhook-secret";

function signPayload(payload: unknown, secret = WEBHOOK_SECRET): string {
  const raw = JSON.stringify(payload);
  const digest = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return `sha256=${digest}`;
}

function createFakeWebhookDeps() {
  const deliveries = new Map<string, WebhookDelivery>();
  const repos = new Map<string, Repository>();
  let nextId = 1;

  const repositoryRepo: RepositoryRepository = {
    async upsert(data) {
      const existing = repos.get(data.fullName);
      const now = new Date();
      const record: Repository = {
        id: existing?.id ?? nextId++,
        githubRepoId: data.githubRepoId ?? null,
        owner: data.owner,
        name: data.name,
        fullName: data.fullName,
        defaultBranch: data.defaultBranch,
        isPrivate: data.isPrivate,
        htmlUrl: data.htmlUrl ?? null,
        lastCommitSha: data.lastCommitSha ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      repos.set(data.fullName, record);
      return record;
    },
    async findByFullName(fullName) {
      return repos.get(fullName) ?? null;
    },
    async findAll() {
      return Array.from(repos.values());
    },
  };

  const webhookRepository: WebhookRepository = {
    async findByDeliveryId(deliveryId) {
      return deliveries.get(deliveryId) ?? null;
    },
    async createDelivery(data: CreateWebhookDeliveryInput) {
      const record: WebhookDelivery = {
        id: deliveries.size + 1,
        deliveryId: data.deliveryId,
        event: data.event,
        action: data.action ?? null,
        repositoryId: data.repositoryId ?? null,
        repositoryFullName: data.repositoryFullName ?? null,
        status: data.status,
        summary: data.summary,
        payload: data.payload as WebhookDelivery["payload"],
        receivedAt: new Date(),
      };
      deliveries.set(data.deliveryId, record);
      return record;
    },
    async listRecentDeliveries() {
      return Array.from(deliveries.values()).map((d) => ({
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

  return { repositoryRepo, webhookRepository, repos };
}

describe("GitHub Webhooks", () => {
  it("verifies HMAC-SHA256 signatures, processes push events, and deduplicates deliveries", async () => {
    const { repositoryRepo, webhookRepository, repos } = createFakeWebhookDeps();
    const triggered: Array<{ branch: string; commitSha: string }> = [];
    const webhookService = createWebhookService({
      webhookRepository,
      repositoryRepo,
      getSecret: () => WEBHOOK_SECRET,
      onPushScan: async ({ branch, commitSha }) => {
        triggered.push({ branch, commitSha });
      },
    });

    const app = createApp({
      authService: createTestAuthService(),
      webhookService,
      checkDbHealth: async () => ({
        connected: true,
        provider: "postgresql",
        state: "connected",
      }),
    });

    const pushPayload = {
      ref: "refs/heads/main",
      after: "deadbeef1234567",
      repository: {
        id: 10,
        name: "flowpin",
        full_name: "waqas60/flowpin",
        private: false,
        default_branch: "main",
        html_url: "https://github.com/waqas60/flowpin",
        owner: { login: "waqas60" },
      },
    };

    const res1 = await dispatchRequest<{
      success: boolean;
      data: { duplicate: boolean; status: string };
    }>(app, {
      method: "POST",
      url: "/api/webhooks/github",
      body: pushPayload,
      headers: {
        "x-github-delivery": "delivery-uuid-1",
        "x-github-event": "push",
        "x-hub-signature-256": signPayload(pushPayload),
      },
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.body.data.duplicate, false);
    assert.equal(res1.body.data.status, "processed");
    assert.equal(repos.get("waqas60/flowpin")?.lastCommitSha, "deadbeef1234567");
    assert.deepEqual(triggered, [{ branch: "main", commitSha: "deadbeef1234567" }]);

    // Duplicate delivery ID must be ignored safely
    const resDup = await dispatchRequest<{
      data: { duplicate: boolean; status: string };
    }>(app, {
      method: "POST",
      url: "/api/webhooks/github",
      body: pushPayload,
      headers: {
        "x-github-delivery": "delivery-uuid-1",
        "x-github-event": "push",
        "x-hub-signature-256": signPayload(pushPayload),
      },
    });
    assert.equal(resDup.status, 200);
    assert.equal(resDup.body.data.duplicate, true);
    assert.equal(resDup.body.data.status, "duplicate_ignored");

    const listRes = await dispatchRequest<{ data: unknown[] }>(app, {
      method: "GET",
      url: "/api/webhooks/github/deliveries",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);
  });

  it("rejects invalid webhook signatures and missing headers", async () => {
    const { repositoryRepo, webhookRepository } = createFakeWebhookDeps();
    const app = createApp({
      webhookService: createWebhookService({
        webhookRepository,
        repositoryRepo,
        getSecret: () => WEBHOOK_SECRET,
      }),
    });

    const badSig = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "POST",
      url: "/api/webhooks/github",
      body: { zen: "keep it logically awesome" },
      headers: {
        "x-github-delivery": "delivery-uuid-2",
        "x-github-event": "ping",
        "x-hub-signature-256": "sha256=0000000000000000000000000000000000000000000000000000000000000000",
      },
    });
    assert.equal(badSig.status, 401);
    assert.equal(badSig.body.error.code, "INVALID_WEBHOOK_SIGNATURE");

    const missingHeaders = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "POST",
      url: "/api/webhooks/github",
      body: { zen: "test" },
    });
    assert.equal(missingHeaders.status, 400);
    assert.equal(missingHeaders.body.error.code, "MISSING_WEBHOOK_HEADERS");
  });

  it("queues supported pull request actions with base and head commit metadata", async () => {
    const { repositoryRepo, webhookRepository } = createFakeWebhookDeps();
    const queued: Array<{
      repositoryId: number;
      installationId: number | null;
      owner: string;
      repo: string;
      pullNumber: number;
      action: string;
      baseSha: string;
      headSha: string;
    }> = [];
    const webhookService = createWebhookService({
      webhookRepository,
      repositoryRepo,
      getSecret: () => WEBHOOK_SECRET,
      onPullRequestAnalysis: async (params) => {
        queued.push(params);
      },
    });
    const payload = {
      action: "synchronize",
      installation: { id: 77 },
      repository: {
        id: 10,
        name: "flowpin",
        full_name: "waqas60/flowpin",
        private: false,
        default_branch: "main",
        html_url: "https://github.com/waqas60/flowpin",
        owner: { login: "waqas60" },
      },
      pull_request: {
        number: 12,
        base: { sha: "base-sha" },
        head: { sha: "head-sha" },
      },
    };

    const response = await dispatchRequest<{
      data: { status: string; summary: string };
    }>(createApp({ webhookService }), {
      method: "POST",
      url: "/api/webhooks/github",
      body: payload,
      headers: {
        "x-github-delivery": "delivery-pr-1",
        "x-github-event": "pull_request",
        "x-hub-signature-256": signPayload(payload),
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.status, "processed");
    assert.match(response.body.data.summary, /#12/);
    assert.deepEqual(queued, [{
      repositoryId: 1,
      installationId: 77,
      owner: "waqas60",
      repo: "flowpin",
      pullNumber: 12,
      action: "synchronize",
      baseSha: "base-sha",
      headSha: "head-sha",
    }]);
  });
});
