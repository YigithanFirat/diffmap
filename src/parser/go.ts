import { readFile } from "node:fs/promises";
import path from "node:path";
import { normalizePosixPath } from "../git/diff.js";
import type { FileAnalysis, ImportReference, ParsedSymbol } from "../types.js";

export async function loadGoModuleName(repoRoot: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(repoRoot, "go.mod"), "utf8");
    const match = /^\s*module\s+(\S+)/m.exec(raw);
    return match && match[1] ? match[1].replace(/^"|"$/g, "") : null;
  } catch {
    return null;
  }
}

function isGoExported(name: string): boolean {
  return /^[A-Z]/.test(name);
}

function stripGoCommentsAndCountBraces(
  code: string,
): Array<{ lineNo: number; text: string; openBraces: number; closeBraces: number }> {
  const rawLines = code.split(/\r?\n/);
  const result: Array<{ lineNo: number; text: string; openBraces: number; closeBraces: number }> = [];
  let inBlockComment = false;
  let inRawString = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx] ?? "";
    let cleaned = "";
    let inString = false;
    let inRune = false;
    let escaped = false;
    let openBraces = 0;
    let closeBraces = 0;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!;
      const next = raw[i + 1];

      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          i += 1;
        }
        continue;
      }

      if (inRawString) {
        cleaned += ch;
        if (ch === "`") {
          inRawString = false;
        }
        continue;
      }

      if (inString || inRune) {
        cleaned += ch;
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (inString && ch === '"') inString = false;
        if (inRune && ch === "'") inRune = false;
        continue;
      }

      if (ch === "/" && next === "/") {
        break;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        i += 1;
        continue;
      }
      if (ch === "`") {
        inRawString = true;
        cleaned += ch;
        continue;
      }
      if (ch === '"') {
        inString = true;
        cleaned += ch;
        continue;
      }
      if (ch === "'") {
        inRune = true;
        cleaned += ch;
        continue;
      }

      if (ch === "{") openBraces += 1;
      else if (ch === "}") closeBraces += 1;
      cleaned += ch;
    }

    result.push({ lineNo: idx + 1, text: cleaned, openBraces, closeBraces });
  }

  return result;
}

export function resolveGoImport(
  specifier: string,
  knownFiles: Set<string>,
  goModuleName: string | null,
): string[] {
  let relDir: string | null = null;

  if (goModuleName && specifier === goModuleName) {
    relDir = "";
  } else if (goModuleName && specifier.startsWith(`${goModuleName}/`)) {
    relDir = normalizePosixPath(specifier.slice(goModuleName.length + 1));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    relDir = normalizePosixPath(specifier);
  } else {
    // Try direct repo-relative match when go.mod is absent (e.g. unit tests)
    const normalized = normalizePosixPath(specifier);
    const matches = Array.from(knownFiles).filter(
      (f) => f.endsWith(".go") && !f.endsWith("_test.go") && path.posix.dirname(f) === normalized,
    );
    if (matches.length > 0) return matches.sort();
    return [];
  }

  const matched: string[] = [];
  for (const file of knownFiles) {
    if (!file.endsWith(".go") || file.endsWith("_test.go")) continue;
    const dir = path.posix.dirname(file);
    const normalizedDir = dir === "." ? "" : dir;
    if (normalizedDir === relDir) {
      matched.push(file);
    }
  }
  return matched.sort();
}

export function parseGoSourceCode(
  file: string,
  code: string,
  knownFiles: Set<string> = new Set(),
  goModuleName: string | null = null,
): FileAnalysis {
  const normalizedFile = normalizePosixPath(file);
  const lines = stripGoCommentsAndCountBraces(code);

  const symbols: ParsedSymbol[] = [];
  const imports: ImportReference[] = [];

  let packageName: string | null = null;
  let inImportBlock = false;
  let inConstOrVarBlock: "const" | "var" | null = null;
  let braceDepth = 0;
  let activeSymbol: { sym: ParsedSymbol; targetDepth: number } | null = null;

  const pushGoImport = (specifier: string): void => {
    const targets = resolveGoImport(specifier, knownFiles, goModuleName);
    if (targets.length === 0) {
      imports.push({
        specifier,
        resolvedPath: null,
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      });
      return;
    }

    for (const target of targets) {
      if (target === normalizedFile) continue;
      imports.push({
        specifier,
        resolvedPath: target,
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      });
    }
  };

  for (const line of lines) {
    const trimmed = line.text.trim();
    const depthBefore = braceDepth;
    braceDepth = Math.max(0, braceDepth + line.openBraces - line.closeBraces);

    if (activeSymbol && braceDepth <= activeSymbol.targetDepth && line.closeBraces > 0) {
      activeSymbol.sym.endLine = line.lineNo;
      activeSymbol = null;
    }

    if (!trimmed) continue;

    // Package declaration
    const pkgMatch = /^package\s+([A-Za-z_]\w*)/.exec(trimmed);
    if (pkgMatch && pkgMatch[1] && !packageName) {
      packageName = pkgMatch[1];
      continue;
    }

    // Grouped import block
    if (inImportBlock) {
      if (trimmed.startsWith(")")) {
        inImportBlock = false;
        continue;
      }
      const importStr = /"([^"]+)"/.exec(trimmed);
      if (importStr && importStr[1]) {
        pushGoImport(importStr[1]);
      }
      continue;
    }

    if (/^import\s*\($/.test(trimmed)) {
      inImportBlock = true;
      continue;
    }

    const singleImport = /^import\s+(?:[A-Za-z_.]\w*\s+)?"([^"]+)"/.exec(trimmed);
    if (singleImport && singleImport[1]) {
      pushGoImport(singleImport[1]);
      continue;
    }

    if (depthBefore > 0) continue;

    // Grouped const(...) / var(...)
    if (inConstOrVarBlock) {
      if (trimmed.startsWith(")")) {
        inConstOrVarBlock = null;
        continue;
      }
      const itemMatch = /^([A-Za-z_]\w*)\b/.exec(trimmed);
      if (itemMatch && itemMatch[1]) {
        symbols.push({
          name: itemMatch[1],
          kind: "variable",
          startLine: line.lineNo,
          endLine: line.lineNo,
          exported: isGoExported(itemMatch[1]),
        });
      }
      continue;
    }

    const blockDecl = /^(const|var)\s*\($/.exec(trimmed);
    if (blockDecl && blockDecl[1]) {
      inConstOrVarBlock = blockDecl[1] as "const" | "var";
      continue;
    }

    // Method with receiver: `func (s *Service) Login(...)`
    const methodMatch = /^func\s+\(\s*(?:\w+\s+)?\*?([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*\)\s+([A-Za-z_]\w*)\s*\(/.exec(
      trimmed,
    );
    if (methodMatch && methodMatch[1] && methodMatch[2]) {
      const sym: ParsedSymbol = {
        name: `${methodMatch[1]}.${methodMatch[2]}`,
        kind: "method",
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: isGoExported(methodMatch[2]),
      };
      symbols.push(sym);
      if (braceDepth > depthBefore) {
        activeSymbol = { sym, targetDepth: depthBefore };
      }
      continue;
    }

    // Top-level function: `func VerifyToken(...)`
    const funcMatch = /^func\s+([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*\(/.exec(trimmed);
    if (funcMatch && funcMatch[1]) {
      const sym: ParsedSymbol = {
        name: funcMatch[1],
        kind: "function",
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: isGoExported(funcMatch[1]),
      };
      symbols.push(sym);
      if (braceDepth > depthBefore) {
        activeSymbol = { sym, targetDepth: depthBefore };
      }
      continue;
    }

    // Type declarations: struct, interface, alias
    const typeMatch = /^type\s+([A-Za-z_]\w*)(?:\[[^\]]*\])?\s+(\S+)/.exec(trimmed);
    if (typeMatch && typeMatch[1] && typeMatch[2]) {
      const kind =
        typeMatch[2] === "struct" || typeMatch[2].startsWith("struct{")
          ? "class"
          : typeMatch[2] === "interface" || typeMatch[2].startsWith("interface{")
            ? "interface"
            : "type";
      const sym: ParsedSymbol = {
        name: typeMatch[1],
        kind,
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: isGoExported(typeMatch[1]),
      };
      symbols.push(sym);
      if (braceDepth > depthBefore) {
        activeSymbol = { sym, targetDepth: depthBefore };
      }
      continue;
    }

    // Single const/var declaration
    const singleVar = /^(?:const|var)\s+([A-Za-z_]\w*)\b/.exec(trimmed);
    if (singleVar && singleVar[1]) {
      symbols.push({
        name: singleVar[1],
        kind: "variable",
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: isGoExported(singleVar[1]),
      });
    }
  }

  // Same-package Go test files (`foo_test.go` with `package foo`, not `package foo_test`)
  // implicitly depend on sibling non-test `.go` files in the same directory.
  if (normalizedFile.endsWith("_test.go") && packageName && !packageName.endsWith("_test")) {
    const dir = path.posix.dirname(normalizedFile);
    const existingResolved = new Set(imports.map((i) => i.resolvedPath).filter(Boolean));
    for (const candidate of knownFiles) {
      if (
        candidate !== normalizedFile &&
        candidate.endsWith(".go") &&
        !candidate.endsWith("_test.go") &&
        path.posix.dirname(candidate) === dir &&
        !existingResolved.has(candidate)
      ) {
        imports.push({
          specifier: `./${path.posix.basename(candidate)}`,
          resolvedPath: candidate,
          importedNames: ["*"],
          isTypeOnly: false,
          isReExport: false,
        });
      }
    }
  }

  return {
    file: normalizedFile,
    imports,
    symbols,
  };
}
