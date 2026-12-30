import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { normalizePosixPath } from "../git/diff.js";
import type { FileAnalysis, ImportReference, ParsedSymbol } from "../types.js";
import { parseGoSourceCode } from "./go.js";
import { parsePythonSourceCode } from "./python.js";
import { type PathAliasConfig, resolveImportSpecifier } from "./resolver.js";
import { parseRustSourceCode } from "./rust.js";

export interface ParseWorkspaceContext {
  aliasConfig?: PathAliasConfig;
  goModuleName?: string | null;
  rustCrateName?: string | null;
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node);
  return Boolean(
    modifiers?.some(
      (mod) => mod.kind === ts.SyntaxKind.ExportKeyword || mod.kind === ts.SyntaxKind.DefaultKeyword,
    ),
  );
}

function getLineSpan(sourceFile: ts.SourceFile, node: ts.Node): { startLine: number; endLine: number } {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());
  return {
    startLine: start.line + 1,
    endLine: end.line + 1,
  };
}

export function parseSourceCode(
  file: string,
  code: string,
  knownFiles: Set<string> = new Set(),
  aliasConfig: PathAliasConfig = { paths: [] },
  context: ParseWorkspaceContext = {},
): FileAnalysis {
  const normalizedFile = normalizePosixPath(file);
  const ext = path.extname(normalizedFile).toLowerCase();
  if (ext === ".py") {
    return parsePythonSourceCode(normalizedFile, code, knownFiles);
  }
  if (ext === ".go") {
    return parseGoSourceCode(normalizedFile, code, knownFiles, context.goModuleName ?? null);
  }
  if (ext === ".rs") {
    return parseRustSourceCode(normalizedFile, code, knownFiles, context.rustCrateName ?? null);
  }

  const effectiveAliasConfig = context.aliasConfig ?? aliasConfig;
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    code,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(normalizedFile),
  );

  const symbols: ParsedSymbol[] = [];
  const imports: ImportReference[] = [];
  const namedExports = new Set<string>();

  const addImport = (
    specifier: string,
    importedNames: string[],
    isTypeOnly: boolean,
    isReExport: boolean,
  ): void => {
    const resolvedPath = resolveImportSpecifier(normalizedFile, specifier, knownFiles, effectiveAliasConfig);
    imports.push({
      specifier,
      resolvedPath,
      importedNames,
      isTypeOnly,
      isReExport,
    });
  };

  // Top-level symbol & import/export extraction
  for (const stmt of sourceFile.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const specifier = stmt.moduleSpecifier.text;
      const clause = stmt.importClause;
      const isTypeOnly = Boolean(clause?.isTypeOnly);
      const importedNames: string[] = [];

      if (!clause) {
        // Side-effect import: import "./polyfill"
        importedNames.push("*");
      } else {
        if (clause.name) {
          importedNames.push("default");
        }
        const bindings = clause.namedBindings;
        if (bindings) {
          if (ts.isNamespaceImport(bindings)) {
            importedNames.push("*");
          } else if (ts.isNamedImports(bindings)) {
            for (const el of bindings.elements) {
              importedNames.push(el.propertyName ? el.propertyName.text : el.name.text);
            }
          }
        }
      }

      addImport(specifier, importedNames, isTypeOnly, false);
      continue;
    }

    if (ts.isExportDeclaration(stmt)) {
      if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const specifier = stmt.moduleSpecifier.text;
        const importedNames: string[] = [];
        if (!stmt.exportClause) {
          importedNames.push("*");
        } else if (ts.isNamespaceExport(stmt.exportClause)) {
          importedNames.push("*");
        } else if (ts.isNamedExports(stmt.exportClause)) {
          for (const el of stmt.exportClause.elements) {
            importedNames.push(el.propertyName ? el.propertyName.text : el.name.text);
          }
        }
        addImport(specifier, importedNames, Boolean(stmt.isTypeOnly), true);
      } else if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          namedExports.add(el.propertyName ? el.propertyName.text : el.name.text);
        }
      }
      continue;
    }

    if (ts.isExportAssignment(stmt)) {
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: "default",
        kind: "variable",
        startLine,
        endLine,
        exported: true,
      });
      continue;
    }

    const exported = hasExportModifier(stmt);

    if (ts.isFunctionDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: stmt.name ? stmt.name.text : "default",
        kind: "function",
        startLine,
        endLine,
        exported,
      });
      continue;
    }

    if (ts.isClassDeclaration(stmt)) {
      const className = stmt.name ? stmt.name.text : "default";
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: className,
        kind: "class",
        startLine,
        endLine,
        exported,
      });

      for (const member of stmt.members) {
        if (ts.isMethodDeclaration(member) && member.name) {
          const methodName = member.name.getText(sourceFile);
          const span = getLineSpan(sourceFile, member);
          symbols.push({
            name: `${className}.${methodName}`,
            kind: "method",
            startLine: span.startLine,
            endLine: span.endLine,
            exported,
          });
        }
      }
      continue;
    }

    if (ts.isInterfaceDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: stmt.name.text,
        kind: "interface",
        startLine,
        endLine,
        exported,
      });
      continue;
    }

    if (ts.isTypeAliasDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: stmt.name.text,
        kind: "type",
        startLine,
        endLine,
        exported,
      });
      continue;
    }

    if (ts.isEnumDeclaration(stmt)) {
      const { startLine, endLine } = getLineSpan(sourceFile, stmt);
      symbols.push({
        name: stmt.name.text,
        kind: "enum",
        startLine,
        endLine,
        exported,
      });
      continue;
    }

    if (ts.isVariableStatement(stmt)) {
      const stmtSpan = getLineSpan(sourceFile, stmt);
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const isFn =
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer));
        symbols.push({
          name: decl.name.text,
          kind: isFn ? "function" : "variable",
          startLine: stmtSpan.startLine,
          endLine: stmtSpan.endLine,
          exported,
        });
      }
    }
  }

  // Mark symbols exported via separate `export { foo, bar }` statements
  if (namedExports.size > 0) {
    for (const sym of symbols) {
      if (namedExports.has(sym.name)) {
        sym.exported = true;
      }
    }
  }

  // Walk AST for dynamic import("...") and CommonJS require("...")
  const visitDynamicImports = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const firstArg = node.arguments[0];
      if (firstArg && ts.isStringLiteral(firstArg)) {
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
        if (isDynamicImport || isRequire) {
          addImport(firstArg.text, ["*"], false, false);
        }
      }
    }
    ts.forEachChild(node, visitDynamicImports);
  };
  visitDynamicImports(sourceFile);

  return {
    file: normalizedFile,
    imports,
    symbols,
  };
}

export async function analyzeFile(
  file: string,
  repoRoot: string = process.cwd(),
  knownFiles: Set<string> = new Set(),
  aliasConfig: PathAliasConfig = { paths: [] },
  context: ParseWorkspaceContext = {},
): Promise<FileAnalysis> {
  const normalizedFile = normalizePosixPath(file);
  const absPath = path.isAbsolute(file) ? file : path.join(repoRoot, normalizedFile);
  const code = await readFile(absPath, "utf8");
  return parseSourceCode(normalizedFile, code, knownFiles, aliasConfig, context);
}

export async function analyzeWorkspaceFiles(
  files: string[],
  repoRoot: string,
  aliasConfig: PathAliasConfig,
  context: ParseWorkspaceContext = {},
): Promise<Map<string, FileAnalysis>> {
  const knownFiles = new Set(files.map(normalizePosixPath));
  const analyses = new Map<string, FileAnalysis>();

  await Promise.all(
    files.map(async (file) => {
      try {
        const analysis = await analyzeFile(file, repoRoot, knownFiles, aliasConfig, context);
        analyses.set(analysis.file, analysis);
      } catch {
        // Skip unreadable or deleted files gracefully
      }
    }),
  );

  return analyses;
}
