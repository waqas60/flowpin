import type {
  DependencyEdge,
  Prisma,
  PrismaClient,
  Repository,
  Scan,
  ScanResult,
} from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import type { ScanDetailDto, ScanSummaryDto } from "../types/scan.js";

export interface CreateScanInput {
  repositoryId: number;
  branch: string;
  commitSha: string;
}

export interface SaveScanOutcomeInput {
  scanId: string;
  filesScanned: number;
  filesSkipped: number;
  truncated: boolean;
  results: Array<{
    featureFlagId: number | null;
    flagName: string;
    filePath: string;
    lineNumber: number;
    pattern: string;
    snippet: string;
    matched: boolean;
  }>;
  dependencies: Array<{
    sourceFile: string;
    targetFile: string;
    importType: string;
  }>;
}

export interface ScanRepository {
  createScan(input: CreateScanInput): Promise<Scan>;
  completeScan(input: SaveScanOutcomeInput): Promise<ScanDetailDto>;
  failScan(scanId: string, errorMessage: string): Promise<void>;
  findByRepoAndCommit(repositoryId: number, commitSha: string): Promise<Scan | null>;
  findAllScans(
    repositoryFullName?: string,
    pagination?: { limit?: number; offset?: number }
  ): Promise<ScanSummaryDto[]>;
  findScanById(scanId: string): Promise<ScanDetailDto | null>;
}

type ScanWithCounts = Scan & {
  repository: Repository;
  results: Array<{ matched: boolean }>;
};

type ScanWithDetails = Scan & {
  repository: Repository;
  results: ScanResult[];
  dependencies: DependencyEdge[];
};

function formatScanSummary(record: ScanWithCounts): ScanSummaryDto {
  const totalReferences = record.results.length;
  const matchedReferences = record.results.filter((r) => r.matched).length;

  return {
    id: record.id,
    repositoryFullName: record.repository.fullName,
    branch: record.branch,
    commitSha: record.commitSha,
    status: record.status,
    filesScanned: record.filesScanned,
    filesSkipped: record.filesSkipped,
    truncated: record.truncated,
    errorMessage: record.errorMessage,
    totalReferences,
    matchedReferences,
    unmatchedReferences: totalReferences - matchedReferences,
    createdAt: record.createdAt.toISOString(),
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
  };
}

function formatScanDetail(record: ScanWithDetails): ScanDetailDto {
  const summary = formatScanSummary(record);
  return {
    ...summary,
    results: record.results.map((r) => ({
      id: r.id,
      flagName: r.flagName,
      filePath: r.filePath,
      lineNumber: r.lineNumber,
      pattern: r.pattern,
      snippet: r.snippet,
      matched: r.matched,
      featureFlagId: r.featureFlagId,
    })),
    dependencies: record.dependencies.map((d) => ({
      sourceFile: d.sourceFile,
      targetFile: d.targetFile,
      importType: d.importType,
    })),
  };
}

export function createScanRepository(
  prisma: PrismaClient = getPrismaClient()
): ScanRepository {
  return {
    async createScan(input) {
      return prisma.scan.create({
        data: {
          repositoryId: input.repositoryId,
          branch: input.branch,
          commitSha: input.commitSha,
          status: "PENDING",
        },
      });
    },

    async completeScan(input) {
      const ops: Prisma.PrismaPromise<unknown>[] = [];

      if (input.results.length > 0) {
        ops.push(
          prisma.scanResult.createMany({
            data: input.results.map((r) => ({
              scanId: input.scanId,
              featureFlagId: r.featureFlagId,
              flagName: r.flagName,
              filePath: r.filePath,
              lineNumber: r.lineNumber,
              pattern: r.pattern,
              snippet: r.snippet,
              matched: r.matched,
            })),
          })
        );
      }

      if (input.dependencies.length > 0) {
        ops.push(
          prisma.dependencyEdge.createMany({
            data: input.dependencies.map((d) => ({
              scanId: input.scanId,
              sourceFile: d.sourceFile,
              targetFile: d.targetFile,
              importType: d.importType,
            })),
          })
        );
      }

      ops.push(
        prisma.scan.update({
          where: { id: input.scanId },
          data: {
            status: "COMPLETED",
            filesScanned: input.filesScanned,
            filesSkipped: input.filesSkipped,
            truncated: input.truncated,
            completedAt: new Date(),
          },
        })
      );

      await prisma.$transaction(ops);

      const updated = await prisma.scan.findUniqueOrThrow({
        where: { id: input.scanId },
        include: {
          repository: true,
          results: { orderBy: [{ filePath: "asc" }, { lineNumber: "asc" }] },
          dependencies: { orderBy: [{ sourceFile: "asc" }, { targetFile: "asc" }] },
        },
      });

      return formatScanDetail(updated);
    },

    async failScan(scanId, errorMessage) {
      await prisma.scan.update({
        where: { id: scanId },
        data: {
          status: "FAILED",
          errorMessage,
          completedAt: new Date(),
        },
      });
    },

    async findByRepoAndCommit(repositoryId, commitSha) {
      return prisma.scan.findFirst({
        where: { repositoryId, commitSha },
      });
    },

    async findAllScans(repositoryFullName, pagination = {}) {
      const take = Math.min(Math.max(pagination.limit ?? 50, 1), 100);
      const skip = Math.max(pagination.offset ?? 0, 0);

      const records = await prisma.scan.findMany({
        where: repositoryFullName
          ? { repository: { fullName: repositoryFullName } }
          : undefined,
        include: {
          repository: true,
          results: { select: { matched: true } },
        },
        orderBy: { createdAt: "desc" },
        take,
        skip,
      });

      return records.map(formatScanSummary);
    },

    async findScanById(scanId) {
      const record = await prisma.scan.findUnique({
        where: { id: scanId },
        include: {
          repository: true,
          results: { orderBy: [{ filePath: "asc" }, { lineNumber: "asc" }] },
          dependencies: { orderBy: [{ sourceFile: "asc" }, { targetFile: "asc" }] },
        },
      });
      return record ? formatScanDetail(record) : null;
    },
  };
}
