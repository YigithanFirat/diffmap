import { readFile } from "node:fs/promises";
import path from "node:path";
import { normalizePosixPath } from "../git/diff.js";
import type { FileAnalysis, ImportReference, ParsedSymbol } from "../types.js";

export async function loadRustCrateName(repoRoot: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(repoRoot, "Cargo.toml"), "utf8");
    const pkgSection = /\[package\]([\s\S]*?)(?:\n\[|$)/.exec(raw);
    if (!pkgSection || !pkgSection[1]) return null;
    const nameMatch = /^\s*name\s*=\s*"([^"]+)"/m.exec(pkgSection[1]);
    return nameMatch && nameMatch[1] ? nameMatch[1].replace(/-/g, "_") : null;
  } catch {
    return null;
  }
}

function stripRustCommentsAndCountBraces(
  code: string,
): Array<{ lineNo: number; text: string; openBraces: number; closeBraces: number }> {
  const rawLines = code.split(/\r?\n/);
  const result: Array<{ lineNo: number; text: string; openBraces: number; closeBraces: number }> = [];
  let blockCommentDepth = 0;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx] ?? "";
    let cleaned = "";
    let inString = false;
    let escaped = false;
    let openBraces = 0;
    let closeBraces = 0;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!;
      const next = raw[i + 1];

      if (blockCommentDepth > 0) {
        if (ch === "/" && next === "*") {
          blockCommentDepth += 1;
          i += 1;
        } else if (ch === "*" && next === "/") {
          blockCommentDepth -= 1;
          i += 1;
        }
        continue;
      }

      if (inString) {
        cleaned += ch;
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (ch === '"') inString = false;
        continue;
      }

      if (ch === "/" && next === "/") {
        break;
      }
      if (ch === "/" && next === "*") {
        blockCommentDepth += 1;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inString = true;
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

function getModuleDir(file: string): string {
  const normalized = normalizePosixPath(file);
  const base = path.posix.basename(normalized);
  const dir = path.posix.dirname(normalized);
  if (base === "mod.rs" || base === "lib.rs" || base === "main.rs") {
    return dir === "." ? "" : dir;
  }
  const stem = base.replace(/\.rs$/, "");
  return dir === "." ? stem : `${dir}/${stem}`;
}

function tryRustModulePath(baseDir: string, segments: string[], knownFiles: Set<string>): string | null {
  const rel = segments.join("/");
  const full = baseDir ? (rel ? `${baseDir}/${rel}` : baseDir) : rel;
  const candidates = [
    `${full}.rs`,
    `${full}/mod.rs`,
  ];
  for (const candidate of candidates) {
    const clean = normalizePosixPath(candidate);
    if (knownFiles.has(clean)) return clean;
  }
  return null;
}

function expandRustUseTree(rawUse: string): Array<{ pathSegments: string[]; symbols: string[] }> {
  const cleaned = rawUse.trim().replace(/;$/, "").trim();

  // Grouped use: `crate::auth::token::{verify_token, Token as T}`
  const braceMatch = /^([^{}]+)::\{([^}]+)\}$/.exec(cleaned);
  if (braceMatch && braceMatch[1] && braceMatch[2]) {
    const prefix = braceMatch[1].split("::").map((s) => s.trim()).filter(Boolean);
    const items = braceMatch[2]
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const directSymbols: string[] = [];
    const results: Array<{ pathSegments: string[]; symbols: string[] }> = [];

    for (const item of items) {
      const noAlias = (item.split(/\s+as\s+/)[0] ?? item).trim();
      if (noAlias === "self") {
        directSymbols.push("*");
      } else if (noAlias.includes("::")) {
        const subParts = noAlias.split("::").map((s) => s.trim()).filter(Boolean);
        const last = subParts.pop();
        results.push({
          pathSegments: [...prefix, ...subParts],
          symbols: last ? [last] : ["*"],
        });
      } else {
        directSymbols.push(noAlias);
      }
    }

    if (directSymbols.length > 0) {
      results.unshift({ pathSegments: prefix, symbols: directSymbols });
    }
    return results;
  }

  // Simple use: `crate::auth::token::verify_token as vt`
  const noAlias = (cleaned.split(/\s+as\s+/)[0] ?? cleaned).trim();
  const parts = noAlias.split("::").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return [];

  const last = parts[parts.length - 1]!;
  return [{ pathSegments: parts.slice(0, -1), symbols: [last] }];
}

export function resolveRustUse(
  fromFile: string,
  pathSegments: string[],
  symbols: string[],
  knownFiles: Set<string>,
  rustCrateName: string | null,
): { resolvedPath: string | null; symbols: string[] } {
  if (pathSegments.length === 0) return { resolvedPath: null, symbols };

  const root = pathSegments[0]!;
  let baseDir = "";
  let rest = pathSegments.slice(1);

  if (root === "crate") {
    baseDir = "src";
  } else if (root === "self") {
    baseDir = getModuleDir(fromFile);
  } else if (root === "super") {
    const curDir = path.posix.dirname(normalizePosixPath(fromFile));
    baseDir = curDir.includes("/") ? path.posix.dirname(curDir) : "";
  } else if (rustCrateName && root === rustCrateName) {
    baseDir = "src";
  } else {
    // External crate (std, serde, tokio, etc.)
    return { resolvedPath: null, symbols };
  }

  // Try resolving module directly from `rest` (e.g. `crate::auth::token` + symbol `verify_token`)
  if (rest.length > 0) {
    const direct = tryRustModulePath(baseDir, rest, knownFiles);
    if (direct) return { resolvedPath: direct, symbols };
  }

  // Try when the symbol itself is a module (e.g. `use crate::auth::token;` -> `src/auth/token.rs`)
  if (symbols.length === 1 && symbols[0] && symbols[0] !== "*") {
    const asModule = tryRustModulePath(baseDir, [...rest, symbols[0]], knownFiles);
    if (asModule) return { resolvedPath: asModule, symbols: ["*"] };
  }

  // Walk up to nearest parent module / lib.rs (handles re-exports from `mod.rs` or `lib.rs`)
  for (let len = rest.length - 1; len >= 1; len--) {
    const parent = tryRustModulePath(baseDir, rest.slice(0, len), knownFiles);
    if (parent) return { resolvedPath: parent, symbols };
  }

  const libFile = normalizePosixPath(`${baseDir}/lib.rs`);
  if (knownFiles.has(libFile) && libFile !== normalizePosixPath(fromFile)) {
    return { resolvedPath: libFile, symbols };
  }

  return { resolvedPath: null, symbols };
}

export function parseRustSourceCode(
  file: string,
  code: string,
  knownFiles: Set<string> = new Set(),
  rustCrateName: string | null = null,
): FileAnalysis {
  const normalizedFile = normalizePosixPath(file);
  const lines = stripRustCommentsAndCountBraces(code);

  const symbols: ParsedSymbol[] = [];
  const imports: ImportReference[] = [];

  let braceDepth = 0;
  let activeSymbol: { sym: ParsedSymbol; targetDepth: number } | null = null;
  let activeImpl: { typeName: string; targetDepth: number } | null = null;
  let pendingUse: { isReExport: boolean; buffer: string } | null = null;

  for (const line of lines) {
    const trimmed = line.text.trim();
    const depthBefore = braceDepth;
    braceDepth = Math.max(0, braceDepth + line.openBraces - line.closeBraces);

    if (activeSymbol && braceDepth <= activeSymbol.targetDepth && line.closeBraces > 0) {
      activeSymbol.sym.endLine = line.lineNo;
      activeSymbol = null;
    }
    if (activeImpl && braceDepth <= activeImpl.targetDepth && line.closeBraces > 0) {
      activeImpl = null;
    }

    if (!trimmed) continue;

    // Multi-line `use ...;`
    if (pendingUse) {
      pendingUse.buffer += " " + trimmed;
      if (trimmed.includes(";")) {
        const expanded = expandRustUseTree(pendingUse.buffer);
        for (const entry of expanded) {
          const { resolvedPath, symbols: syms } = resolveRustUse(
            normalizedFile,
            entry.pathSegments,
            entry.symbols,
            knownFiles,
            rustCrateName,
          );
          imports.push({
            specifier: entry.pathSegments.join("::"),
            resolvedPath,
            importedNames: syms,
            isTypeOnly: false,
            isReExport: pendingUse.isReExport,
          });
        }
        pendingUse = null;
      }
      continue;
    }

    // `use` / `pub use` statements
    const useMatch = /^(pub(?:\([^)]*\))?\s+)?use\s+(.+)$/.exec(trimmed);
    if (useMatch && useMatch[2]) {
      const isReExport = Boolean(useMatch[1]);
      const rest = useMatch[2];
      if (!rest.includes(";")) {
        pendingUse = { isReExport, buffer: rest };
        continue;
      }
      const expanded = expandRustUseTree(rest);
      for (const entry of expanded) {
        const { resolvedPath, symbols: syms } = resolveRustUse(
          normalizedFile,
          entry.pathSegments,
          entry.symbols,
          knownFiles,
          rustCrateName,
        );
        imports.push({
          specifier: entry.pathSegments.join("::"),
          resolvedPath,
          importedNames: syms,
          isTypeOnly: false,
          isReExport,
        });
      }
      continue;
    }

    // `mod foo;` / `pub mod foo;` external module declarations
    const modMatch = /^(pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)\s*;/.exec(trimmed);
    if (modMatch && modMatch[2]) {
      const isReExport = Boolean(modMatch[1]);
      const modName = modMatch[2];
      const modDir = getModuleDir(normalizedFile);
      const resolved = tryRustModulePath(modDir, [modName], knownFiles);
      imports.push({
        specifier: `mod ${modName}`,
        resolvedPath: resolved,
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport,
      });
      continue;
    }

    // Method inside `impl TypeName { ... }`
    if (activeImpl && depthBefore === activeImpl.targetDepth + 1) {
      const fnMatch =
        /^(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?fn\s+([A-Za-z_]\w*)\b/.exec(
          trimmed,
        );
      if (fnMatch && fnMatch[2]) {
        const sym: ParsedSymbol = {
          name: `${activeImpl.typeName}.${fnMatch[2]}`,
          kind: "method",
          startLine: line.lineNo,
          endLine: line.lineNo,
          exported: Boolean(fnMatch[1]),
        };
        symbols.push(sym);
        if (braceDepth > depthBefore) {
          activeSymbol = { sym, targetDepth: depthBefore };
        }
      }
      continue;
    }

    if (depthBefore > 0) continue;

    // `impl TypeName` or `impl Trait for TypeName`
    const implMatch =
      /^impl(?:<[^>]*>)?\s+(?:[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*(?:<[^>]*>)?\s+for\s+)?([A-Za-z_]\w*)\b/.exec(
        trimmed,
      );
    if (implMatch && implMatch[1] && braceDepth > depthBefore) {
      activeImpl = { typeName: implMatch[1], targetDepth: depthBefore };
      continue;
    }

    // Top-level function
    const fnMatch =
      /^(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?fn\s+([A-Za-z_]\w*)\b/.exec(
        trimmed,
      );
    if (fnMatch && fnMatch[2]) {
      const sym: ParsedSymbol = {
        name: fnMatch[2],
        kind: "function",
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: Boolean(fnMatch[1]),
      };
      symbols.push(sym);
      if (braceDepth > depthBefore) {
        activeSymbol = { sym, targetDepth: depthBefore };
      }
      continue;
    }

    // Struct / Enum / Trait / Type / Const / Static
    const itemMatch =
      /^(pub(?:\([^)]*\))?\s+)?(struct|enum|trait|type|const|static)\s+([A-Za-z_]\w*)\b/.exec(
        trimmed,
      );
    if (itemMatch && itemMatch[2] && itemMatch[3]) {
      const rawKind = itemMatch[2];
      const kind =
        rawKind === "struct"
          ? "class"
          : rawKind === "enum"
            ? "enum"
            : rawKind === "trait"
              ? "interface"
              : rawKind === "type"
                ? "type"
                : "variable";
      const sym: ParsedSymbol = {
        name: itemMatch[3],
        kind,
        startLine: line.lineNo,
        endLine: line.lineNo,
        exported: Boolean(itemMatch[1]),
      };
      symbols.push(sym);
      if (braceDepth > depthBefore) {
        activeSymbol = { sym, targetDepth: depthBefore };
      }
    }
  }

  return {
    file: normalizedFile,
    imports,
    symbols,
  };
}
