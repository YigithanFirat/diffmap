import type { ChangedFile } from "../types.js";

/**
 * Placeholder for git diff hunk parsing.
 * Will execute `git diff --unified=0 <range>` and extract changed files and line numbers.
 */
export function parseGitRange(range: string): { base: string; head: string } {
  const parts = range.split("..");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { base: parts[0], head: parts[1] };
  }
  return { base: range || "HEAD~1", head: "HEAD" };
}

export async function getChangedFiles(_range: string, _cwd: string): Promise<ChangedFile[]> {
  return [];
}
