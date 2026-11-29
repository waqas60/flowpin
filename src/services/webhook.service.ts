import crypto from "node:crypto";
import { getGitHubWebhookSecret } from "../config/env.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type {
  WebhookDeliveryDto,
  WebhookRepository,
} from "../repositories/webhook.repository.js";
import type { WebhookProcessResultDto } from "../types/github.js";
import { UnauthorizedError, ValidationError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export interface ProcessWebhookInput {
  deliveryId?: string;
  event?: string;
  signatureHeader?: string;
  rawBody?: Buffer;
  payload: Record<string, unknown>;
}

export interface WebhookService {
  processGitHubWebhook(input: ProcessWebhookInput): Promise<WebhookProcessResultDto>;
  listRecentDeliveries(limit?: number): Promise<WebhookDeliveryDto[]>;
}

export function verifyGitHubSignature({
  rawBody,
  signatureHeader,
  secret,
}: {
  rawBody: Buffer;
  signatureHeader: string | undefined;
  secret: string;
}): void {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    throw new UnauthorizedError(
      "Missing or invalid GitHub webhook signature header",
      "INVALID_WEBHOOK_SIGNATURE"
    );
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const expectedBuf = Buffer.from(`sha256=${expectedHex}`, "utf8");
  const actualBuf = Buffer.from(signatureHeader, "utf8");

  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    throw new UnauthorizedError(
      "GitHub webhook signature verification failed",
      "INVALID_WEBHOOK_SIGNATURE"
    );
  }
}

interface GitHubWebhookRepoPayload {
  id?: number;
  name?: string;
  full_name?: string;
  private?: boolean;
  default_branch?: string;
  html_url?: string;
  owner?: { login?: string };
}

export type OnPushScanHandler = (params: {
  repositoryId: number;
  installationId: number | null;
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
}) => Promise<void>;

export type OnPullRequestAnalysisHandler = (params: {
  repositoryId: number;
  installationId: number | null;
  owner: string;
  repo: string;
  pullNumber: number;
  action: string;
  baseSha: string;
  headSha: string;
}) => Promise<void>;

export function createWebhookService({
  webhookRepository,
  repositoryRepo,
  getSecret = () => getGitHubWebhookSecret(),
  onPushScan = null,
  onPullRequestAnalysis = null,
}: {
  webhookRepository: WebhookRepository;
  repositoryRepo: RepositoryRepository;
  getSecret?: () => string;
  onPushScan?: OnPushScanHandler | null;
  onPullRequestAnalysis?: OnPullRequestAnalysisHandler | null;
}): WebhookService {
  return {
    async processGitHubWebhook(input) {
      const deliveryId = (input.deliveryId || "").trim();
      const event = (input.event || "").trim();

      if (!deliveryId || !event) {
        throw new ValidationError(
          "Missing required X-GitHub-Delivery or X-GitHub-Event headers",
          "MISSING_WEBHOOK_HEADERS"
        );
      }

      if (!input.rawBody) {
        throw new ValidationError(
          "Missing raw request body for webhook signature verification",
          "INVALID_BODY"
        );
      }

      const secret = getSecret();
      verifyGitHubSignature({
        rawBody: input.rawBody,
        signatureHeader: input.signatureHeader,
        secret,
      });

      const existing = await webhookRepository.findByDeliveryId(deliveryId);
      if (existing) {
        return {
          deliveryId,
          event,
          duplicate: true,
          status: "duplicate_ignored",
          summary: "Duplicate webhook delivery already processed",
        };
      }

      const payload = input.payload;
      const action = typeof payload.action === "string" ? payload.action : null;
      const repoPayload = (payload.repository ?? null) as GitHubWebhookRepoPayload | null;
      let persistedRepoId: number | null = null;
      let repoFullName: string | null = repoPayload?.full_name ?? null;
      let status: "processed" | "ignored" = "ignored";
      let summary = `Event '${event}' acknowledged`;

      if (
        repoPayload?.full_name &&
        repoPayload.name &&
        repoPayload.owner?.login
      ) {
        const pullRequest = payload.pull_request as {
          head?: { sha?: unknown };
        } | undefined;
        const commitSha = typeof payload.after === "string"
          ? payload.after
          : typeof pullRequest?.head?.sha === "string"
            ? pullRequest.head.sha
            : null;
        const persistedRepo = await repositoryRepo.upsert({
          githubRepoId: repoPayload.id ?? null,
          owner: repoPayload.owner.login,
          name: repoPayload.name,
          fullName: repoPayload.full_name,
          defaultBranch: repoPayload.default_branch ?? "main",
          isPrivate: Boolean(repoPayload.private),
          htmlUrl: repoPayload.html_url ?? null,
          lastCommitSha: commitSha,
        });
        persistedRepoId = persistedRepo.id;
        repoFullName = persistedRepo.fullName;
      }

      let pushScanParams: {
        repositoryId: number;
        installationId: number | null;
        owner: string;
        repo: string;
        branch: string;
        commitSha: string;
      } | null = null;
      let pullRequestParams: Parameters<OnPullRequestAnalysisHandler>[0] | null = null;

      if (event === "ping") {
        status = "processed";
        summary = "GitHub webhook ping verified";
      } else if (event === "push") {
        const ref = typeof payload.ref === "string" ? payload.ref : "";
        const branch = ref.replace(/^refs\/heads\//, "") || "unknown";
        const afterSha = typeof payload.after === "string" ? payload.after : "unknown";
        const isBranchDeletion = /^0+$/.test(afterSha);
        const installationObj = payload.installation as { id?: unknown } | undefined;
        const installationId =
          typeof installationObj?.id === "number" && Number.isInteger(installationObj.id)
            ? installationObj.id
            : null;
        status = "processed";
        summary = `Push event synced for ${repoFullName ?? "repository"}@${branch} (${afterSha.slice(0, 7)})`;

        if (
          onPushScan &&
          persistedRepoId !== null &&
          repoPayload?.owner?.login &&
          repoPayload.name &&
          branch !== "unknown" &&
          afterSha !== "unknown" &&
          !isBranchDeletion
        ) {
          pushScanParams = {
            repositoryId: persistedRepoId,
            installationId,
            owner: repoPayload.owner.login,
            repo: repoPayload.name,
            branch,
            commitSha: afterSha,
          };
          summary += "; background scan queued";
        }
      } else if (event === "pull_request") {
        const pullRequest = payload.pull_request as {
          number?: unknown;
          base?: { sha?: unknown };
          head?: { sha?: unknown };
        } | undefined;
        const installationObj = payload.installation as { id?: unknown } | undefined;
        const installationId =
          typeof installationObj?.id === "number" && Number.isInteger(installationObj.id)
            ? installationObj.id
            : null;
        const pullNumber =
          typeof pullRequest?.number === "number" &&
          Number.isInteger(pullRequest.number) &&
          pullRequest.number > 0
            ? pullRequest.number
            : null;
        const baseSha = typeof pullRequest?.base?.sha === "string"
          ? pullRequest.base.sha
          : null;
        const headSha = typeof pullRequest?.head?.sha === "string"
          ? pullRequest.head.sha
          : null;
        const supportedAction = ["opened", "reopened", "synchronize", "ready_for_review"].includes(
          action ?? ""
        );
        if (
          supportedAction &&
          onPullRequestAnalysis &&
          persistedRepoId !== null &&
          repoPayload?.owner?.login &&
          repoPayload.name &&
          pullNumber !== null &&
          baseSha &&
          headSha
        ) {
          pullRequestParams = {
            repositoryId: persistedRepoId,
            installationId,
            owner: repoPayload.owner.login,
            repo: repoPayload.name,
            pullNumber,
            action: action ?? "opened",
            baseSha,
            headSha,
          };
          status = "processed";
          summary = `Pull request #${pullNumber} analysis queued for ${repoFullName}`;
        } else {
          summary = supportedAction
            ? "Pull request event acknowledged; analysis dependencies or metadata are unavailable"
            : `Pull request action '${action ?? "unknown"}' acknowledged without analysis`;
        }
      } else if (event === "installation" || event === "installation_repositories") {
        const addedRepos = Array.isArray(payload.repositories_added)
          ? (payload.repositories_added as GitHubWebhookRepoPayload[])
          : [];
        for (const added of addedRepos) {
          if (added.full_name && added.name) {
            const owner = added.full_name.split("/")[0] ?? "unknown";
            await repositoryRepo.upsert({
              githubRepoId: added.id ?? null,
              owner,
              name: added.name,
              fullName: added.full_name,
              defaultBranch: "main",
              isPrivate: Boolean(added.private),
            });
          }
        }
        status = "processed";
        summary = `Installation event '${action ?? event}' processed`;
      }

      await webhookRepository.createDelivery({
        deliveryId,
        event,
        action,
        repositoryId: persistedRepoId,
        repositoryFullName: repoFullName,
        status,
        summary,
        payload,
      });

      if (pushScanParams && onPushScan) {
        void onPushScan(pushScanParams).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unknown scan error";
          logger.error("webhook.push_scan_failed", {
            deliveryId,
            repositoryId: pushScanParams.repositoryId,
            branch: pushScanParams.branch,
            error: msg,
          });
        });
      }

      if (pullRequestParams && onPullRequestAnalysis) {
        void onPullRequestAnalysis(pullRequestParams).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unknown analysis error";
          logger.error("webhook.pull_request_analysis_failed", {
            deliveryId,
            repositoryId: pullRequestParams.repositoryId,
            pullNumber: pullRequestParams.pullNumber,
            error: msg,
          });
        });
      }

      return {
        deliveryId,
        event,
        duplicate: false,
        status,
        summary,
      };
    },

    async listRecentDeliveries(limit = 25) {
      return webhookRepository.listRecentDeliveries(limit);
    },
  };
}
