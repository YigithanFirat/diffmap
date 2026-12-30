import pc from "picocolors";
import type { ImpactReport, RiskLevel } from "../types.js";

function formatRiskBadge(level: RiskLevel, score: number): string {
  const label = ` ${level.toUpperCase()} (${score}/100) `;
  switch (level) {
    case "critical":
      return pc.bgRed(pc.white(pc.bold(label)));
    case "high":
      return pc.red(pc.bold(label.trim()));
    case "medium":
      return pc.yellow(pc.bold(label.trim()));
    default:
      return pc.green(pc.bold(label.trim()));
  }
}

export function formatTerminalReport(report: ImpactReport): string {
  const lines: string[] = [];

  lines.push(pc.bold(pc.cyan(`diffmap — Impact Analysis (${report.range})`)));
  lines.push(`${pc.bold("Risk:")} ${formatRiskBadge(report.risk.level, report.risk.score)}`);
  lines.push("");

  lines.push(
    `${pc.bold("Changed:")} ${report.changedFiles.length}   ` +
      `${pc.bold("Impacted:")} ${report.impactedNodes.length}   ` +
      `${pc.bold("Entrypoints:")} ${report.affectedEntrypoints.length}   ` +
      `${pc.bold("Tests:")} ${report.affectedTests.length}`,
  );

  if (report.changedFiles.length > 0) {
    lines.push("");
    lines.push(pc.bold("Changed Files & Symbols:"));
    for (const file of report.changedFiles) {
      const statusTag =
        file.status === "added"
          ? pc.green("[A]")
          : file.status === "deleted"
            ? pc.red("[D]")
            : file.status === "renamed"
              ? pc.magenta("[R]")
              : pc.yellow("[M]");
      lines.push(`  ${statusTag} ${pc.bold(file.path)}`);

      const symbols = file.changedSymbols ?? [];
      if (symbols.length > 0) {
        const rendered = symbols
          .slice(0, 8)
          .map((s) => `${s.exported ? pc.cyan(s.name) : pc.dim(s.name)} ${pc.dim(`(${s.kind})`)}`)
          .join(", ");
        const suffix = symbols.length > 8 ? pc.dim(` +${symbols.length - 8} more`) : "";
        lines.push(`      ${pc.dim("symbols:")} ${rendered}${suffix}`);
      }
    }
  } else {
    lines.push("");
    lines.push(pc.dim("No changed files detected for this git range."));
  }

  if (report.impactedNodes.length > 0) {
    lines.push("");
    lines.push(pc.bold("Blast Radius:"));
    for (const node of report.impactedNodes) {
      const indent = "  ".repeat(node.depth);
      const badge = node.isTest
        ? pc.green("[test]")
        : node.isEntrypoint
          ? pc.magenta("[entrypoint]")
          : pc.yellow("[impacted]");
      const symbolsHint =
        node.matchedSymbols.length > 0
          ? pc.dim(` ← ${node.matchedSymbols.slice(0, 4).join(", ")}`)
          : "";
      lines.push(`${indent}└─ ${badge} ${node.file}${symbolsHint}`);
    }
  }

  if (report.affectedTests.length > 0) {
    lines.push("");
    lines.push(pc.bold("Affected Tests:"));
    for (const testFile of report.affectedTests) {
      lines.push(`  ${pc.green("✓")} ${testFile}`);
    }
  }

  if (report.risk.reasons.length > 0) {
    lines.push("");
    lines.push(pc.bold("Risk Factors:"));
    for (const reason of report.risk.reasons) {
      lines.push(`  ${pc.dim("•")} ${reason}`);
    }
  }

  return lines.join("\n");
}
