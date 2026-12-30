import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  DIFFMAP_COMMENT_MARKER,
  readGitHubActionContext,
  upsertPullRequestComment,
  writeGitHubOutputs,
  writeGitHubStepSummary,
  type ImpactReport,
} from "../src/index.js";

const SAMPLE_REPORT: ImpactReport = {
  range: "base...head",
  changedFiles: [{ path: "src/a.ts", status: "modified", changedLines: [1] }],
  impactedNodes: [
    {
      file: "tests/a.test.ts",
      depth: 1,
      isTest: true,
      isEntrypoint: false,
      via: ["src/a.ts"],
      matchedSymbols: ["fn"],
    },
  ],
  edges: [{ from: "src/a.ts", to: "tests/a.test.ts", symbols: ["fn"] }],
  affectedTests: ["tests/a.test.ts"],
  affectedEntrypoints: [],
  risk: { level: "low", score: 5, reasons: ["Localized change"] },
};

describe("GitHub Action integration", () => {
  it("reads PR metadata from GITHUB_EVENT_PATH and writes outputs and step summary", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "diffmap-action-"));
    try {
      const eventPath = path.join(tmpDir, "event.json");
      const outputPath = path.join(tmpDir, "github_output.txt");
      const summaryPath = path.join(tmpDir, "summary.md");

      writeFileSync(
        eventPath,
        JSON.stringify({
          pull_request: {
            number: 42,
            base: { sha: "abc111" },
            head: { sha: "def222" },
          },
          repository: { full_name: "YigithanFirat/diffmap" },
        }),
      );

      const env: NodeJS.ProcessEnv = {
        GITHUB_TOKEN: "ghs_test_token",
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_REPOSITORY: "YigithanFirat/diffmap",
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
      };

      const ctx = await readGitHubActionContext(env);
      expect(ctx).toEqual({
        repository: "YigithanFirat/diffmap",
        prNumber: 42,
        baseSha: "abc111",
        headSha: "def222",
        token: "ghs_test_token",
      });

      const markdown = `${DIFFMAP_COMMENT_MARKER}\n## Report`;
      await writeGitHubOutputs(SAMPLE_REPORT, markdown, env);
      await writeGitHubStepSummary(markdown, env);

      const outputContent = readFileSync(outputPath, "utf8");
      expect(outputContent).toContain("risk_level=low");
      expect(outputContent).toContain("risk_score=5");
      expect(outputContent).toContain("affected_tests=tests/a.test.ts");
      expect(outputContent).toContain('affected_tests_json=["tests/a.test.ts"]');

      const summaryContent = readFileSync(summaryPath, "utf8");
      expect(summaryContent).toContain(DIFFMAP_COMMENT_MARKER);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("creates a new PR comment when none exists", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ html_url: "https://github.com/o/r/pull/1#issuecomment-100" }),
          { status: 201 },
        ),
      );

    const res = await upsertPullRequestComment(
      { repository: "o/r", prNumber: 1, token: "tok" },
      `${DIFFMAP_COMMENT_MARKER}\nhello`,
      mockFetch,
    );

    expect(res).toEqual({
      action: "created",
      url: "https://github.com/o/r/pull/1#issuecomment-100",
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1]?.[1]?.method).toBe("POST");
  });

  it("updates an existing diffmap comment in-place via PATCH", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 10, body: "unrelated comment" },
            { id: 99, body: `${DIFFMAP_COMMENT_MARKER}\nold report` },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ html_url: "https://github.com/o/r/pull/1#issuecomment-99" }),
          { status: 200 },
        ),
      );

    const res = await upsertPullRequestComment(
      { repository: "o/r", prNumber: 1, token: "tok" },
      `${DIFFMAP_COMMENT_MARKER}\nnew report`,
      mockFetch,
    );

    expect(res).toEqual({
      action: "updated",
      url: "https://github.com/o/r/pull/1#issuecomment-99",
    });
    expect(mockFetch.mock.calls[1]?.[0]).toBe(
      "https://api.github.com/repos/o/r/issues/comments/99",
    );
    expect(mockFetch.mock.calls[1]?.[1]?.method).toBe("PATCH");
  });

  it("gracefully skips commenting on 403 permission errors (e.g. fork PRs)", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Resource not accessible", { status: 403 }));

    const res = await upsertPullRequestComment(
      { repository: "o/r", prNumber: 1, token: "tok" },
      `${DIFFMAP_COMMENT_MARKER}\nhello`,
      mockFetch,
    );

    expect(res.action).toBe("skipped");
    expect(res.reason).toContain("permissions");
  });
});
