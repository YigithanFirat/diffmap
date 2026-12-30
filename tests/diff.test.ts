import { describe, expect, it } from "vitest";
import {
  parseGitRange,
  parseNameStatusOutput,
  parseUnifiedDiffHunks,
} from "../src/index.js";

describe("git diff parsing", () => {
  it("parses two-dot, three-dot, and special ranges", () => {
    expect(parseGitRange("main..HEAD")).toEqual({ base: "main", head: "HEAD" });
    expect(parseGitRange("origin/main...HEAD")).toEqual({
      base: "origin/main",
      head: "HEAD",
    });
    expect(parseGitRange("--staged")).toEqual({ base: "HEAD", head: "INDEX" });
    expect(parseGitRange("working")).toEqual({ base: "HEAD", head: "WORKTREE" });
  });

  it("parses git diff --name-status including renames", () => {
    const raw = [
      "M\tsrc/auth/token.ts",
      "A\tsrc/routes/health.ts",
      "D\tsrc/legacy.ts",
      "R100\tsrc/old.ts\tsrc/new.ts",
    ].join("\n");

    const map = parseNameStatusOutput(raw);
    expect(map.get("src/auth/token.ts")).toEqual({ status: "modified" });
    expect(map.get("src/routes/health.ts")).toEqual({ status: "added" });
    expect(map.get("src/legacy.ts")).toEqual({ status: "deleted" });
    expect(map.get("src/new.ts")).toEqual({
      status: "renamed",
      previousPath: "src/old.ts",
    });
  });

  it("extracts changed line numbers from unified=0 hunks", () => {
    const diff = [
      "diff --git a/src/math.ts b/src/math.ts",
      "--- a/src/math.ts",
      "+++ b/src/math.ts",
      "@@ -4,1 +4,3 @@ export function add(a: number, b: number) {",
      "+  const sum = a + b;",
      "+  return sum;",
      "@@ -15,2 +17,0 @@ export function unused() {",
      "-  return 1;",
    ].join("\n");

    const hunks = parseUnifiedDiffHunks(diff);
    expect(hunks.get("src/math.ts")).toEqual([4, 5, 6, 17]);
  });
});
