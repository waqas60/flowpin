import type { ScanJobDto, ScanJobRepository } from "../repositories/scanJob.repository.js";
import { logger } from "../utils/logger.js";
import type { ScannerService } from "./scanner.service.js";

const MAX_SCAN_JOB_ATTEMPTS = 3;

export interface ScanJobService {
  enqueueAndRun(input: {
    userId: string;
    repositoryId: number;
    owner: string;
    repo: string;
    branch: string;
    commitSha: string;
  }): Promise<void>;
  recoverPendingJobs(): Promise<number>;
}

export function createScanJobService({
  scanJobRepository,
  scannerService,
}: {
  scanJobRepository: ScanJobRepository;
  scannerService: ScannerService;
}): ScanJobService {
  async function executeJob(job: ScanJobDto): Promise<void> {
    const running = await scanJobRepository.markRunning(job.id);
    try {
      await scannerService.runScan(
        {
          owner: running.owner,
          repo: running.repo,
          branch: running.branch,
        },
        running.userId
      );
      await scanJobRepository.markDone(running.id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Scan job failed";
      const retryable = running.attempts < MAX_SCAN_JOB_ATTEMPTS;
      await scanJobRepository.markFailed(running.id, msg, retryable);
      logger.error("scan_job.failed", {
        jobId: running.id,
        userId: running.userId,
        attempts: running.attempts,
        retryable,
        error: msg,
      });
    }
  }

  return {
    async enqueueAndRun(input) {
      const job = await scanJobRepository.createJob(input);
      await executeJob(job);
    },

    async recoverPendingJobs() {
      const pending = await scanJobRepository.findRecoverableJobs(MAX_SCAN_JOB_ATTEMPTS);
      for (const job of pending) {
        await executeJob(job);
      }
      return pending.length;
    },
  };
}
