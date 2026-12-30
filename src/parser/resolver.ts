import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { normalizePosixPath } from "../git/diff.js";

const RESOLVE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

const ESM_TO_SOURCE_EXT_MAP: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".js", ".jsx"],
  ".jsx": [".tsx", ".jsx"],
  ".mjs": [".mts", ".mjs"],
  ".cjs": [".cts", ".cjs"],
};

export interface PathAliasConfig {
  baseUrl?: string;
  paths: Array<{ prefix: string; suffix: string; targets: string[] }>;
}

export async function loadTsConfigPaths(repoRoot: string): Promise<PathAliasConfig> {
  const empty: PathAliasConfig = { paths: [] };
  const tsconfigPath = path.join(repoRoot, "tsconfig.json");

  try {
    const raw = await readFile(tsconfigPath, "utf8");
    const parsed = ts.parseConfigFileTextToJson(tsconfigPath, raw);
    const compilerOptions = parsed.config?.compilerOptions as
      | { baseUrl?: string; paths?: Record<string, string[]> }
      | undefined;

    if (!compilerOptions) return empty;

    const aliases: PathAliasConfig["paths"] = [];
    if (compilerOptions.paths && typeof compilerOptions.paths === "object") {
      for (const [pattern, targets] of Object.entries(compilerOptions.paths)) {
        if (!Array.isArray(targets)) continue;
        const starIndex = pattern.indexOf("*");
        if (starIndex === -1) {
          aliases.push({ prefix: pattern, suffix: "", targets });
        } else {
          aliases.push({
            prefix: pattern.slice(0, starIndex),
            suffix: pattern.slice(starIndex + 1),
            targets,
          });
        }
      }
    }

    const result: PathAliasConfig = { paths: aliases };
    if (typeof compilerOptions.baseUrl === "string") {
      result.baseUrl = compilerOptions.baseUrl;
    }
    return result;
  } catch {
    return empty;
  }
}

function tryCandidatePaths(basePath: string, knownFiles: Set<string>): string | null {
  const normalized = normalizePosixPath(basePath);
  if (knownFiles.has(normalized)) {
    return normalized;
  }

  // Handle TypeScript ESM imports written with .js/.mjs/.cjs pointing to .ts/.tsx/.mts/.cts
  const ext = path.posix.extname(normalized);
  const mappedExts = ESM_TO_SOURCE_EXT_MAP[ext];
  if (mappedExts) {
    const stem = normalized.slice(0, -ext.length);
    for (const candidateExt of mappedExts) {
      const candidate = `${stem}${candidateExt}`;
      if (knownFiles.has(candidate)) {
        return candidate;
      }
    }
  }

  // Extensionless file import (e.g. ./utils -> ./utils.ts)
  for (const candidateExt of RESOLVE_EXTENSIONS) {
    const candidate = `${normalized}${candidateExt}`;
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }

  // Directory barrel import (e.g. ./utils -> ./utils/index.ts)
  for (const candidateExt of RESOLVE_EXTENSIONS) {
    const candidate = `${normalized}/index${candidateExt}`;
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function resolveImportSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
  aliasConfig: PathAliasConfig,
): string | null {
  const cleanSpecifier = specifier.split("?")[0]?.split("#")[0] ?? specifier;

  // 1. Relative imports
  if (cleanSpecifier.startsWith(".") || cleanSpecifier.startsWith("/")) {
    const fromDir = path.posix.dirname(normalizePosixPath(fromFile));
    const joined = cleanSpecifier.startsWith("/")
      ? cleanSpecifier.slice(1)
      : path.posix.normalize(path.posix.join(fromDir, cleanSpecifier));
    return tryCandidatePaths(joined, knownFiles);
  }

  // 2. tsconfig.json paths aliases (e.g. @/utils/foo)
  const baseDir = aliasConfig.baseUrl ? normalizePosixPath(aliasConfig.baseUrl) : "";
  for (const alias of aliasConfig.paths) {
    if (
      cleanSpecifier.startsWith(alias.prefix) &&
      cleanSpecifier.endsWith(alias.suffix) &&
      cleanSpecifier.length >= alias.prefix.length + alias.suffix.length
    ) {
      const matchedWildcard = cleanSpecifier.slice(
        alias.prefix.length,
        alias.suffix.length > 0 ? -alias.suffix.length : undefined,
      );
      for (const target of alias.targets) {
        const replaced = target.includes("*") ? target.replace("*", matchedWildcard) : target;
        const candidateBase = baseDir ? path.posix.normalize(path.posix.join(baseDir, replaced)) : replaced;
        const resolved = tryCandidatePaths(candidateBase, knownFiles);
        if (resolved) return resolved;
      }
    }
  }

  // 3. baseUrl non-relative imports
  if (baseDir) {
    const candidateBase = path.posix.normalize(path.posix.join(baseDir, cleanSpecifier));
    const resolved = tryCandidatePaths(candidateBase, knownFiles);
    if (resolved) return resolved;
  }

  // External package import (node:*, npm packages)
  return null;
}
