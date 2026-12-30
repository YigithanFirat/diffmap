import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { ChangedFile, FileChangeStatus } from "../types.js";

const execFileAsync = promisify(execFile);

export const SUPPORTED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
]);

const DEFAULT_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "out",
]);

export function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isSupportedSourceFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext) && !filePath.endsWith(".d.ts");
}

export function parseGitRange(range: string): { base: string; head: string } {
  const trimmed = range.trim();
  if (trimmed === "--staged" || trimmed === "staged") {
    return { base: "HEAD", head: "INDEX" };
  }
  if (trimmed === "--working" || trimmed === "working") {
    return { base: "HEAD", head: "WORKTREE" };
  }

  const triple = trimmed.split("...");
  if (triple.length === 2 && triple[0] && triple[1]) {
    return { base: triple[0], head: triple[1] };
  }

  const double = trimmed.split("..");
  if (double.length === 2 && double[0] && double[1]) {
    return { base: double[0], head: double[1] };
  }

  return { base: trimmed || "HEAD~1", head: "HEAD" };
}

async function runGit(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 50 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

export async function getRepoRoot(cwd: string): Promise<string> {
  try {
    const root = (await runGit(["rev-parse", "--show-toplevel"], cwd)).trim();
    return root ? path.resolve(root) : path.resolve(cwd);
  } catch {
    return path.resolve(cwd);
  }
}

export async function resolveDefaultRange(cwd: string): Promise<string> {
  const candidates = ["origin/main...HEAD", "main...HEAD", "origin/master...HEAD", "master...HEAD"];
  for (const candidate of candidates) {
    const base = candidate.split("...")[0]!;
    try {
      await runGit(["rev-parse", "--verify", "--quiet", base], cwd);
      const mergeBase = (await runGit(["merge-base", base, "HEAD"], cwd)).trim();
      const head = (await runGit(["rev-parse", "HEAD"], cwd)).trim();
      if (mergeBase && mergeBase !== head) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }

  try {
    await runGit(["rev-parse", "--verify", "--quiet", "HEAD~1"], cwd);
    return "HEAD~1..HEAD";
  } catch {
    return "working";
  }
}

function mapStatusCode(code: string): FileChangeStatus {
  const first = code.charAt(0).toUpperCase();
  if (first === "A") return "added";
  if (first === "D") return "deleted";
  if (first === "R" || first === "C") return "renamed";
  return "modified";
}

export function parseNameStatusOutput(output: string): Map<string, { status: FileChangeStatus; previousPath?: string }> {
  const result = new Map<string, { status: FileChangeStatus; previousPath?: string }>();

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split("\t");
    const statusCode = parts[0];
    if (!statusCode) continue;

    const status = mapStatusCode(statusCode);
    if (status === "renamed" && parts.length >= 3 && parts[1] && parts[2]) {
      result.set(normalizePosixPath(parts[2]), {
        status,
        previousPath: normalizePosixPath(parts[1]),
      });
    } else if (parts[1]) {
      result.set(normalizePosixPath(parts[1]), { status });
    }
  }

  return result;
}

export function parseUnifiedDiffHunks(diffOutput: string): Map<string, number[]> {
  const fileLines = new Map<string, Set<number>>();
  let currentFile: string | null = null;

  for (const rawLine of diffOutput.split(/\r?\n/)) {
    if (rawLine.startsWith("+++ ")) {
      const target = rawLine.slice(4).trim();
      if (target === "/dev/null") {
        currentFile = null;
      } else {
        const cleaned = target.startsWith("b/") ? target.slice(2) : target;
        currentFile = normalizePosixPath(cleaned.replace(/^"|"$/g, ""));
        if (!fileLines.has(currentFile)) {
          fileLines.set(currentFile, new Set());
        }
      }
      continue;
    }

    if (currentFile && rawLine.startsWith("@@ ")) {
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(rawLine);
      if (!match || !match[1]) continue;

      const start = Number.parseInt(match[1], 10);
      const count = match[2] !== undefined ? Number.parseInt(match[2], 10) : 1;
      const lines = fileLines.get(currentFile)!;

      if (count === 0) {
        // Pure deletion hunk: mark anchor line so enclosing symbol is still detected
        lines.add(Math.max(1, start));
      } else {
        for (let line = start; line < start + count; line++) {
          lines.add(line);
        }
      }
    }
  }

  const out = new Map<string, number[]>();
  for (const [file, lines] of fileLines) {
    out.set(
      file,
      Array.from(lines).sort((a, b) => a - b),
    );
  }
  return out;
}

function buildDiffArgs(range: string, extraArgs: string[]): string[] {
  const trimmed = range.trim();
  if (trimmed === "--staged" || trimmed === "staged") {
    return ["diff", "--cached", ...extraArgs];
  }
  if (trimmed === "--working" || trimmed === "working") {
    return ["diff", "HEAD", ...extraArgs];
  }
  return ["diff", ...extraArgs, trimmed];
}

export async function getChangedFiles(range: string, cwd: string): Promise<ChangedFile[]> {
  const repoRoot = await getRepoRoot(cwd);

  const [nameStatusOutput, diffOutput] = await Promise.all([
    runGit(buildDiffArgs(range, ["--name-status", "--find-renames", "--no-renames=false"]), repoRoot).catch(() =>
      runGit(buildDiffArgs(range, ["--name-status", "-M"]), repoRoot),
    ),
    runGit(buildDiffArgs(range, ["--unified=0", "--no-color", "-M"]), repoRoot),
  ]);

  const statusMap = parseNameStatusOutput(nameStatusOutput);
  const hunkMap = parseUnifiedDiffHunks(diffOutput);

  const allPaths = new Set<string>([...statusMap.keys(), ...hunkMap.keys()]);
  const changedFiles: ChangedFile[] = [];

  for (const filePath of Array.from(allPaths).sort()) {
    const meta = statusMap.get(filePath);
    const changedLines = hunkMap.get(filePath) ?? [];
    const entry: ChangedFile = {
      path: filePath,
      status: meta?.status ?? "modified",
      changedLines,
    };
    if (meta?.previousPath) {
      entry.previousPath = meta.previousPath;
    }
    changedFiles.push(entry);
  }

  return changedFiles;
}

async function walkDirectory(dir: string, root: string, results: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
      await walkDirectory(path.join(dir, entry.name), root, results);
    } else if (entry.isFile()) {
      const rel = normalizePosixPath(path.relative(root, path.join(dir, entry.name)));
      if (isSupportedSourceFile(rel)) {
        results.push(rel);
      }
    }
  }
}

export async function listSourceFiles(cwd: string): Promise<string[]> {
  const root = await getRepoRoot(cwd);

  try {
    const stdout = await runGit(["ls-files", "--cached", "--others", "--exclude-standard"], root);
    const files = stdout
      .split(/\r?\n/)
      .map((line) => normalizePosixPath(line.trim()))
      .filter((line) => line.length > 0 && isSupportedSourceFile(line));

    if (files.length > 0) {
      return Array.from(new Set(files)).sort();
    }
  } catch {
    // Fall back to filesystem walk when outside a git repo
  }

  const walked: string[] = [];
  await walkDirectory(root, root, walked);
  return walked.sort();
}
