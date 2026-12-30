import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeRepositoryImpact,
  buildReverseDependencyGraph,
  computeImpact,
  formatMarkdownReport,
  formatTerminalReport,
  matchChangedSymbols,
  parseSourceCode,
} from "../src/index.js";

describe("impact graph, symbol precision, and end-to-end git analysis", () => {
  it("filters downstream files by changed exported symbols and propagates through barrel re-exports", () => {
    const known = new Set([
      "src/core/utils.ts",
      "src/core/index.ts",
      "src/routes/billing.ts",
      "src/routes/profile.ts",
      "tests/billing.test.ts",
    ]);

    const utilsAnalysis = parseSourceCode(
      "src/core/utils.ts",
      [
        "export function calcTax(n: number) {",
        "  return n * 0.2;",
        "}",
        "export function formatName(s: string) {",
        "  return s.trim();",
        "}",
      ].join("\n"),
      known,
    );

    const barrelAnalysis = parseSourceCode(
      "src/core/index.ts",
      `export { calcTax, formatName } from "./utils.js";`,
      known,
    );

    const billingAnalysis = parseSourceCode(
      "src/routes/billing.ts",
      `import { calcTax } from "../core/index.js";\nexport const bill = () => calcTax(100);`,
      known,
    );

    const profileAnalysis = parseSourceCode(
      "src/routes/profile.ts",
      `import { formatName } from "../core/index.js";\nexport const greet = () => formatName("a");`,
      known,
    );

    const billingTestAnalysis = parseSourceCode(
      "tests/billing.test.ts",
      `import { bill } from "../src/routes/billing.js";\nvoid bill();`,
      known,
    );

    const analyses = new Map([
      [utilsAnalysis.file, utilsAnalysis],
      [barrelAnalysis.file, barrelAnalysis],
      [billingAnalysis.file, billingAnalysis],
      [profileAnalysis.file, profileAnalysis],
      [billingTestAnalysis.file, billingTestAnalysis],
    ]);

    const changedSymbols = matchChangedSymbols([2], utilsAnalysis.symbols);
    expect(changedSymbols.map((s) => s.name)).toEqual(["calcTax"]);

    const reverse = buildReverseDependencyGraph(analyses);
    const report = computeImpact(
      "main..HEAD",
      [
        {
          path: "src/core/utils.ts",
          status: "modified",
          changedLines: [2],
          changedSymbols,
        },
      ],
      reverse,
    );

    const impactedFiles = report.impactedNodes.map((n) => n.file);
    expect(impactedFiles).toContain("src/core/index.ts");
    expect(impactedFiles).toContain("src/routes/billing.ts");
    expect(impactedFiles).toContain("tests/billing.test.ts");
    // profile.ts only imports formatName, which did NOT change
    expect(impactedFiles).not.toContain("src/routes/profile.ts");
    expect(report.affectedTests).toEqual(["tests/billing.test.ts"]);
    expect(report.affectedEntrypoints).toContain("src/routes/billing.ts");

    const markdown = formatMarkdownReport(report);
    expect(markdown).toContain("```mermaid");
    expect(markdown).toContain("flowchart LR");
    expect(markdown).toContain("calcTax");

    const terminal = formatTerminalReport(report);
    expect(terminal).toContain("src/routes/billing.ts");
  });

  it("analyzes a real temporary git repository commit diff end-to-end", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "diffmap-e2e-"));
    try {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" });

      git("init", "-b", "main");
      git("config", "user.name", "Test User");
      git("config", "user.email", "test@example.com");

      mkdirSync(path.join(tmpDir, "src/auth"), { recursive: true });
      mkdirSync(path.join(tmpDir, "src/routes"), { recursive: true });
      mkdirSync(path.join(tmpDir, "tests"), { recursive: true });

      writeFileSync(
        path.join(tmpDir, "src/auth/token.ts"),
        "export function verifyToken(t: string) {\n  return t.length > 0;\n}\n",
      );
      writeFileSync(
        path.join(tmpDir, "src/routes/api.ts"),
        'import { verifyToken } from "../auth/token.js";\nexport function handle(t: string) {\n  return verifyToken(t);\n}\n',
      );
      writeFileSync(
        path.join(tmpDir, "tests/api.test.ts"),
        'import { handle } from "../src/routes/api.js";\nvoid handle("abc");\n',
      );

      git("add", "-A");
      git("commit", "-m", "initial");

      // Modify verifyToken in commit 2
      writeFileSync(
        path.join(tmpDir, "src/auth/token.ts"),
        "export function verifyToken(t: string) {\n  return t.startsWith('tok_') && t.length > 8;\n}\n",
      );
      git("add", "-A");
      git("commit", "-m", "harden token verification");

      const report = await analyzeRepositoryImpact({
        range: "HEAD~1..HEAD",
        cwd: tmpDir,
      });

      expect(report.changedFiles).toHaveLength(1);
      expect(report.changedFiles[0]?.path).toBe("src/auth/token.ts");
      expect(report.changedFiles[0]?.changedSymbols?.map((s) => s.name)).toEqual([
        "verifyToken",
      ]);
      expect(report.impactedNodes.map((n) => n.file)).toEqual([
        "src/routes/api.ts",
        "tests/api.test.ts",
      ]);
      expect(report.affectedTests).toEqual(["tests/api.test.ts"]);
      expect(report.affectedEntrypoints).toEqual(["src/routes/api.ts"]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
