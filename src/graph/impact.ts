import {
  getChangedFiles,
  getRepoRoot,
  isSupportedSourceFile,
  listSourceFiles,
  normalizePosixPath,
} from "../git/diff.js";
import { loadGoModuleName } from "../parser/go.js";
import { analyzeWorkspaceFiles } from "../parser/index.js";
import { loadTsConfigPaths } from "../parser/resolver.js";
import { loadRustCrateName } from "../parser/rust.js";
import type {
  ChangedFile,
  DependencyEdge,
  FileAnalysis,
  ImpactNode,
  ImpactReport,
  ParsedSymbol,
  RiskLevel,
  RiskSummary,
} from "../types.js";

const TEST_FILE_PATTERN =
  /(?:^|\/)(?:tests?|__tests__|e2e|spec)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|_test\.(?:py|go|rs)$/i;

const ENTRYPOINT_PATH_PATTERN =
  /(?:^|\/)(?:cli|main|index|server|app|worker|manage|wsgi|asgi|views|lib)\.(?:[cm]?[jt]sx?|py|go|rs)$|(?:^|\/)(?:routes?|pages?|api|controllers?|handlers?|endpoints?|cmd|bin)\//i;

export function isTestFile(filePath: string): boolean {
  return TEST_FILE_PATTERN.test(normalizePosixPath(filePath));
}

export function isLikelyEntrypoint(filePath: string, hasDependents: boolean): boolean {
  const normalized = normalizePosixPath(filePath);
  if (!isSupportedSourceFile(normalized) || isTestFile(normalized)) return false;
  if (ENTRYPOINT_PATH_PATTERN.test(normalized)) return true;
  return !hasDependents;
}

export function matchChangedSymbols(
  changedLines: number[],
  symbols: ParsedSymbol[],
): ParsedSymbol[] {
  if (changedLines.length === 0 || symbols.length === 0) return [];

  const matched: ParsedSymbol[] = [];
  for (const sym of symbols) {
    const overlaps = changedLines.some(
      (line) => line >= sym.startLine && line <= sym.endLine,
    );
    if (overlaps) {
      matched.push(sym);
    }
  }

  // If a class method matched, omit the enclosing class duplicate unless the class itself had lines outside methods
  const matchedMethods = matched.filter((s) => s.kind === "method");
  if (matchedMethods.length === 0) return matched;

  const classesWithMatchedMethods = new Set(
    matchedMethods.map((m) => m.name.split(".")[0]!),
  );
  return matched.filter(
    (s) => !(s.kind === "class" && classesWithMatchedMethods.has(s.name)),
  );
}

export function buildReverseDependencyGraph(
  analyses: Map<string, FileAnalysis>,
): Map<string, DependencyEdge[]> {
  const reverse = new Map<string, DependencyEdge[]>();

  for (const analysis of analyses.values()) {
    for (const imp of analysis.imports) {
      if (!imp.resolvedPath) continue;
      const target = imp.resolvedPath;
      let edges = reverse.get(target);
      if (!edges) {
        edges = [];
        reverse.set(target, edges);
      }

      const existing = edges.find((e) => e.from === analysis.file && e.to === target);
      if (existing) {
        const merged = new Set([...existing.symbols, ...imp.importedNames]);
        existing.symbols = Array.from(merged);
        existing.isTypeOnly = existing.isTypeOnly && imp.isTypeOnly;
        existing.isReExport = existing.isReExport || imp.isReExport;
      } else {
        edges.push({
          from: analysis.file,
          to: target,
          symbols: [...imp.importedNames],
          isTypeOnly: imp.isTypeOnly,
          isReExport: imp.isReExport,
        });
      }
    }
  }

  return reverse;
}

function getExportedChangedNames(changedSymbols: ParsedSymbol[] | undefined): Set<string> | null {
  if (!changedSymbols || changedSymbols.length === 0) {
    return null; // Unknown / file-level change -> match all dependents conservatively
  }

  // If any non-exported symbol changed, it might be called internally by exported symbols -> conservative
  const hasInternalChange = changedSymbols.some((s) => !s.exported);
  if (hasInternalChange) {
    return null;
  }

  const names = new Set<string>();
  for (const sym of changedSymbols) {
    if (sym.kind === "method") {
      names.add(sym.name.split(".")[0]!);
    }
    names.add(sym.name);
  }
  return names;
}

function matchEdgeSymbols(
  edge: DependencyEdge,
  activeSymbols: Set<string> | null,
): { relevant: boolean; matched: string[] } {
  if (activeSymbols === null) {
    return { relevant: true, matched: edge.symbols.filter((s) => s !== "*") };
  }

  if (edge.symbols.length === 0 || edge.symbols.includes("*")) {
    return { relevant: true, matched: Array.from(activeSymbols) };
  }

  const matched = edge.symbols.filter((name) => activeSymbols.has(name));
  if (matched.length > 0) {
    return { relevant: true, matched };
  }

  return { relevant: false, matched: [] };
}

export function calculateRisk(
  changedFiles: ChangedFile[],
  impactedNodes: ImpactNode[],
  affectedTests: string[],
  affectedEntrypoints: string[],
): RiskSummary {
  let score = 0;
  const reasons: string[] = [];

  const nonTestImpacted = impactedNodes.filter((n) => !n.isTest);
  const maxDepth = impactedNodes.reduce((max, n) => Math.max(max, n.depth), 0);
  const changedExportedSymbols = changedFiles.flatMap((f) =>
    (f.changedSymbols ?? []).filter((s) => s.exported),
  );
  const nonTestChanged = changedFiles.filter((f) => !isTestFile(f.path));

  // Blast radius size
  if (nonTestImpacted.length >= 15) {
    score += 40;
    reasons.push(`Wide blast radius: ${nonTestImpacted.length} downstream modules impacted`);
  } else if (nonTestImpacted.length >= 6) {
    score += 25;
    reasons.push(`Moderate blast radius: ${nonTestImpacted.length} downstream modules impacted`);
  } else if (nonTestImpacted.length > 0) {
    score += nonTestImpacted.length * 3;
  }

  // Entrypoints touched
  if (affectedEntrypoints.length >= 3) {
    score += 25;
    reasons.push(`${affectedEntrypoints.length} entrypoints/routes affected`);
  } else if (affectedEntrypoints.length > 0) {
    score += affectedEntrypoints.length * 8;
    reasons.push(
      `Touches entrypoint${affectedEntrypoints.length > 1 ? "s" : ""}: ${affectedEntrypoints.slice(0, 3).join(", ")}`,
    );
  }

  // Transitive depth
  if (maxDepth >= 4) {
    score += 15;
    reasons.push(`Deep transitive dependency chain (depth ${maxDepth})`);
  } else if (maxDepth >= 2) {
    score += 8;
  }

  // Exported API changes
  if (changedExportedSymbols.length >= 5) {
    score += 15;
    reasons.push(`${changedExportedSymbols.length} exported symbols modified`);
  } else if (changedExportedSymbols.length > 0) {
    score += changedExportedSymbols.length * 2;
  }

  // Untested impact signal
  if (nonTestChanged.length > 0 && affectedTests.length === 0) {
    score += 15;
    reasons.push("No affected test files detected for these source changes");
  }

  score = Math.min(100, score);

  let level: RiskLevel = "low";
  if (score >= 70) {
    level = "critical";
  } else if (score >= 45) {
    level = "high";
  } else if (score >= 20) {
    level = "medium";
  }

  if (reasons.length === 0) {
    reasons.push("Localized change with minimal downstream impact");
  }

  return { level, score, reasons };
}

function normalizeReverseEdges(
  input: Map<string, Set<string>> | Map<string, DependencyEdge[]>,
): Map<string, DependencyEdge[]> {
  const result = new Map<string, DependencyEdge[]>();
  for (const [target, value] of input.entries()) {
    if (value instanceof Set) {
      result.set(
        target,
        Array.from(value).map((from) => ({
          from,
          to: target,
          symbols: ["*"],
          isTypeOnly: false,
          isReExport: false,
        })),
      );
    } else {
      result.set(target, value);
    }
  }
  return result;
}

/**
 * Computes the blast radius from a set of changed files and reverse dependency edges.
 */
export function computeImpact(
  range: string,
  changedFiles: ChangedFile[],
  reverseEdgesInput: Map<string, Set<string>> | Map<string, DependencyEdge[]>,
  maxDepth = 5,
): ImpactReport {
  const reverseEdges = normalizeReverseEdges(reverseEdgesInput);
  const changedSet = new Set(changedFiles.map((f) => normalizePosixPath(f.path)));
  const visitedDepth = new Map<string, number>();

  interface QueueItem {
    file: string;
    depth: number;
    activeSymbols: Set<string> | null;
  }

  const queue: QueueItem[] = [];
  for (const cf of changedFiles) {
    const normalized = normalizePosixPath(cf.path);
    visitedDepth.set(normalized, 0);
    queue.push({
      file: normalized,
      depth: 0,
      activeSymbols: getExportedChangedNames(cf.changedSymbols),
    });
  }

  const impactedMap = new Map<string, ImpactNode>();
  const reportEdges: Array<{ from: string; to: string; symbols: string[] }> = [];
  const edgeKeys = new Set<string>();
  const affectedTests = new Set<string>();
  const affectedEntrypoints = new Set<string>();

  for (const cf of changedFiles) {
    const normalized = normalizePosixPath(cf.path);
    if (isTestFile(normalized)) {
      affectedTests.add(normalized);
    } else if (isLikelyEntrypoint(normalized, (reverseEdges.get(normalized)?.length ?? 0) > 0)) {
      affectedEntrypoints.add(normalized);
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    const dependents = reverseEdges.get(current.file);
    if (!dependents || dependents.length === 0) continue;

    for (const edge of dependents) {
      const { relevant, matched } = matchEdgeSymbols(edge, current.activeSymbols);
      if (!relevant) continue;

      const dep = normalizePosixPath(edge.from);
      const edgeKey = `${current.file}->${dep}`;
      if (!edgeKeys.has(edgeKey)) {
        edgeKeys.add(edgeKey);
        reportEdges.push({
          from: current.file,
          to: dep,
          symbols: matched,
        });
      }

      if (changedSet.has(dep)) continue;

      const nextDepth = current.depth + 1;
      const existingNode = impactedMap.get(dep);

      if (existingNode) {
        if (!existingNode.via.includes(current.file)) {
          existingNode.via.push(current.file);
        }
        for (const sym of matched) {
          if (!existingNode.matchedSymbols.includes(sym)) {
            existingNode.matchedSymbols.push(sym);
          }
        }
        continue;
      }

      const testFlag = isTestFile(dep);
      const hasFurtherDependents = (reverseEdges.get(dep)?.length ?? 0) > 0;
      const entrypointFlag = isLikelyEntrypoint(dep, hasFurtherDependents);

      const node: ImpactNode = {
        file: dep,
        depth: nextDepth,
        isTest: testFlag,
        isEntrypoint: entrypointFlag,
        via: [current.file],
        matchedSymbols: matched,
      };

      impactedMap.set(dep, node);
      visitedDepth.set(dep, nextDepth);

      if (testFlag) {
        affectedTests.add(dep);
      } else if (entrypointFlag) {
        affectedEntrypoints.add(dep);
      }

      // If this edge is a barrel re-export, preserve symbol filter; otherwise propagate file-level impact downstream
      const nextSymbols = edge.isReExport ? current.activeSymbols : null;
      queue.push({
        file: dep,
        depth: nextDepth,
        activeSymbols: nextSymbols,
      });
    }
  }

  const impactedNodes = Array.from(impactedMap.values()).sort(
    (a, b) => a.depth - b.depth || a.file.localeCompare(b.file),
  );
  const sortedTests = Array.from(affectedTests).sort();
  const sortedEntrypoints = Array.from(affectedEntrypoints).sort();

  const risk = calculateRisk(changedFiles, impactedNodes, sortedTests, sortedEntrypoints);

  return {
    range,
    changedFiles,
    impactedNodes,
    edges: reportEdges,
    affectedTests: sortedTests,
    affectedEntrypoints: sortedEntrypoints,
    risk,
  };
}

export interface AnalyzeOptions {
  range: string;
  cwd?: string;
  maxDepth?: number;
}

export async function analyzeRepositoryImpact(options: AnalyzeOptions): Promise<ImpactReport> {
  const cwd = options.cwd ?? process.cwd();
  const maxDepth = options.maxDepth ?? 5;
  const repoRoot = await getRepoRoot(cwd);

  const [changedFiles, sourceFiles, aliasConfig, goModuleName, rustCrateName] = await Promise.all([
    getChangedFiles(options.range, repoRoot),
    listSourceFiles(repoRoot),
    loadTsConfigPaths(repoRoot),
    loadGoModuleName(repoRoot),
    loadRustCrateName(repoRoot),
  ]);

  const analyses = await analyzeWorkspaceFiles(sourceFiles, repoRoot, aliasConfig, {
    aliasConfig,
    goModuleName,
    rustCrateName,
  });

  const enrichedChangedFiles: ChangedFile[] = changedFiles.map((cf) => {
    const analysis = analyses.get(normalizePosixPath(cf.path));
    if (!analysis) return cf;

    const changedSymbols =
      cf.status === "added"
        ? analysis.symbols.filter((s) => s.exported)
        : matchChangedSymbols(cf.changedLines, analysis.symbols);

    return {
      ...cf,
      changedSymbols,
    };
  });

  const reverseEdges = buildReverseDependencyGraph(analyses);
  return computeImpact(options.range, enrichedChangedFiles, reverseEdges, maxDepth);
}
