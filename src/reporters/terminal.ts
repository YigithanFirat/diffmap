import pc from "picocolors";
import type { ImpactReport } from "../types.js";

export function formatTerminalReport(report: ImpactReport): string {
  const lines: string[] = [];
  lines.push(pc.bold(pc.cyan(`diffmap — Impact Analysis (${report.range})`)));
  lines.push("");
  lines.push(`${pc.bold("Changed files:")} ${report.changedFiles.length}`);
  lines.push(`${pc.bold("Impacted files:")} ${report.impactedNodes.length}`);
  lines.push(`${pc.bold("Affected tests:")} ${report.affectedTests.length}`);

  if (report.impactedNodes.length > 0) {
    lines.push("");
    lines.push(pc.bold("Blast Radius:"));
    for (const node of report.impactedNodes) {
      const indent = "  ".repeat(node.depth);
      const badge = node.isTest ? pc.green("[test]") : pc.yellow("[impacted]");
      lines.push(`${indent}└─ ${badge} ${node.file}`);
    }
  }

  return lines.join("\n");
}
