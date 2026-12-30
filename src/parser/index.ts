export interface ParsedSymbol {
  name: string;
  kind: "function" | "class" | "variable" | "type" | "interface";
  startLine: number;
  endLine: number;
  exported: boolean;
}

export interface FileAnalysis {
  file: string;
  imports: string[];
  symbols: ParsedSymbol[];
}

/**
 * Placeholder for AST extraction module.
 */
export async function analyzeFile(file: string): Promise<FileAnalysis> {
  return {
    file,
    imports: [],
    symbols: [],
  };
}
