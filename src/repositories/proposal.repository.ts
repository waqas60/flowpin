import type { FlagCleanupProposal, Prisma, PrismaClient, Repository } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import type {
  FlagCleanupProposalDto,
  ProposalEditDto,
  ProposalStatusValue,
  ProposalTestResultsDto,
} from "../types/proposal.js";

export interface CreateProposalRecordInput {
  userId: string;
  repositoryId: number;
  scanId: string;
  flagName: string;
  branchBase: string;
  baseCommitSha: string;
  status: ProposalStatusValue;
  confidence: string;
  summary: string;
  riskNotes: string[];
  edits: ProposalEditDto[];
  diff: string;
  testResults: ProposalTestResultsDto | null;
  error?: string | null;
}

export interface UpdateProposalRecordInput {
  status?: ProposalStatusValue;
  confidence?: string;
  summary?: string;
  riskNotes?: string[];
  edits?: ProposalEditDto[];
  diff?: string;
  testResults?: ProposalTestResultsDto | null;
  approvedByUserId?: string | null;
  approvedAt?: Date | null;
  prUrl?: string | null;
  prNumber?: number | null;
  error?: string | null;
  scanId?: string;
  branchBase?: string;
  baseCommitSha?: string;
}

export interface ProposalRepository {
  createOrReturnExisting(
    input: CreateProposalRecordInput
  ): Promise<{ proposal: FlagCleanupProposalDto; created: boolean }>;
  findById(id: string, userId: string): Promise<FlagCleanupProposalDto | null>;
  findAllByUser(
    userId: string,
    filters?: { scanId?: string; flagName?: string }
  ): Promise<FlagCleanupProposalDto[]>;
  updateProposal(
    id: string,
    userId: string,
    data: UpdateProposalRecordInput
  ): Promise<FlagCleanupProposalDto | null>;
}

type ProposalWithRepo = FlagCleanupProposal & { repository: Repository };

function formatProposal(record: ProposalWithRepo): FlagCleanupProposalDto {
  return {
    id: record.id,
    userId: record.userId,
    repositoryId: record.repositoryId,
    repositoryFullName: record.repository.fullName,
    scanId: record.scanId,
    flagName: record.flagName,
    branchBase: record.branchBase,
    baseCommitSha: record.baseCommitSha,
    status: record.status as ProposalStatusValue,
    confidence: record.confidence,
    summary: record.summary,
    riskNotes: Array.isArray(record.riskNotes)
      ? (record.riskNotes as unknown as string[])
      : [],
    edits: Array.isArray(record.edits)
      ? (record.edits as unknown as ProposalEditDto[])
      : [],
    diff: record.diff,
    testResults:
      record.testResults && typeof record.testResults === "object"
        ? (record.testResults as unknown as ProposalTestResultsDto)
        : null,
    approvedByUserId: record.approvedByUserId,
    approvedAt: record.approvedAt ? record.approvedAt.toISOString() : null,
    prUrl: record.prUrl,
    prNumber: record.prNumber,
    error: record.error,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createProposalRepository(
  prisma: PrismaClient = getPrismaClient()
): ProposalRepository {
  return {
    async createOrReturnExisting(input) {
      const existing = await prisma.flagCleanupProposal.findUnique({
        where: {
          userId_repositoryId_flagName_baseCommitSha: {
            userId: input.userId,
            repositoryId: input.repositoryId,
            flagName: input.flagName,
            baseCommitSha: input.baseCommitSha,
          },
        },
        include: { repository: true },
      });

      if (existing) {
        return { proposal: formatProposal(existing), created: false };
      }

      const created = await prisma.flagCleanupProposal.create({
        data: {
          userId: input.userId,
          repositoryId: input.repositoryId,
          scanId: input.scanId,
          flagName: input.flagName,
          branchBase: input.branchBase,
          baseCommitSha: input.baseCommitSha,
          status: input.status,
          confidence: input.confidence,
          summary: input.summary,
          riskNotes: input.riskNotes as unknown as Prisma.InputJsonValue,
          edits: input.edits as unknown as Prisma.InputJsonValue,
          diff: input.diff,
          testResults: input.testResults
            ? (input.testResults as unknown as Prisma.InputJsonValue)
            : undefined,
          error: input.error ?? null,
        },
        include: { repository: true },
      });

      return { proposal: formatProposal(created), created: true };
    },

    async findById(id, userId) {
      const record = await prisma.flagCleanupProposal.findFirst({
        where: { id, userId },
        include: { repository: true },
      });
      return record ? formatProposal(record) : null;
    },

    async findAllByUser(userId, filters = {}) {
      const where: Prisma.FlagCleanupProposalWhereInput = { userId };
      if (filters.scanId) where.scanId = filters.scanId;
      if (filters.flagName) where.flagName = filters.flagName;

      const records = await prisma.flagCleanupProposal.findMany({
        where,
        include: { repository: true },
        orderBy: { createdAt: "desc" },
      });
      return records.map(formatProposal);
    },

    async updateProposal(id, userId, data) {
      const existing = await prisma.flagCleanupProposal.findFirst({
        where: { id, userId },
        select: { id: true },
      });
      if (!existing) {
        return null;
      }

      const updated = await prisma.flagCleanupProposal.update({
        where: { id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.confidence !== undefined ? { confidence: data.confidence } : {}),
          ...(data.summary !== undefined ? { summary: data.summary } : {}),
          ...(data.riskNotes !== undefined
            ? { riskNotes: data.riskNotes as unknown as Prisma.InputJsonValue }
            : {}),
          ...(data.edits !== undefined
            ? { edits: data.edits as unknown as Prisma.InputJsonValue }
            : {}),
          ...(data.diff !== undefined ? { diff: data.diff } : {}),
          ...(data.testResults !== undefined
            ? {
                testResults: data.testResults
                  ? (data.testResults as unknown as Prisma.InputJsonValue)
                  : undefined,
              }
            : {}),
          ...(data.approvedByUserId !== undefined
            ? { approvedByUserId: data.approvedByUserId }
            : {}),
          ...(data.approvedAt !== undefined ? { approvedAt: data.approvedAt } : {}),
          ...(data.prUrl !== undefined ? { prUrl: data.prUrl } : {}),
          ...(data.prNumber !== undefined ? { prNumber: data.prNumber } : {}),
          ...(data.error !== undefined ? { error: data.error } : {}),
        },
        include: { repository: true },
      });

      return formatProposal(updated);
    },
  };
}
