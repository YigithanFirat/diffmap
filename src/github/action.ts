import { appendFile, readFile } from "node:fs/promises";
import { DIFFMAP_COMMENT_MARKER } from "../reporters/mermaid.js";
import type { ImpactReport } from "../types.js";

interface PullRequestEventPayload {
  pull_request?: {
    number?: number;
    base?: { sha?: string };
    head?: { sha?: string };
  };
  repository?: {
    full_name?: string;
  };
}

export interface GitHubActionContext {
  repository: string;
  prNumber: number;
  baseSha?: string;
  headSha?: string;
  token: string;
}

export interface UpsertCommentResult {
  action: "created" | "updated" | "skipped";
  url?: string;
  reason?: string;
}

export async function readGitHubActionContext(
  env: NodeJS.ProcessEnv = process.env,
): Promise<GitHubActionContext | null> {
  const token = env.GITHUB_TOKEN || env.INPUT_TOKEN;
  const eventPath = env.GITHUB_EVENT_PATH;
  if (!token || !eventPath) return null;

  try {
    const raw = await readFile(eventPath, "utf8");
    const payload = JSON.parse(raw) as PullRequestEventPayload;
    const prNumber = payload.pull_request?.number;
    const repository = env.GITHUB_REPOSITORY || payload.repository?.full_name;
    if (!prNumber || !repository) return null;

    const ctx: GitHubActionContext = { repository, prNumber, token };
    if (payload.pull_request?.base?.sha) ctx.baseSha = payload.pull_request.base.sha;
    if (payload.pull_request?.head?.sha) ctx.headSha = payload.pull_request.head.sha;
    return ctx;
  } catch {
    return null;
  }
}

export async function upsertPullRequestComment(
  ctx: GitHubActionContext,
  body: string,
  fetchImpl: typeof fetch = fetch,
): Promise<UpsertCommentResult> {
  const apiBase = `https://api.github.com/repos/${ctx.repository}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${ctx.token}`,
    "User-Agent": "diffmap",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  // Search for an existing diffmap comment to update in-place
  const listRes = await fetchImpl(
    `${apiBase}/issues/${ctx.prNumber}/comments?per_page=100`,
    { headers },
  );
  if (listRes.status === 403) {
    return {
      action: "skipped",
      reason: "Insufficient permissions to read/write PR comments (common on fork PRs).",
    };
  }
  if (!listRes.ok) {
    throw new Error(`Failed to list PR comments (${listRes.status}): ${await listRes.text()}`);
  }

  const comments = (await listRes.json()) as Array<{ id: number; body?: string }>;
  const existing = comments.find((c) => c.body?.includes(DIFFMAP_COMMENT_MARKER));

  if (existing) {
    const patchRes = await fetchImpl(`${apiBase}/issues/comments/${existing.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body }),
    });
    if (patchRes.status === 403) {
      return {
        action: "skipped",
        reason: "Insufficient permissions to update PR comment (check pull-requests: write).",
      };
    }
    if (!patchRes.ok) {
      throw new Error(`Failed to update PR comment (${patchRes.status}): ${await patchRes.text()}`);
    }
    const updated = (await patchRes.json()) as { html_url: string };
    return { action: "updated", url: updated.html_url };
  }

  const createRes = await fetchImpl(`${apiBase}/issues/${ctx.prNumber}/comments`, {
    method: "POST",
    headers,
    body: JSON.stringify({ body }),
  });
  if (createRes.status === 403) {
    return {
      action: "skipped",
      reason: "Insufficient permissions to create PR comment (check pull-requests: write).",
    };
  }
  if (!createRes.ok) {
    throw new Error(`Failed to create PR comment (${createRes.status}): ${await createRes.text()}`);
  }
  const created = (await createRes.json()) as { html_url: string };
  return { action: "created", url: created.html_url };
}

export async function writeGitHubStepSummary(
  markdown: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!env.GITHUB_STEP_SUMMARY) return;
  await appendFile(env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf8");
}

function formatOutputLine(key: string, value: string): string {
  if (value.includes("\n")) {
    const delimiter = `DIFFMAP_EOF_${Date.now()}`;
    return `${key}<<${delimiter}\n${value}\n${delimiter}\n`;
  }
  return `${key}=${value}\n`;
}

export async function writeGitHubOutputs(
  report: ImpactReport,
  markdown: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!env.GITHUB_OUTPUT) return;

  const payload = [
    formatOutputLine("risk_level", report.risk.level),
    formatOutputLine("risk_score", String(report.risk.score)),
    formatOutputLine("changed_files", String(report.changedFiles.length)),
    formatOutputLine("impacted_files", String(report.impactedNodes.length)),
    formatOutputLine("affected_tests", report.affectedTests.join(" ")),
    formatOutputLine("affected_tests_json", JSON.stringify(report.affectedTests)),
    formatOutputLine("report", markdown),
  ].join("");

  await appendFile(env.GITHUB_OUTPUT, payload, "utf8");
}
