export type FileChangeStatus = "added" | "modified" | "deleted" | "renamed";

export type SymbolKind =
  | "function"
  | "class"
  | "method"
  | "variable"
  | "interface"
  | "type"
  | "enum";

export interface ParsedSymbol {
  name: string;
  kind: SymbolKind;
  startLine: number;
  endLine: number;
  exported: boolean;
}

export interface ImportReference {
  specifier: string;
  resolvedPath: string | null;
  importedNames: string[];
  isTypeOnly: boolean;
  isReExport: boolean;
}

export interface FileAnalysis {
  file: string;
  imports: ImportReference[];
  symbols: ParsedSymbol[];
}

export interface ChangedFile {
  path: string;
  status: FileChangeStatus;
  previousPath?: string;
  changedLines: number[];
  changedSymbols?: ParsedSymbol[];
}

export interface DependencyEdge {
  from: string;
  to: string;
  symbols: string[];
  isTypeOnly: boolean;
  isReExport: boolean;
}

export interface ImpactNode {
  file: string;
  depth: number;
  isTest: boolean;
  isEntrypoint: boolean;
  via: string[];
  matchedSymbols: string[];
}

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface RiskSummary {
  level: RiskLevel;
  score: number;
  reasons: string[];
}

export interface ImpactReport {
  range: string;
  changedFiles: ChangedFile[];
  impactedNodes: ImpactNode[];
  edges: Array<{ from: string; to: string; symbols: string[] }>;
  affectedTests: string[];
  affectedEntrypoints: string[];
  risk: RiskSummary;
}
