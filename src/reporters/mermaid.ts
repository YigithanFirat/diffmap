import type { ImpactReport, RiskLevel } from "../types.js";

export const DIFFMAP_COMMENT_MARKER = "<!-- diffmap-report -->";

function riskEmoji(level: RiskLevel): string {
  switch (level) {
    case "critical":
      return "🔴 CRITICAL";
    case "high":
      return "🟠 HIGH";
    case "medium":
      return "🟡 MEDIUM";
    default:
      return "🟢 LOW";
  }
}

function escapeMermaidLabel(text: string): string {
  return text.replace(/"/g, "'").replace(/[[\](){}]/g, "");
}

export function buildMermaidDiagram(report: ImpactReport, maxNodes = 30): string | null {
  if (report.changedFiles.length === 0) return null;

  const nodeIds = new Map<string, string>();
  let counter = 0;

  const getId = (file: string): string => {
    let id = nodeIds.get(file);
    if (!id) {
      counter += 1;
      id = `N${counter}`;
      nodeIds.set(file, id);
    }
    return id;
  };

  const includedFiles = new Set<string>();
  const changedSet = new Set<string>();
  const testSet = new Set<string>();
  const entrypointSet = new Set<string>();

  for (const cf of report.changedFiles) {
    if (includedFiles.size >= maxNodes) break;
    includedFiles.add(cf.path);
    changedSet.add(cf.path);
    getId(cf.path);
  }

  for (const node of report.impactedNodes) {
    if (includedFiles.size >= maxNodes) break;
    includedFiles.add(node.file);
    if (node.isTest) testSet.add(node.file);
    else if (node.isEntrypoint) entrypointSet.add(node.file);
    getId(node.file);
  }

  const lines: string[] = ["```mermaid", "flowchart LR"];

  // Node definitions
  for (const file of includedFiles) {
    const id = getId(file);
    const cf = report.changedFiles.find((f) => f.path === file);
    const prioritizedSymbols = cf?.changedSymbols
      ? [
          ...cf.changedSymbols.filter((s) => s.exported),
          ...cf.changedSymbols.filter((s) => !s.exported),
        ]
      : [];
    const symHint =
      prioritizedSymbols.length > 0
        ? `<br/>${prioritizedSymbols
            .slice(0, 2)
            .map((s) => s.name)
            .join(", ")}`
        : "";
    lines.push(`  ${id}["${escapeMermaidLabel(file)}${escapeMermaidLabel(symHint)}"]`);
  }

  // Edge definitions
  for (const edge of report.edges) {
    if (!includedFiles.has(edge.from) || !includedFiles.has(edge.to)) continue;
    const fromId = getId(edge.from);
    const toId = getId(edge.to);
    const arrow = testSet.has(edge.to) ? "-.->" : "-->";
    if (edge.symbols.length > 0 && edge.symbols.length <= 2) {
      lines.push(`  ${fromId} ${arrow}|"${escapeMermaidLabel(edge.symbols.join(", "))}"| ${toId}`);
    } else {
      lines.push(`  ${fromId} ${arrow} ${toId}`);
    }
  }

  // Class styles
  lines.push("  classDef changed fill:#fee2e2,stroke:#dc2626,color:#7f1d1d,stroke-width:2px;");
  lines.push("  classDef impacted fill:#fef3c7,stroke:#d97706,color:#78350f;");
  lines.push("  classDef entrypoint fill:#ede9fe,stroke:#7c3aed,color:#4c1d95,stroke-width:2px;");
  lines.push("  classDef test fill:#dcfce7,stroke:#16a34a,color:#14532d;");

  for (const file of includedFiles) {
    const id = getId(file);
    if (changedSet.has(file)) {
      lines.push(`  class ${id} changed;`);
    } else if (testSet.has(file)) {
      lines.push(`  class ${id} test;`);
    } else if (entrypointSet.has(file)) {
      lines.push(`  class ${id} entrypoint;`);
    } else {
      lines.push(`  class ${id} impacted;`);
    }
  }

  lines.push("```");
  return lines.join("\n");
}

export function formatMarkdownReport(report: ImpactReport, maxNodes = 30): string {
  const lines: string[] = [
    DIFFMAP_COMMENT_MARKER,
    `## diffmap Impact Report (\`${report.range}\`)`,
    "",
    `**Risk:** ${riskEmoji(report.risk.level)} (\`${report.risk.score}/100\`)`,
    "",
    `| Metric | Count |`,
    `| --- | ---: |`,
    `| Changed files | ${report.changedFiles.length} |`,
    `| Impacted downstream files | ${report.impactedNodes.length} |`,
    `| Affected entrypoints | ${report.affectedEntrypoints.length} |`,
    `| Affected tests | ${report.affectedTests.length} |`,
  ];

  const diagram = buildMermaidDiagram(report, maxNodes);
  if (diagram) {
    lines.push("", "### Blast Radius Map", "", diagram);
    const totalNodes = report.changedFiles.length + report.impactedNodes.length;
    if (totalNodes > maxNodes) {
      lines.push("", `> _Graph truncated to ${maxNodes} of ${totalNodes} nodes._`);
    }
  }

  const filesWithSymbols = report.changedFiles.filter(
    (f) => f.changedSymbols && f.changedSymbols.length > 0,
  );
  if (filesWithSymbols.length > 0) {
    lines.push("", "### Changed Symbols", "", "| File | Symbols |", "| --- | --- |");
    for (const file of filesWithSymbols) {
      const syms = (file.changedSymbols ?? [])
        .map((s) => `\`${s.name}\` (${s.kind})`)
        .join(", ");
      lines.push(`| \`${file.path}\` | ${syms} |`);
    }
  }

  if (report.affectedEntrypoints.length > 0) {
    lines.push("", "### Affected Entrypoints");
    for (const entry of report.affectedEntrypoints) {
      lines.push(`- \`${entry}\``);
    }
  }

  if (report.affectedTests.length > 0) {
    lines.push("", "### Suggested Tests to Run");
    for (const testFile of report.affectedTests) {
      lines.push(`- \`${testFile}\``);
    }
  }

  if (report.risk.reasons.length > 0) {
    lines.push("", "### Risk Factors");
    for (const reason of report.risk.reasons) {
      lines.push(`- ${reason}`);
    }
  }

  lines.push("", "---", "_Generated by [diffmap](https://github.com/YigithanFirat/diffmap)_");

  return lines.join("\n");
}
