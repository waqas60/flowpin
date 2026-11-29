import type {
  DependencyEdge,
  Prisma,
  PrismaClient,
  Repository,
  Scan,
  ScanResult,
} from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import type {
  DynamicFlagWarning,
  FlagsmithScanStatus,
  ScanDetailDto,
  ScanSummaryDto,
  SkippedBreakdown,
  StaleFlagCandidate,
  UnusedFlagCandidate,
} from "../types/scan.js";

export interface CreateScanInput {
  userId?: string;
  repositoryId: number;
  branch: string;
  commitSha: string;
  scanPath?: string;
}

export interface SaveScanOutcomeInput {
  scanId: string;
  filesScanned: number;
  filesSkipped: number;
  skippedBreakdown?: SkippedBreakdown;
  flagsmithStatus?: FlagsmithScanStatus;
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
  dynamicWarnings?: DynamicFlagWarning[];
  unusedFlags?: UnusedFlagCandidate[];
  staleCandidates?: StaleFlagCandidate[];
  scanPath?: string;
}

export interface ScanRepository {
  createScan(input: CreateScanInput): Promise<Scan>;
  completeScan(input: SaveScanOutcomeInput): Promise<ScanDetailDto>;
  failScan(scanId: string, errorMessage: string): Promise<void>;
  findByRepoAndCommit(repositoryId: number, commitSha: string): Promise<Scan | null>;
  findAllScans(
    repositoryFullName?: string,
    pagination?: { limit?: number; offset?: number; userId?: string }
  ): Promise<ScanSummaryDto[]>;
  findScanById(scanId: string, userId?: string): Promise<ScanDetailDto | null>;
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

function parseSkippedBreakdown(
  raw: Prisma.JsonValue | null | undefined,
  fallbackTotal: number
): SkippedBreakdown {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    return {
      excluded: Number(rec.excluded ?? 0),
      tooLarge: Number(rec.tooLarge ?? 0),
      overCap: Number(rec.overCap ?? 0),
    };
  }
  return { excluded: fallbackTotal, tooLarge: 0, overCap: 0 };
}

function parseFlagsmithStatus(raw: string | null | undefined): FlagsmithScanStatus {
  if (raw === "connected" || raw === "not_connected" || raw === "unavailable") {
    return raw;
  }
  return "not_connected";
}

function parseJsonArray<T>(raw: Prisma.JsonValue | null | undefined): T[] {
  return Array.isArray(raw) ? (raw as unknown as T[]) : [];
}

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
    skippedBreakdown: parseSkippedBreakdown(record.skippedBreakdown, record.filesSkipped),
    flagsmithStatus: parseFlagsmithStatus(record.flagsmithStatus),
    truncated: record.truncated,
    errorMessage: record.errorMessage,
    totalReferences,
    matchedReferences,
    unmatchedReferences: totalReferences - matchedReferences,
    createdAt: record.createdAt.toISOString(),
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
    scanPath: (record as Scan & { scanPath?: string | null }).scanPath ?? null,
    scopeLimitedNote: (record as Scan & { scanPath?: string | null }).scanPath
      ? `Scanned only ${(record as Scan & { scanPath?: string | null }).scanPath}; flags used elsewhere in the repo are not counted.`
      : null,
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
    dynamicWarnings: parseJsonArray<DynamicFlagWarning>(record.dynamicWarnings),
    unusedFlags: parseJsonArray<UnusedFlagCandidate>(record.unusedFlags),
    staleCandidates: parseJsonArray<StaleFlagCandidate>(record.staleCandidates),
  };
}

export function createScanRepository(
  prisma: PrismaClient = getPrismaClient()
): ScanRepository {
  return {
    async createScan(input) {
      return prisma.scan.create({
        data: {
          ...(input.userId ? { userId: input.userId } : {}),
          repositoryId: input.repositoryId,
          branch: input.branch,
          commitSha: input.commitSha,
          scanPath: input.scanPath ?? null,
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
            skippedBreakdown: (input.skippedBreakdown ?? {
              excluded: input.filesSkipped,
              tooLarge: 0,
              overCap: 0,
            }) as unknown as Prisma.InputJsonValue,
            flagsmithStatus: input.flagsmithStatus ?? "not_connected",
            truncated: input.truncated,
            dynamicWarnings: (input.dynamicWarnings ?? []) as unknown as Prisma.InputJsonValue,
            unusedFlags: (input.unusedFlags ?? []) as unknown as Prisma.InputJsonValue,
            staleCandidates: (input.staleCandidates ?? []) as unknown as Prisma.InputJsonValue,
            scanPath: input.scanPath ?? null,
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

      const where: Prisma.ScanWhereInput = {};
      if (pagination.userId) {
        where.userId = pagination.userId;
      }
      if (repositoryFullName) {
        where.repository = { fullName: repositoryFullName };
      }

      const records = await prisma.scan.findMany({
        where: Object.keys(where).length > 0 ? where : undefined,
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

    async findScanById(scanId, userId) {
      const record = await prisma.scan.findFirst({
        where: {
          id: scanId,
          ...(userId ? { userId } : {}),
        },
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
