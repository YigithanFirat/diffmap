import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeRepositoryImpact,
  parsePythonSourceCode,
  parseSourceCode,
} from "../src/index.js";

describe("Python AST & import analysis", () => {
  it("extracts functions, async functions, classes, methods, constants, and imports while ignoring docstrings", () => {
    const code = `
"""
Example docstring:
def fake_in_docstring():
    import os
"""
from .utils import (
    normalize_email,
    validate_domain as check_domain,
)
from app.core.config import MAX_RETRIES
import app.db.session as db_session

DEFAULT_TIMEOUT: int = 30

@decorator
async def create_user(email: str):
    return normalize_email(email)

class AuthManager:
    def verify_token(self, token: str):
        return bool(token)

def _internal_helper():
    return None
`;

    const knownFiles = new Set([
      "app/auth/service.py",
      "app/auth/utils.py",
      "app/core/config.py",
      "app/db/session.py",
    ]);

    const analysis = parseSourceCode("app/auth/service.py", code, knownFiles);

    expect(analysis.symbols.map((s) => `${s.name}:${s.kind}:${s.exported}`)).toEqual([
      "DEFAULT_TIMEOUT:variable:true",
      "create_user:function:true",
      "AuthManager:class:true",
      "AuthManager.verify_token:method:true",
      "_internal_helper:function:false",
    ]);

    expect(analysis.imports).toEqual([
      {
        specifier: ".utils",
        resolvedPath: "app/auth/utils.py",
        importedNames: ["normalize_email", "validate_domain"],
        isTypeOnly: false,
        isReExport: false,
      },
      {
        specifier: "app.core.config",
        resolvedPath: "app/core/config.py",
        importedNames: ["MAX_RETRIES"],
        isTypeOnly: false,
        isReExport: false,
      },
      {
        specifier: "app.db.session",
        resolvedPath: "app/db/session.py",
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      },
    ]);
  });

  it("respects __all__ exports and __init__.py barrel re-exports", () => {
    const code = `
from .token import verify_token, revoke_token

__all__ = ["verify_token"]
`;
    const knownFiles = new Set([
      "app/auth/__init__.py",
      "app/auth/token.py",
    ]);

    const analysis = parsePythonSourceCode("app/auth/__init__.py", code, knownFiles);
    expect(analysis.imports[0]?.isReExport).toBe(true);
    expect(analysis.imports[0]?.resolvedPath).toBe("app/auth/token.py");
  });

  it("analyzes a real Python git repository commit diff end-to-end", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "diffmap-py-e2e-"));
    try {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" });

      git("init", "-b", "main");
      git("config", "user.name", "Test User");
      git("config", "user.email", "test@example.com");

      mkdirSync(path.join(tmpDir, "app/auth"), { recursive: true });
      mkdirSync(path.join(tmpDir, "app/routes"), { recursive: true });
      mkdirSync(path.join(tmpDir, "tests"), { recursive: true });

      writeFileSync(
        path.join(tmpDir, "app/auth/token.py"),
        [
          "def verify_token(tok: str) -> bool:",
          "    return len(tok) > 0",
          "",
          "def format_user(name: str) -> str:",
          "    return name.strip()",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "app/auth/__init__.py"),
        "from .token import verify_token, format_user\n",
      );
      writeFileSync(
        path.join(tmpDir, "app/routes/billing.py"),
        [
          "from app.auth import verify_token",
          "",
          "def charge(tok: str):",
          "    return verify_token(tok)",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "app/routes/profile.py"),
        [
          "from app.auth import format_user",
          "",
          "def show_profile(name: str):",
          "    return format_user(name)",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "tests/test_billing.py"),
        [
          "from app.routes.billing import charge",
          "",
          "def test_charge():",
          '    assert charge("ok") is True',
          "",
        ].join("\n"),
      );

      git("add", "-A");
      git("commit", "-m", "initial python app");

      // Modify only verify_token
      writeFileSync(
        path.join(tmpDir, "app/auth/token.py"),
        [
          "def verify_token(tok: str) -> bool:",
          '    return tok.startswith("tok_") and len(tok) > 8',
          "",
          "def format_user(name: str) -> str:",
          "    return name.strip()",
          "",
        ].join("\n"),
      );
      git("add", "-A");
      git("commit", "-m", "strengthen python token check");

      const report = await analyzeRepositoryImpact({
        range: "HEAD~1..HEAD",
        cwd: tmpDir,
      });

      expect(report.changedFiles[0]?.path).toBe("app/auth/token.py");
      expect(report.changedFiles[0]?.changedSymbols?.map((s) => s.name)).toEqual([
        "verify_token",
      ]);

      const impacted = report.impactedNodes.map((n) => n.file);
      expect(impacted).toContain("app/auth/__init__.py");
      expect(impacted).toContain("app/routes/billing.py");
      expect(impacted).toContain("tests/test_billing.py");
      expect(impacted).not.toContain("app/routes/profile.py");
      expect(report.affectedTests).toEqual(["tests/test_billing.py"]);
      expect(report.affectedEntrypoints).toContain("app/routes/billing.py");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
