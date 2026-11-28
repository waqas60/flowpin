import { getPrismaClient } from "../config/database.js";
import type { PrismaClient, Repository } from "@prisma/client";
import type { WorkflowRepositoryDto } from "../types/workflow.js";

export interface UpsertRepositoryInput {
  githubRepoId?: number | null;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl?: string | null;
  lastCommitSha?: string | null;
}

export interface RepositoryRepository {
  upsert(data: UpsertRepositoryInput): Promise<Repository>;
  findByFullName(fullName: string): Promise<Repository | null>;
  findAll(): Promise<Repository[]>;
}

export function formatRepositoryRecord(record: Repository): WorkflowRepositoryDto {
  return {
    id: record.id,
    githubRepoId: record.githubRepoId,
    owner: record.owner,
    name: record.name,
    fullName: record.fullName,
    defaultBranch: record.defaultBranch,
    htmlUrl: record.htmlUrl,
  };
}

export function createRepositoryRepository(
  prisma: PrismaClient = getPrismaClient()
): RepositoryRepository {
  return {
    async upsert(data) {
      return prisma.repository.upsert({
        where: { fullName: data.fullName },
        update: {
          githubRepoId: data.githubRepoId ?? undefined,
          owner: data.owner,
          name: data.name,
          defaultBranch: data.defaultBranch,
          isPrivate: data.isPrivate,
          htmlUrl: data.htmlUrl ?? undefined,
          lastCommitSha: data.lastCommitSha ?? undefined,
        },
        create: {
          githubRepoId: data.githubRepoId ?? null,
          owner: data.owner,
          name: data.name,
          fullName: data.fullName,
          defaultBranch: data.defaultBranch,
          isPrivate: data.isPrivate,
          htmlUrl: data.htmlUrl ?? null,
          lastCommitSha: data.lastCommitSha ?? null,
        },
      });
    },

    async findByFullName(fullName) {
      return prisma.repository.findUnique({ where: { fullName } });
    },

    async findAll() {
      return prisma.repository.findMany({ orderBy: { updatedAt: "desc" } });
    },
  };
}
