import { Command } from "commander";
import { getChangedFiles } from "./git/diff.js";
import { computeImpact } from "./graph/impact.js";
import { formatMarkdownReport } from "./reporters/mermaid.js";
import { formatTerminalReport } from "./reporters/terminal.js";

const program = new Command();

program
  .name("diffmap")
  .description("AST-based PR blast-radius and impact analyzer")
  .version("0.1.0")
  .argument("[range]", "Git commit range to analyze", "HEAD~1..HEAD")
  .option("-f, --format <type>", "Output format (terminal | markdown | json)", "terminal")
  .option("-d, --max-depth <number>", "Maximum dependency traversal depth", "5")
  .action(async (range: string, options: { format: string; maxDepth: string }) => {
    const cwd = process.cwd();
    const changedFiles = await getChangedFiles(range, cwd);
    const maxDepth = Number.parseInt(options.maxDepth, 10) || 5;
    const report = computeImpact(range, changedFiles, new Map(), maxDepth);

    if (options.format === "json") {
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    if (options.format === "markdown") {
      console.log(formatMarkdownReport(report));
      return;
    }

    console.log(formatTerminalReport(report));
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
