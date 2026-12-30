import type { ChangedFile, ImpactReport } from "../types.js";

/**
 * Computes the blast radius from a set of changed files and dependency edges.
 */
export function computeImpact(
  range: string,
  changedFiles: ChangedFile[],
  reverseEdges: Map<string, Set<string>>,
  maxDepth = 5,
): ImpactReport {
  const visited = new Set<string>(changedFiles.map((f) => f.path));
  const queue: Array<{ file: string; depth: number }> = changedFiles.map((f) => ({
    file: f.path,
    depth: 0,
  }));

  const impactedNodes: ImpactReport["impactedNodes"] = [];
  const affectedTests = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    const dependents = reverseEdges.get(current.file);
    if (!dependents) continue;

    for (const dep of dependents) {
      if (visited.has(dep)) continue;
      visited.add(dep);

      const isTest = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(dep);
      impactedNodes.push({
        file: dep,
        depth: current.depth + 1,
        isTest,
      });

      if (isTest) {
        affectedTests.add(dep);
      }

      queue.push({ file: dep, depth: current.depth + 1 });
    }
  }

  return {
    range,
    changedFiles,
    impactedNodes,
    affectedTests: Array.from(affectedTests).sort(),
  };
}
