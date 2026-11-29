import type { PrismaClient, ScanJob, ScanJobStatus } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";

export interface ScanJobDto {
  id: string;
  userId: string;
  repositoryId: number;
  owner: string;
  repo: string;
  branch: string;
  commitSha: string;
  status: ScanJobStatus;
  attempts: number;
  lastError: string | null;
}

export interface ScanJobRepository {
  createJob(input: {
    userId: string;
    repositoryId: number;
    owner: string;
    repo: string;
    branch: string;
    commitSha: string;
  }): Promise<ScanJobDto>;
  markRunning(id: string): Promise<ScanJobDto>;
  markDone(id: string): Promise<void>;
  markFailed(id: string, error: string, retryable: boolean): Promise<void>;
  findRecoverableJobs(maxAttempts?: number): Promise<ScanJobDto[]>;
}

function toDto(record: ScanJob): ScanJobDto {
  return {
    id: record.id,
    userId: record.userId,
    repositoryId: record.repositoryId,
    owner: record.owner,
    repo: record.repo,
    branch: record.branch,
    commitSha: record.commitSha,
    status: record.status,
    attempts: record.attempts,
    lastError: record.lastError,
  };
}

export function createScanJobRepository(
  prisma: PrismaClient = getPrismaClient()
): ScanJobRepository {
  return {
    async createJob(input) {
      const created = await prisma.scanJob.create({
        data: {
          userId: input.userId,
          repositoryId: input.repositoryId,
          owner: input.owner,
          repo: input.repo,
          branch: input.branch,
          commitSha: input.commitSha,
          status: "PENDING",
          attempts: 0,
        },
      });
      return toDto(created);
    },

    async markRunning(id) {
      const updated = await prisma.scanJob.update({
        where: { id },
        data: {
          status: "RUNNING",
          attempts: { increment: 1 },
        },
      });
      return toDto(updated);
    },

    async markDone(id) {
      await prisma.scanJob.update({
        where: { id },
        data: { status: "DONE", lastError: null },
      });
    },

    async markFailed(id, error, retryable) {
      await prisma.scanJob.update({
        where: { id },
        data: {
          status: retryable ? "PENDING" : "FAILED",
          lastError: error.slice(0, 500),
        },
      });
    },

    async findRecoverableJobs(maxAttempts = 3) {
      const rows = await prisma.scanJob.findMany({
        where: {
          status: { in: ["PENDING", "RUNNING"] },
          attempts: { lt: maxAttempts },
        },
        orderBy: { createdAt: "asc" },
        take: 25,
      });
      return rows.map(toDto);
    },
  };
}
