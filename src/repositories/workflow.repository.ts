import type { Prisma, PrismaClient, Repository, Workflow, WorkflowSnapshot } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import { formatRepositoryRecord } from "./repository.repository.js";
import type {
  PinnedFlagsMap,
  WorkflowDto,
  WorkflowSnapshotDto,
  WorkflowStatusValue,
} from "../types/workflow.js";

export interface CreateWorkflowSnapshotRecordInput {
  userId?: string;
  workflowName: string;
  repositoryId: number;
  environmentId: number | null;
  flagsmithProjectId: number | null;
  flagsmithEnvId: number;
  branch: string;
  commitSha: string;
  flags: PinnedFlagsMap;
}

export interface SnapshotListFilters {
  userId?: string;
  status?: WorkflowStatusValue;
  repositoryFullName?: string;
  branch?: string;
  workflowId?: string;
}

export interface WorkflowRepository {
  createWorkflowAndSnapshot(
    input: CreateWorkflowSnapshotRecordInput
  ): Promise<WorkflowSnapshotDto>;
  findSnapshots(filters?: SnapshotListFilters): Promise<WorkflowSnapshotDto[]>;
  findSnapshotById(snapshotId: string, userId?: string): Promise<WorkflowSnapshotDto | null>;
  updateSnapshotStatus(
    snapshotId: string,
    status: WorkflowStatusValue,
    completedAt: Date | null,
    userId?: string
  ): Promise<WorkflowSnapshotDto | null>;
  findWorkflows(filters?: {
    userId?: string;
    status?: WorkflowStatusValue;
    repositoryFullName?: string;
  }): Promise<WorkflowDto[]>;
}

type SnapshotWithRelations = WorkflowSnapshot & {
  workflow: Workflow;
  repository: Repository;
};

type WorkflowWithRelations = Workflow & {
  repository: Repository;
};

function parsePinnedFlags(raw: Prisma.JsonValue): PinnedFlagsMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const result: PinnedFlagsMap = {};
  for (const [key, val] of Object.entries(raw)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const entry = val as Record<string, unknown>;
      result[key] = {
        featureId: Number(entry.featureId ?? 0),
        type: typeof entry.type === "string" ? entry.type : null,
        enabled: Boolean(entry.enabled),
        value:
          typeof entry.value === "string" ||
          typeof entry.value === "number" ||
          typeof entry.value === "boolean"
            ? entry.value
            : null,
      };
    }
  }
  return result;
}

export function formatSnapshotRecord(record: SnapshotWithRelations): WorkflowSnapshotDto {
  return {
    id: record.id,
    workflowId: record.workflowId,
    workflowName: record.workflow.name,
    status: record.status,
    environmentId: record.flagsmithEnvId,
    branch: record.branch,
    commitSha: record.commitSha,
    repository: formatRepositoryRecord(record.repository),
    flags: parsePinnedFlags(record.flags),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
  };
}

export function formatWorkflowRecord(record: WorkflowWithRelations): WorkflowDto {
  return {
    id: record.id,
    name: record.name,
    status: record.status,
    branch: record.branch,
    flagsmithProjectId: record.flagsmithProjectId,
    flagsmithEnvironmentId: record.flagsmithEnvironmentId,
    repository: formatRepositoryRecord(record.repository),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
  };
}

export function createWorkflowRepository(
  prisma: PrismaClient = getPrismaClient()
): WorkflowRepository {
  return {
    async createWorkflowAndSnapshot(input) {
      const existingActive = await prisma.workflowSnapshot.findFirst({
        where: {
          userId: input.userId ?? null,
          repositoryId: input.repositoryId,
          commitSha: input.commitSha,
          flagsmithEnvId: input.flagsmithEnvId,
          status: "ACTIVE",
          workflow: { name: input.workflowName },
        },
        include: {
          workflow: true,
          repository: true,
        },
        orderBy: { createdAt: "desc" },
      });

      if (existingActive) {
        return formatSnapshotRecord(existingActive);
      }

      const created = await prisma.workflow.create({
        data: {
          ...(input.userId ? { userId: input.userId } : {}),
          name: input.workflowName,
          status: "ACTIVE",
          branch: input.branch,
          repositoryId: input.repositoryId,
          flagsmithProjectId: input.flagsmithProjectId,
          flagsmithEnvironmentId: input.flagsmithEnvId,
          snapshots: {
            create: {
              ...(input.userId ? { userId: input.userId } : {}),
              repositoryId: input.repositoryId,
              environmentId: input.environmentId,
              flagsmithEnvId: input.flagsmithEnvId,
              branch: input.branch,
              commitSha: input.commitSha,
              status: "ACTIVE",
              flags: input.flags as unknown as Prisma.InputJsonValue,
            },
          },
        },
        include: {
          repository: true,
          snapshots: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              workflow: true,
              repository: true,
            },
          },
        },
      });

      const snapshot = created.snapshots[0];
      if (!snapshot) {
        throw new Error("Failed to create workflow snapshot");
      }
      return formatSnapshotRecord(snapshot);
    },

    async findSnapshots(filters = {}) {
      const where: Prisma.WorkflowSnapshotWhereInput = {};
      if (filters.userId) {
        where.userId = filters.userId;
      }
      if (filters.status) {
        where.status = filters.status;
      }
      if (filters.branch) {
        where.branch = filters.branch;
      }
      if (filters.workflowId) {
        where.workflowId = filters.workflowId;
      }
      if (filters.repositoryFullName) {
        where.repository = { fullName: filters.repositoryFullName };
      }

      const records = await prisma.workflowSnapshot.findMany({
        where,
        include: {
          workflow: true,
          repository: true,
        },
        orderBy: { createdAt: "desc" },
      });

      return records.map(formatSnapshotRecord);
    },

    async findSnapshotById(snapshotId, userId) {
      const record = await prisma.workflowSnapshot.findFirst({
        where: {
          id: snapshotId,
          ...(userId ? { userId } : {}),
        },
        include: {
          workflow: true,
          repository: true,
        },
      });
      return record ? formatSnapshotRecord(record) : null;
    },

    async updateSnapshotStatus(snapshotId, status, completedAt, userId) {
      const existing = await prisma.workflowSnapshot.findFirst({
        where: {
          id: snapshotId,
          ...(userId ? { userId } : {}),
        },
        select: { id: true, workflowId: true },
      });
      if (!existing) {
        return null;
      }

      await prisma.$transaction([
        prisma.workflow.update({
          where: { id: existing.workflowId },
          data: { status, completedAt },
        }),
        prisma.workflowSnapshot.update({
          where: { id: snapshotId },
          data: { status, completedAt },
        }),
      ]);

      const updated = await prisma.workflowSnapshot.findUniqueOrThrow({
        where: { id: snapshotId },
        include: {
          workflow: true,
          repository: true,
        },
      });

      return formatSnapshotRecord(updated);
    },

    async findWorkflows(filters = {}) {
      const where: Prisma.WorkflowWhereInput = {};
      if (filters.userId) {
        where.userId = filters.userId;
      }
      if (filters.status) {
        where.status = filters.status;
      }
      if (filters.repositoryFullName) {
        where.repository = { fullName: filters.repositoryFullName };
      }

      const records = await prisma.workflow.findMany({
        where,
        include: { repository: true },
        orderBy: { createdAt: "desc" },
      });

      return records.map(formatWorkflowRecord);
    },
  };
}
