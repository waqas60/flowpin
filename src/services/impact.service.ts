import type {
  DependencyEdgeDto,
  FlagImpactGroup,
  ScanDetailDto,
  ScanImpactDto,
} from "../types/scan.js";

const IMPACT_LIMITATIONS = [
  "Static relative import analysis only (ES imports, CommonJS require, and Python relative imports).",
  "Dynamic computed paths, path aliases (e.g., @/), and runtime dependency injection are not resolved.",
  "Direct flag references are strictly separated from inferred reverse-dependency impacts.",
];

/**
 * Computes direct feature-flag files and inferred dependent files via reverse-dependency BFS.
 */
export function computeDependencyImpact(scan: ScanDetailDto): ScanImpactDto {
  const reverseGraph = new Map<string, Set<string>>();

  for (const edge of scan.dependencies as DependencyEdgeDto[]) {
    let dependents = reverseGraph.get(edge.targetFile);
    if (!dependents) {
      dependents = new Set<string>();
      reverseGraph.set(edge.targetFile, dependents);
    }
    dependents.add(edge.sourceFile);
  }

  const groupedFlags = new Map<
    string,
    { matched: boolean; directFiles: Set<string> }
  >();

  for (const result of scan.results) {
    let group = groupedFlags.get(result.flagName);
    if (!group) {
      group = { matched: result.matched, directFiles: new Set<string>() };
      groupedFlags.set(result.flagName, group);
    }
    if (result.matched) {
      group.matched = true;
    }
    group.directFiles.add(result.filePath);
  }

  const impacts: FlagImpactGroup[] = [];

  for (const [flagName, group] of groupedFlags.entries()) {
    const directFiles = Array.from(group.directFiles).sort();
    const directSet = new Set(directFiles);

    const visited = new Set<string>(directFiles);
    const queue: Array<{ filePath: string; depth: number; via: string[] }> =
      directFiles.map((filePath) => ({
        filePath,
        depth: 0,
        via: [filePath],
      }));

    const inferredImpactedFiles: FlagImpactGroup["inferredImpactedFiles"] = [];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;

      const dependents = reverseGraph.get(current.filePath);
      if (!dependents) continue;

      for (const dependent of Array.from(dependents).sort()) {
        if (visited.has(dependent)) continue;
        visited.add(dependent);

        const nextDepth = current.depth + 1;
        const via = [...current.via, dependent];

        if (!directSet.has(dependent)) {
          inferredImpactedFiles.push({
            filePath: dependent,
            depth: nextDepth,
            via,
          });
        }

        queue.push({ filePath: dependent, depth: nextDepth, via });
      }
    }

    inferredImpactedFiles.sort(
      (a, b) => a.depth - b.depth || a.filePath.localeCompare(b.filePath)
    );

    impacts.push({
      flagName,
      matched: group.matched,
      directFiles,
      inferredImpactedFiles,
    });
  }

  impacts.sort((a, b) => a.flagName.localeCompare(b.flagName));

  return {
    scanId: scan.id,
    repositoryFullName: scan.repositoryFullName,
    branch: scan.branch,
    commitSha: scan.commitSha,
    limitations: IMPACT_LIMITATIONS,
    impacts,
  };
}
