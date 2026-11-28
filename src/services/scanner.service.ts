import type { FlagsmithRepository } from "../repositories/flagsmith.repository.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import type { ScanRepository } from "../repositories/scan.repository.js";
import type { FlagsmithService } from "./flagsmith.service.js";
import type { GitHubService, GitHubTargetInput } from "./github.service.js";
import { computeDependencyImpact } from "./impact.service.js";
import type {
  ScanDetailDto,
  ScanImpactDto,
  ScanSummaryDto,
} from "../types/scan.js";
import {
  extractFeatureFlagReferences,
  extractImportEdges,
  isBinaryContent,
  isSupportedSourceFile,
  MAX_FILES_TO_SCAN,
  MAX_FILE_SIZE_BYTES,
} from "../utils/codeAnalyzer.js";
import { GitHubApiError, NotFoundError } from "../utils/errors.js";

const FETCH_BATCH_SIZE = 5;

export interface ScannerService {
  runScan(target?: GitHubTargetInput): Promise<ScanDetailDto>;
  listScans(repoFullName?: string): Promise<ScanSummaryDto[]>;
  getScanById(scanId: string): Promise<ScanDetailDto>;
  getScanImpact(scanId: string): Promise<ScanImpactDto>;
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
  async function loadKnownFlagMap(): Promise<Map<string, number>> {
    const knownMap = new Map<string, number>();

    if (flagsmithService) {
      try {
        await flagsmithService.getFeatures();
      } catch {
        // Proceed with cached DB flags if Flagsmith credentials are unavailable.
      }
    }

    if (flagsmithRepository) {
      const projectIdRaw = Number(process.env.FLAGSMITH_PROJECT_ID || 0);
      if (Number.isInteger(projectIdRaw) && projectIdRaw > 0) {
        const dbFlags = await flagsmithRepository.findFeaturesByProject(projectIdRaw);
        for (const flag of dbFlags) {
          knownMap.set(flag.name, flag.id);
        }
      }
    }

    return knownMap;
  }

  return {
    async runScan(target = {}) {
      const repoSummary = await githubService.getRepositorySummary(target);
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
        repositoryId: persistedRepo.id,
        branch: repoSummary.branch,
        commitSha: repoSummary.latestCommitSha,
      });

      try {
        const client = githubService.getClient();
        const treeResult = await client.getRepositoryTree({
          owner: repoSummary.owner,
          repo: repoSummary.name,
          treeSha: repoSummary.latestCommitSha,
        });

        const allBlobs = treeResult.entries.filter((entry) => entry.type === "blob");
        const eligibleFiles = allBlobs.filter(
          (entry) =>
            isSupportedSourceFile(entry.path) &&
            (entry.size === undefined || entry.size <= MAX_FILE_SIZE_BYTES)
        );

        const truncated =
          treeResult.truncated || eligibleFiles.length > MAX_FILES_TO_SCAN;
        const filesToScan = eligibleFiles.slice(0, MAX_FILES_TO_SCAN);
        const filesSkipped = allBlobs.length - filesToScan.length;

        let skippedUnreadableOrBinary = 0;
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
            if (item.content === null || isBinaryContent(item.content)) {
              skippedUnreadableOrBinary += 1;
              continue;
            }
            fileContents.set(item.path, item.content);
          }
        }

        const knownFlags = await loadKnownFlagMap();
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

        for (const [filePath, content] of fileContents.entries()) {
          const refs = extractFeatureFlagReferences(content, filePath);
          for (const ref of refs) {
            const matchedFlagId = knownFlags.get(ref.flagName) ?? null;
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

          const edges = extractImportEdges(filePath, content, availableFiles);
          for (const edge of edges) {
            dependencies.push(edge);
          }
        }

        return await scanRepository.completeScan({
          scanId: scan.id,
          filesScanned: fileContents.size,
          filesSkipped: filesSkipped + skippedUnreadableOrBinary,
          truncated,
          results,
          dependencies,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Repository scan failed";
        await scanRepository.failScan(scan.id, message).catch(() => {});
        throw error;
      }
    },

    async listScans(repoFullName) {
      return scanRepository.findAllScans(repoFullName);
    },

    async getScanById(scanId) {
      const scan = await scanRepository.findScanById(scanId);
      if (!scan) {
        throw new NotFoundError(`Scan ${scanId} was not found`, "SCAN_NOT_FOUND");
      }
      return scan;
    },

    async getScanImpact(scanId) {
      const scan = await this.getScanById(scanId);
      return computeDependencyImpact(scan);
    },
  };
}
