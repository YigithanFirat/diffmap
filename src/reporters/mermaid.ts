import type { ImpactReport } from "../types.js";

export function formatMarkdownReport(report: ImpactReport): string {
  const lines: string[] = [
    `## diffmap Impact Report (\`${report.range}\`)`,
    "",
    `| Metric | Count |`,
    `| --- | ---: |`,
    `| Changed files | ${report.changedFiles.length} |`,
    `| Impacted files | ${report.impactedNodes.length} |`,
    `| Affected tests | ${report.affectedTests.length} |`,
  ];

  if (report.affectedTests.length > 0) {
    lines.push("", "### Affected Tests");
    for (const testFile of report.affectedTests) {
      lines.push(`- \`${testFile}\``);
    }
  }

  return lines.join("\n");
}
