export type {
  ChangedFile,
  DependencyEdge,
  FileAnalysis,
  FileChangeStatus,
  ImpactNode,
  ImpactReport,
  ImportReference,
  ParsedSymbol,
  RiskLevel,
  RiskSummary,
  SymbolKind,
} from "./types.js";
export {
  getChangedFiles,
  getRepoRoot,
  isSupportedSourceFile,
  listSourceFiles,
  normalizePosixPath,
  parseGitRange,
  parseNameStatusOutput,
  parseUnifiedDiffHunks,
  resolveDefaultRange,
} from "./git/diff.js";
export {
  analyzeFile,
  analyzeWorkspaceFiles,
  parseSourceCode,
  type ParseWorkspaceContext,
} from "./parser/index.js";
export { loadGoModuleName, parseGoSourceCode, resolveGoImport } from "./parser/go.js";
export { parsePythonSourceCode, resolvePythonImport } from "./parser/python.js";
export { loadRustCrateName, parseRustSourceCode, resolveRustUse } from "./parser/rust.js";
export { loadTsConfigPaths, resolveImportSpecifier, type PathAliasConfig } from "./parser/resolver.js";
export {
  analyzeRepositoryImpact,
  buildReverseDependencyGraph,
  calculateRisk,
  computeImpact,
  isLikelyEntrypoint,
  isTestFile,
  matchChangedSymbols,
  type AnalyzeOptions,
} from "./graph/impact.js";
export { formatHtmlReport } from "./reporters/html.js";
export { formatTerminalReport } from "./reporters/terminal.js";
export {
  buildMermaidDiagram,
  DIFFMAP_COMMENT_MARKER,
  formatMarkdownReport,
} from "./reporters/mermaid.js";
export {
  readGitHubActionContext,
  upsertPullRequestComment,
  writeGitHubOutputs,
  writeGitHubStepSummary,
  type GitHubActionContext,
  type UpsertCommentResult,
} from "./github/action.js";
