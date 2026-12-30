import { describe, expect, it } from "vitest";
import { computeImpact, parseGitRange } from "../src/index.js";

describe("diffmap core", () => {
  it("parses git ranges cleanly", () => {
    expect(parseGitRange("main..HEAD")).toEqual({ base: "main", head: "HEAD" });
  });

  it("computes transitive blast radius and detects affected tests", () => {
    const reverseEdges = new Map<string, Set<string>>([
      ["src/auth/token.ts", new Set(["src/middleware/auth.ts", "tests/auth.test.ts"])],
      ["src/middleware/auth.ts", new Set(["src/routes/billing.ts"])],
      ["src/routes/billing.ts", new Set(["tests/billing.test.ts"])],
    ]);

    const report = computeImpact(
      "main..HEAD",
      [{ path: "src/auth/token.ts", status: "modified", changedLines: [12, 13] }],
      reverseEdges,
    );

    expect(report.impactedNodes.map((n) => n.file)).toEqual([
      "src/middleware/auth.ts",
      "tests/auth.test.ts",
      "src/routes/billing.ts",
      "tests/billing.test.ts",
    ]);
    expect(report.affectedTests).toEqual(["tests/auth.test.ts", "tests/billing.test.ts"]);
  });
});
