import path from "node:path";
import { normalizePosixPath } from "../git/diff.js";
import type { FileAnalysis, ImportReference, ParsedSymbol } from "../types.js";

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (ch === "#" && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

function getIndent(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === " ") count += 1;
    else if (ch === "\t") count += 4;
    else break;
  }
  return count;
}

function countTripleQuotes(line: string, quote: '"""' | "'''"): number {
  let count = 0;
  let idx = 0;
  while ((idx = line.indexOf(quote, idx)) !== -1) {
    count += 1;
    idx += 3;
  }
  return count;
}

function tryPythonCandidates(modulePath: string, knownFiles: Set<string>): string | null {
  const normalized = normalizePosixPath(modulePath);
  const candidates = [
    `${normalized}.py`,
    `${normalized}/__init__.py`,
    `src/${normalized}.py`,
    `src/${normalized}/__init__.py`,
  ];

  for (const candidate of candidates) {
    const clean = normalizePosixPath(candidate);
    if (knownFiles.has(clean)) return clean;
  }
  return null;
}

export function resolvePythonImport(
  fromFile: string,
  specifier: string,
  importedNames: string[],
  knownFiles: Set<string>,
): string | null {
  const normalizedFrom = normalizePosixPath(fromFile);
  const fromDir = path.posix.dirname(normalizedFrom);

  // Relative import: starts with one or more dots (e.g. ".", "..utils", ".sub.mod")
  const relMatch = /^(\.+)(.*)$/.exec(specifier);
  if (relMatch && relMatch[1]) {
    const dots = relMatch[1].length;
    const remainder = relMatch[2] ?? "";

    let baseDir = fromDir === "." ? "" : fromDir;
    for (let i = 1; i < dots; i++) {
      baseDir = baseDir.includes("/") ? path.posix.dirname(baseDir) : "";
    }

    if (remainder) {
      const modRelPath = remainder.split(".").join("/");
      const fullBase = baseDir ? `${baseDir}/${modRelPath}` : modRelPath;
      const resolved = tryPythonCandidates(fullBase, knownFiles);
      if (resolved) return resolved;
    }

    // e.g. `from . import helpers` -> resolve sibling module `helpers.py` if present
    if (!remainder && importedNames.length === 1 && importedNames[0] && importedNames[0] !== "*") {
      const siblingBase = baseDir ? `${baseDir}/${importedNames[0]}` : importedNames[0];
      const sibling = tryPythonCandidates(siblingBase, knownFiles);
      if (sibling) return sibling;
    }

    if (baseDir) {
      const pkgInit = normalizePosixPath(`${baseDir}/__init__.py`);
      if (knownFiles.has(pkgInit)) return pkgInit;
    }
    return null;
  }

  // Absolute import: `pkg.sub.mod`
  const parts = specifier.split(".").filter(Boolean);
  if (parts.length === 0) return null;

  const direct = tryPythonCandidates(parts.join("/"), knownFiles);
  if (direct) return direct;

  // Handle `import pkg.mod.symbol` fallback to parent module
  if (parts.length > 1) {
    const parent = tryPythonCandidates(parts.slice(0, -1).join("/"), knownFiles);
    if (parent) return parent;
  }

  return null;
}

function parseImportedList(raw: string): string[] {
  return raw
    .replace(/[()]/g, "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const asParts = item.split(/\s+as\s+/);
      return (asParts[0] ?? item).trim();
    })
    .filter(Boolean);
}

export function parsePythonSourceCode(
  file: string,
  code: string,
  knownFiles: Set<string> = new Set(),
): FileAnalysis {
  const normalizedFile = normalizePosixPath(file);
  const lines = code.split(/\r?\n/);
  const isInitFile = path.posix.basename(normalizedFile) === "__init__.py";

  const symbols: ParsedSymbol[] = [];
  const imports: ImportReference[] = [];
  let explicitAll: Set<string> | null = null;

  // First pass: collect active code lines (skipping multiline triple-quoted strings)
  const codeLines: Array<{ lineNo: number; text: string; indent: number; trimmed: string }> = [];
  let activeTriple: '"""' | "'''" | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx] ?? "";
    const lineNo = idx + 1;

    if (activeTriple) {
      if (countTripleQuotes(raw, activeTriple) % 2 === 1) {
        activeTriple = null;
      }
      continue;
    }

    const withoutComment = stripInlineComment(raw);
    const trimmed = withoutComment.trim();
    if (!trimmed) continue;

    // Detect opening of a multiline triple-quoted block
    const doubleTriples = countTripleQuotes(withoutComment, '"""');
    const singleTriples = countTripleQuotes(withoutComment, "'''");
    if (doubleTriples % 2 === 1) {
      activeTriple = '"""';
      continue;
    }
    if (singleTriples % 2 === 1) {
      activeTriple = "'''";
      continue;
    }

    codeLines.push({
      lineNo,
      text: withoutComment,
      indent: getIndent(withoutComment),
      trimmed,
    });
  }

  // Detect __all__ = [...]
  const allMatch = /__all__\s*=\s*\[([^\]]*)\]/s.exec(code);
  if (allMatch && allMatch[1]) {
    const names = Array.from(allMatch[1].matchAll(/["']([^"']+)["']/g))
      .map((m) => m[1])
      .filter((v): v is string => Boolean(v));
    if (names.length > 0) {
      explicitAll = new Set(names);
    }
  }

  interface OpenBlock {
    symbol: ParsedSymbol;
    indent: number;
    isClass: boolean;
  }

  const blockStack: OpenBlock[] = [];
  let pendingDecoratorStart: number | null = null;

  const closeBlocksAboveOrEqual = (indent: number, endLine: number): void => {
    while (blockStack.length > 0 && blockStack[blockStack.length - 1]!.indent >= indent) {
      const closed = blockStack.pop()!;
      closed.symbol.endLine = Math.max(closed.symbol.startLine, endLine);
    }
  };

  for (let i = 0; i < codeLines.length; i++) {
    const current = codeLines[i]!;
    const prevLineNo = i > 0 ? codeLines[i - 1]!.lineNo : current.lineNo;

    // Handle multi-line `from x import (\n a,\n b\n)`
    if (/^from\s+\S+\s+import\s*\(/.test(current.trimmed) && !current.trimmed.includes(")")) {
      let combined = current.trimmed;
      while (i + 1 < codeLines.length && !combined.includes(")")) {
        i += 1;
        combined += " " + codeLines[i]!.trimmed;
      }
      const multiMatch = /^from\s+(\S+)\s+import\s*\(([^)]*)\)/.exec(combined);
      if (multiMatch && multiMatch[1] && multiMatch[2] !== undefined) {
        const specifier = multiMatch[1];
        const names = parseImportedList(multiMatch[2]);
        const resolved = resolvePythonImport(normalizedFile, specifier, names, knownFiles);
        imports.push({
          specifier,
          resolvedPath: resolved,
          importedNames: names.length > 0 ? names : ["*"],
          isTypeOnly: false,
          isReExport: isInitFile,
        });
      }
      pendingDecoratorStart = null;
      continue;
    }

    // Single-line `from pkg import a, b`
    const fromImportMatch = /^from\s+(\S+)\s+import\s+(.+)$/.exec(current.trimmed);
    if (fromImportMatch && fromImportMatch[1] && fromImportMatch[2]) {
      const specifier = fromImportMatch[1];
      const names = parseImportedList(fromImportMatch[2]);

      // When doing `from . import a, b`, try resolving each module individually if needed
      if (/^\.+$/.test(specifier) && names.length > 1) {
        for (const name of names) {
          const resolved = resolvePythonImport(normalizedFile, specifier, [name], knownFiles);
          imports.push({
            specifier: `${specifier}${name}`,
            resolvedPath: resolved,
            importedNames: ["*"],
            isTypeOnly: false,
            isReExport: isInitFile,
          });
        }
      } else {
        const resolved = resolvePythonImport(normalizedFile, specifier, names, knownFiles);
        imports.push({
          specifier,
          resolvedPath: resolved,
          importedNames: names.length > 0 ? names : ["*"],
          isTypeOnly: false,
          isReExport: isInitFile,
        });
      }
      pendingDecoratorStart = null;
      continue;
    }

    // `import a, b.c as d`
    const plainImportMatch = /^import\s+(.+)$/.exec(current.trimmed);
    if (plainImportMatch && plainImportMatch[1]) {
      const modules = parseImportedList(plainImportMatch[1]);
      for (const mod of modules) {
        const resolved = resolvePythonImport(normalizedFile, mod, ["*"], knownFiles);
        imports.push({
          specifier: mod,
          resolvedPath: resolved,
          importedNames: ["*"],
          isTypeOnly: false,
          isReExport: isInitFile,
        });
      }
      pendingDecoratorStart = null;
      continue;
    }

    // Track decorators so modifying a decorator maps to the decorated symbol
    if (current.trimmed.startsWith("@")) {
      closeBlocksAboveOrEqual(current.indent, prevLineNo);
      if (pendingDecoratorStart === null) {
        pendingDecoratorStart = current.lineNo;
      }
      continue;
    }

    closeBlocksAboveOrEqual(current.indent, prevLineNo);

    // `class Foo:` or `class Foo(Base):`
    const classMatch = /^class\s+([A-Za-z_]\w*)\b/.exec(current.trimmed);
    if (classMatch && classMatch[1] && current.indent === 0) {
      const name = classMatch[1];
      const sym: ParsedSymbol = {
        name,
        kind: "class",
        startLine: pendingDecoratorStart ?? current.lineNo,
        endLine: current.lineNo,
        exported: explicitAll ? explicitAll.has(name) : !name.startsWith("_"),
      };
      symbols.push(sym);
      blockStack.push({ symbol: sym, indent: current.indent, isClass: true });
      pendingDecoratorStart = null;
      continue;
    }

    // `def foo(...)` or `async def foo(...)`
    const defMatch = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(current.trimmed);
    if (defMatch && defMatch[1]) {
      const fnName = defMatch[1];
      const enclosingClass = [...blockStack].reverse().find((b) => b.isClass);

      if (enclosingClass && current.indent > enclosingClass.indent) {
        const methodSym: ParsedSymbol = {
          name: `${enclosingClass.symbol.name}.${fnName}`,
          kind: "method",
          startLine: pendingDecoratorStart ?? current.lineNo,
          endLine: current.lineNo,
          exported: enclosingClass.symbol.exported,
        };
        symbols.push(methodSym);
        blockStack.push({ symbol: methodSym, indent: current.indent, isClass: false });
      } else if (current.indent === 0) {
        const fnSym: ParsedSymbol = {
          name: fnName,
          kind: "function",
          startLine: pendingDecoratorStart ?? current.lineNo,
          endLine: current.lineNo,
          exported: explicitAll ? explicitAll.has(fnName) : !fnName.startsWith("_"),
        };
        symbols.push(fnSym);
        blockStack.push({ symbol: fnSym, indent: current.indent, isClass: false });
      }
      pendingDecoratorStart = null;
      continue;
    }

    // Top-level variable / constant assignment (e.g. `MAX_RETRIES = 3`, `CONFIG: dict = {}`)
    if (current.indent === 0) {
      const varMatch = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=\s*/.exec(current.trimmed);
      if (varMatch && varMatch[1] && varMatch[1] !== "__all__") {
        const varName = varMatch[1];
        symbols.push({
          name: varName,
          kind: "variable",
          startLine: current.lineNo,
          endLine: current.lineNo,
          exported: explicitAll ? explicitAll.has(varName) : !varName.startsWith("_"),
        });
      }
    }

    pendingDecoratorStart = null;
  }

  // Close remaining open blocks at the last line of file
  const lastCodeLine = codeLines.length > 0 ? codeLines[codeLines.length - 1]!.lineNo : lines.length;
  closeBlocksAboveOrEqual(0, lastCodeLine);

  return {
    file: normalizedFile,
    imports,
    symbols,
  };
}
