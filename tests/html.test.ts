import { describe, expect, it } from "vitest";
import { formatHtmlReport, type ImpactReport } from "../src/index.js";

describe("interactive HTML reporter", () => {
  it("renders a self-contained HTML impact graph and safely escapes embedded JSON", () => {
    const report: ImpactReport = {
      range: "main..HEAD",
      changedFiles: [
        {
          path: "src/auth/token.ts",
          status: "modified",
          changedLines: [5],
          changedSymbols: [
            {
              name: "verifyToken</script><script>alert(1)</script>",
              kind: "function",
              startLine: 1,
              endLine: 10,
              exported: true,
            },
          ],
        },
      ],
      impactedNodes: [
        {
          file: "src/routes/billing.ts",
          depth: 1,
          isTest: false,
          isEntrypoint: true,
          via: ["src/auth/token.ts"],
          matchedSymbols: ["verifyToken"],
        },
        {
          file: "tests/billing.test.ts",
          depth: 2,
          isTest: true,
          isEntrypoint: false,
          via: ["src/routes/billing.ts"],
          matchedSymbols: [],
        },
      ],
      edges: [
        { from: "src/auth/token.ts", to: "src/routes/billing.ts", symbols: ["verifyToken"] },
        { from: "src/routes/billing.ts", to: "tests/billing.test.ts", symbols: [] },
      ],
      affectedTests: ["tests/billing.test.ts"],
      affectedEntrypoints: ["src/routes/billing.ts"],
      risk: {
        level: "medium",
        score: 28,
        reasons: ["Touches entrypoint: src/routes/billing.ts"],
      },
    };

    const html = formatHtmlReport(report);

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("<svg id=\"graph\"");
    expect(html).toContain("src/routes/billing.ts");
    expect(html).toContain("tests/billing.test.ts");
    // Must escape closing script tag to prevent script breakout
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html).toContain("\\u003c/script\\u003e");
  });
});
