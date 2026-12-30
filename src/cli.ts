import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import { resolveDefaultRange } from "./git/diff.js";
import {
  readGitHubActionContext,
  upsertPullRequestComment,
  writeGitHubOutputs,
  writeGitHubStepSummary,
} from "./github/action.js";
import { analyzeRepositoryImpact } from "./graph/impact.js";
import { formatHtmlReport } from "./reporters/html.js";
import { formatMarkdownReport } from "./reporters/mermaid.js";
import { formatTerminalReport } from "./reporters/terminal.js";
import type { RiskLevel } from "./types.js";

const RISK_ORDER: Record<RiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

interface CliOptions {
  format: string;
  output?: string;
  maxDepth: string;
  maxNodes: string;
  cwd?: string;
  staged?: boolean;
  working?: boolean;
  githubComment?: boolean;
  failOnRisk?: RiskLevel;
}

const program = new Command();

program
  .name("diffmap")
  .description(
    "AST-based PR blast-radius and impact analyzer for TypeScript, JavaScript, Python, Go, and Rust",
  )
  .version("0.2.0")
  .argument("[range]", "Git commit range to analyze (e.g. main..HEAD, origin/main...HEAD)")
  .option("-f, --format <type>", "Output format (terminal | markdown | html | json)", "terminal")
  .option("-o, --output <file>", "Write rendered report to a file (ideal for --format html)")
  .option("-d, --max-depth <number>", "Maximum dependency traversal depth", "5")
  .option("--max-nodes <number>", "Maximum nodes in Mermaid diagram", "30")
  .option("--cwd <path>", "Repository path to analyze")
  .option("--staged", "Analyze staged changes (git diff --cached)")
  .option("--working", "Analyze all uncommitted changes against HEAD")
  .option("--github-comment", "Post or update a PR comment when running in GitHub Actions")
  .option(
    "--fail-on-risk <level>",
    "Exit with code 2 if risk meets or exceeds level (medium | high | critical)",
  )
  .action(async (rangeArg: string | undefined, options: CliOptions) => {
    const cwd = options.cwd ?? process.cwd();
    const isGitHubAction = process.env.GITHUB_ACTIONS === "true";
    const ghCtx =
      options.githubComment || isGitHubAction ? await readGitHubActionContext() : null;

    let range: string;
    if (options.staged) {
      range = "staged";
    } else if (options.working) {
      range = "working";
    } else if (rangeArg) {
      range = rangeArg;
    } else if (ghCtx?.baseSha && ghCtx?.headSha) {
      range = `${ghCtx.baseSha}...${ghCtx.headSha}`;
    } else if (process.env.INPUT_BASE && process.env.INPUT_HEAD) {
      range = `${process.env.INPUT_BASE}...${process.env.INPUT_HEAD}`;
    } else {
      range = await resolveDefaultRange(cwd);
    }

    const format = process.env.INPUT_FORMAT || options.format;
    const maxDepth =
      Number.parseInt(process.env.INPUT_MAX_DEPTH || options.maxDepth, 10) || 5;
    const maxNodes =
      Number.parseInt(process.env.INPUT_MAX_NODES || options.maxNodes, 10) || 30;
    const failOnRisk = (process.env.INPUT_FAIL_ON_RISK || options.failOnRisk) as
      | RiskLevel
      | undefined;

    const report = await analyzeRepositoryImpact({ range, cwd, maxDepth });
    const markdown = formatMarkdownReport(report, maxNodes);

    let rendered: string;
    if (format === "json") {
      rendered = JSON.stringify(report, null, 2);
    } else if (format === "markdown") {
      rendered = markdown;
    } else if (format === "html") {
      rendered = formatHtmlReport(report);
    } else {
      rendered = formatTerminalReport(report);
    }

    if (options.output) {
      const outPath = path.resolve(cwd, options.output);
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(outPath, rendered, "utf8");
      console.error(`diffmap: wrote ${format} report to ${outPath}`);
    } else {
      console.log(rendered);
    }

    if (isGitHubAction || options.githubComment) {
      await writeGitHubOutputs(report, markdown);
      await writeGitHubStepSummary(markdown);
    }

    if (ghCtx && (options.githubComment || isGitHubAction)) {
      const result = await upsertPullRequestComment(ghCtx, markdown);
      if (result.action === "skipped") {
        console.error(`diffmap: skipped PR comment (${result.reason ?? "unknown reason"})`);
      } else {
        console.error(`diffmap: ${result.action} PR comment at ${result.url}`);
      }
    }

    if (failOnRisk && failOnRisk in RISK_ORDER) {
      if (RISK_ORDER[report.risk.level] >= RISK_ORDER[failOnRisk]) {
        console.error(
          `diffmap: risk level "${report.risk.level}" meets/exceeds threshold "${failOnRisk}"`,
        );
        process.exit(2);
      }
    }
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
