import type { FlagsmithRepository } from "../repositories/flagsmith.repository.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type { ScanRepository } from "../repositories/scan.repository.js";
import type { FlagsmithService } from "./flagsmith.service.js";
import type { GitHubService, GitHubTargetInput } from "./github.service.js";
import { computeDependencyImpact } from "./impact.service.js";
import { analyzeStaleAndUnusedFlags } from "./staleFlags.service.js";
import type {
  FlagsmithEnvironmentDto,
  FlagsmithFeatureDto,
  FlagsmithFeatureStateDto,
} from "../types/flagsmith.js";
import type {
  DynamicFlagWarning,
  FlagsmithScanStatus,
  ScanDetailDto,
  ScanImpactDto,
  ScanSummaryDto,
} from "../types/scan.js";
import {
  DEFAULT_SCAN_EXCLUDE_PATHS,
  extractFeatureFlagReferences,
  extractImportEdges,
  extractUnsupportedDynamicCalls,
  isBinaryContent,
  isSupportedSourceFile,
  MAX_FILES_TO_SCAN,
  MAX_FILE_SIZE_BYTES,
} from "../utils/codeAnalyzer.js";
import { AppError, GitHubApiError, NotFoundError, UnauthorizedError } from "../utils/errors.js";

function toSafeScanErrorMessage(error: unknown): string {
  if (error instanceof AppError) {
    return error.message;
  }
  if (error instanceof Error) {
    if (error.name.startsWith("Prisma")) {
      return "Database error while saving scan results";
    }
    const firstLine =
      error.message.split(/\r?\n/).find((l) => l.trim().length > 0) ??
      "Repository scan failed";
    return firstLine.slice(0, 240);
  }
  return "Repository scan failed";
}

const FETCH_BATCH_SIZE = 5;

export interface RunScanTarget extends GitHubTargetInput {
  excludePaths?: string[];
  scanPath?: string;
}

export interface ScannerService {
  runScan(target?: RunScanTarget, userId?: string): Promise<ScanDetailDto>;
  listScans(
    repoFullName?: string,
    pagination?: { limit?: number; offset?: number },
    userId?: string
  ): Promise<ScanSummaryDto[]>;
  getScanById(scanId: string, userId?: string): Promise<ScanDetailDto>;
  getScanImpact(scanId: string, userId?: string): Promise<ScanImpactDto>;
}

interface LoadedFlagsmithSnapshot {
  knownMap: Map<string, number>;
  flagsmithStatus: FlagsmithScanStatus;
  features: FlagsmithFeatureDto[];
  environments: FlagsmithEnvironmentDto[];
  envStates: Map<number, FlagsmithFeatureStateDto[]>;
  failedEnvironments: string[];
}

export function createScannerService({
  githubService,
  flagsmithService = null,
  flagsmithRepository = null,
  repositoryRepo,
  scanRepository,
}: {
  githubService: GitHubService;
  flagsmithService?: FlagsmithService | null;
  flagsmithRepository?: FlagsmithRepository | null;
  repositoryRepo: RepositoryRepository;
  scanRepository: ScanRepository;
}): ScannerService {
  async function loadFlagsmithContext(
    userId: string | undefined
  ): Promise<LoadedFlagsmithSnapshot> {
    const empty: LoadedFlagsmithSnapshot = {
      knownMap: new Map(),
      flagsmithStatus: "not_connected",
      features: [],
      environments: [],
      envStates: new Map(),
      failedEnvironments: [],
    };

    if (!flagsmithService) {
      return empty;
    }

    let activeFlagsmith: FlagsmithService | null = flagsmithService;
    if (userId && flagsmithService.forUser) {
      try {
        activeFlagsmith = await flagsmithService.forUser(userId);
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          return { ...empty, flagsmithStatus: "not_connected" };
        }
        return { ...empty, flagsmithStatus: "unavailable" };
      }
    }

    try {
      const features = await activeFlagsmith.getFeatures();
      const environments = await activeFlagsmith.getEnvironments().catch(() => []);
      const envStates = new Map<number, FlagsmithFeatureStateDto[]>();
      const failedEnvironments: string[] = [];

      for (const env of environments) {
        try {
          const states = await activeFlagsmith.getEnvironmentFeatureStates(env.id);
          envStates.set(env.id, states);
        } catch {
          failedEnvironments.push(env.name);
        }
      }

      const knownMap = new Map<string, number>();
      const resolvedProjectId = features[0]?.project ?? 0;

      if (flagsmithRepository && Number.isInteger(resolvedProjectId) && resolvedProjectId > 0) {
        const dbFlags = await flagsmithRepository.findFeaturesByProject(resolvedProjectId);
        for (const flag of dbFlags) {
          knownMap.set(flag.name, flag.id);
        }
      }

      // Ensure freshly fetched flags are always mapped even when flagsmithRepository is null/unseeded
      for (const feature of features) {
        if (!knownMap.has(feature.name)) {
          knownMap.set(feature.name, feature.id);
        }
      }

      return {
        knownMap,
        flagsmithStatus: "connected",
        features,
        environments,
        envStates,
        failedEnvironments,
      };
    } catch {
      return { ...empty, flagsmithStatus: "unavailable" };
    }
  }

  return {
    async runScan(target = {}, userId) {
      const activeGitHub =
        userId && githubService.forUser
          ? await githubService.forUser(userId)
          : githubService;

      const repoSummary = await activeGitHub.getRepositorySummary(target);
      if (!repoSummary.latestCommitSha) {
        throw new GitHubApiError(
          "Cannot scan repository without a resolved commit SHA",
          502,
          "GITHUB_INCOMPLETE_METADATA"
        );
      }

      const persistedRepo = await repositoryRepo.upsert({
        githubRepoId: repoSummary.id,
        owner: repoSummary.owner,
        name: repoSummary.name,
        fullName: repoSummary.fullName,
        defaultBranch: repoSummary.defaultBranch,
        isPrivate: repoSummary.private,
        htmlUrl: repoSummary.htmlUrl,
        lastCommitSha: repoSummary.latestCommitSha,
      });

      const scan = await scanRepository.createScan({
        ...(userId ? { userId } : {}),
        repositoryId: persistedRepo.id,
        branch: repoSummary.branch,
        commitSha: repoSummary.latestCommitSha,
        scanPath: (target.scanPath ?? "").trim() || undefined,
      });

      try {
        const client = activeGitHub.getClient();
        const treeResult = await client.getRepositoryTree({
          owner: repoSummary.owner,
          repo: repoSummary.name,
          treeSha: repoSummary.latestCommitSha,
        });

        const effectiveExcludes =
          target.excludePaths !== undefined
            ? target.excludePaths
            : DEFAULT_SCAN_EXCLUDE_PATHS;

        const allBlobs = treeResult.entries.filter((entry) => entry.type === "blob");
        let excludedCount = 0;
        let tooLargeCount = 0;
        const skippedPaths: string[] = [];
        const eligibleFiles: typeof allBlobs = [];
        const normalizedScanPath = (target.scanPath ?? "").trim().replace(/^\/+/, "").replace(/\/+$/, "");

        for (const entry of allBlobs) {
          if (normalizedScanPath) {
            const normalizedEntry = entry.path.replace(/\\/g, "/");
            if (normalizedEntry !== normalizedScanPath && !normalizedEntry.startsWith(`${normalizedScanPath}/`)) {
              excludedCount += 1;
              skippedPaths.push(entry.path);
              continue;
            }
          }
          if (!isSupportedSourceFile(entry.path, effectiveExcludes)) {
            excludedCount += 1;
            skippedPaths.push(entry.path);
            continue;
          }
          if (entry.size !== undefined && entry.size > MAX_FILE_SIZE_BYTES) {
            tooLargeCount += 1;
            skippedPaths.push(entry.path);
            continue;
          }
          eligibleFiles.push(entry);
        }

        const truncated =
          treeResult.truncated || eligibleFiles.length > MAX_FILES_TO_SCAN;
        const filesToScan = eligibleFiles.slice(0, MAX_FILES_TO_SCAN);
        const overCapCount = Math.max(0, eligibleFiles.length - filesToScan.length);
        for (const capped of eligibleFiles.slice(MAX_FILES_TO_SCAN)) {
          skippedPaths.push(capped.path);
        }

        let unreadableCount = 0;
        let binaryCount = 0;
        const fileContents = new Map<string, string>();
        for (let i = 0; i < filesToScan.length; i += FETCH_BATCH_SIZE) {
          const batch = filesToScan.slice(i, i + FETCH_BATCH_SIZE);
          const loaded = await Promise.all(
            batch.map(async (entry) => {
              try {
                const content = await client.getFileContent({
                  owner: repoSummary.owner,
                  repo: repoSummary.name,
                  path: entry.path,
                  ref: repoSummary.latestCommitSha as string,
                });
                return { path: entry.path, content };
              } catch {
                return { path: entry.path, content: null };
              }
            })
          );
          for (const item of loaded) {
            if (item.content === null) {
              unreadableCount += 1;
              continue;
            }
            if (isBinaryContent(item.content)) {
              binaryCount += 1;
              continue;
            }
            fileContents.set(item.path, item.content);
          }
        }

        if (filesToScan.length > 0 && unreadableCount === filesToScan.length) {
          throw new GitHubApiError(
            "Failed to retrieve readable source files from GitHub",
            502,
            "GITHUB_CONTENT_FETCH_FAILED"
          );
        }

        const skippedBreakdown = {
          excluded: excludedCount + binaryCount,
          tooLarge: tooLargeCount + unreadableCount,
          overCap: overCapCount,
        };
        const filesSkipped =
          skippedBreakdown.excluded + skippedBreakdown.tooLarge + skippedBreakdown.overCap;

        const flagsmithContext = await loadFlagsmithContext(userId);
        const availableFiles = new Set(fileContents.keys());
        const results: Array<{
          featureFlagId: number | null;
          flagName: string;
          filePath: string;
          lineNumber: number;
          pattern: string;
          snippet: string;
          matched: boolean;
        }> = [];
        const dependencies: Array<{
          sourceFile: string;
          targetFile: string;
          importType: string;
        }> = [];
        const dynamicWarnings: DynamicFlagWarning[] = [];

        for (const [filePath, content] of fileContents.entries()) {
          const refs = extractFeatureFlagReferences(content, filePath);
          for (const ref of refs) {
            const matchedFlagId = flagsmithContext.knownMap.get(ref.flagName) ?? null;
            results.push({
              featureFlagId: matchedFlagId,
              flagName: ref.flagName,
              filePath,
              lineNumber: ref.lineNumber,
              pattern: ref.pattern,
              snippet: ref.snippet,
              matched: matchedFlagId !== null,
            });
          }

          const dynCalls = extractUnsupportedDynamicCalls(content, filePath);
          for (const hit of dynCalls) {
            dynamicWarnings.push({
              filePath,
              lineNumber: hit.lineNumber,
              expression: hit.expression,
            });
          }

          const edges = extractImportEdges(filePath, content, availableFiles);
          for (const edge of edges) {
            dependencies.push(edge);
          }
        }

        const { unusedFlags, staleCandidates } = analyzeStaleAndUnusedFlags({
          features: flagsmithContext.features,
          environments: flagsmithContext.environments,
          envStates: flagsmithContext.envStates,
          references: results,
          truncated,
          dynamicWarnings,
          skippedBreakdown,
          skippedPaths,
          dependencies,
          scanPath: normalizedScanPath || undefined,
          failedEnvironments: flagsmithContext.failedEnvironments,
        });

        return await scanRepository.completeScan({
          scanId: scan.id,
          filesScanned: fileContents.size,
          filesSkipped,
          skippedBreakdown,
          flagsmithStatus: flagsmithContext.flagsmithStatus,
          truncated,
          results,
          dependencies,
          dynamicWarnings,
          unusedFlags,
          staleCandidates,
          scanPath: normalizedScanPath || undefined,
        });
      } catch (error) {
        const message = toSafeScanErrorMessage(error);
        await scanRepository.failScan(scan.id, message).catch(() => {});
        throw error;
      }
    },

    async listScans(repoFullName, pagination, userId) {
      return scanRepository.findAllScans(repoFullName, {
        ...pagination,
        ...(userId ? { userId } : {}),
      });
    },

    async getScanById(scanId, userId) {
      const scan = await scanRepository.findScanById(scanId, userId);
      if (!scan) {
        throw new NotFoundError(`Scan ${scanId} was not found`, "SCAN_NOT_FOUND");
      }
      return scan;
    },

    async getScanImpact(scanId, userId) {
      const scan = await this.getScanById(scanId, userId);
      return computeDependencyImpact(scan);
    },
  };
}
