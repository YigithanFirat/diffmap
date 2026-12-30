import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepositoryImpact, parseRustSourceCode } from "../src/index.js";

describe("Rust AST & crate module analysis", () => {
  it("extracts structs, enums, traits, functions, impl methods, mod, and use statements", () => {
    const code = `use crate::auth::token::{verify_token, Token};
pub use crate::auth::token::verify_token;
mod helpers;

pub struct AuthService {
    pub issuer: String,
}

pub enum AuthError {
    Expired,
}

pub trait Verifier {
    fn check(&self) -> bool;
}

impl AuthService {
    pub fn validate(&self, t: &Token) -> bool {
        verify_token(t)
    }
}

fn private_fn() {}
`;

    const known = new Set([
      "src/service.rs",
      "src/service/helpers.rs",
      "src/auth/token.rs",
    ]);

    const analysis = parseRustSourceCode("src/service.rs", code, known, "my_app");

    expect(analysis.symbols.map((s) => `${s.name}:${s.kind}:${s.exported}`)).toEqual([
      "AuthService:class:true",
      "AuthError:enum:true",
      "Verifier:interface:true",
      "AuthService.validate:method:true",
      "private_fn:function:false",
    ]);

    expect(analysis.imports).toEqual([
      {
        specifier: "crate::auth::token",
        resolvedPath: "src/auth/token.rs",
        importedNames: ["verify_token", "Token"],
        isTypeOnly: false,
        isReExport: false,
      },
      {
        specifier: "crate::auth::token",
        resolvedPath: "src/auth/token.rs",
        importedNames: ["verify_token"],
        isTypeOnly: false,
        isReExport: true,
      },
      {
        specifier: "mod helpers",
        resolvedPath: "src/service/helpers.rs",
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      },
    ]);
  });

  it("analyzes a real Rust crate with Cargo.toml, pub use re-exports, and integration tests end-to-end", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "diffmap-rs-e2e-"));
    try {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" });

      git("init", "-b", "main");
      git("config", "user.name", "Test User");
      git("config", "user.email", "test@example.com");

      mkdirSync(path.join(tmpDir, "src/auth"), { recursive: true });
      mkdirSync(path.join(tmpDir, "tests"), { recursive: true });

      writeFileSync(
        path.join(tmpDir, "Cargo.toml"),
        '[package]\nname = "pay-core"\nversion = "0.1.0"\n',
      );
      writeFileSync(
        path.join(tmpDir, "src/auth/token.rs"),
        [
          "pub fn verify_token(tok: &str) -> bool {",
          "    !tok.is_empty()",
          "}",
          "",
          "pub fn format_label(s: &str) -> String {",
          "    s.trim().to_string()",
          "}",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "src/auth/mod.rs"),
        "pub mod token;\npub use crate::auth::token::{verify_token, format_label};\n",
      );
      writeFileSync(
        path.join(tmpDir, "src/lib.rs"),
        "pub mod auth;\npub use crate::auth::verify_token;\n",
      );
      writeFileSync(
        path.join(tmpDir, "src/main.rs"),
        'use crate::auth::verify_token;\n\nfn main() {\n    let _ = verify_token("ok");\n}\n',
      );
      writeFileSync(
        path.join(tmpDir, "tests/auth_test.rs"),
        'use pay_core::verify_token;\n\n#[test]\nfn checks_token() {\n    assert!(verify_token("ok"));\n}\n',
      );

      git("add", "-A");
      git("commit", "-m", "initial rust crate");

      writeFileSync(
        path.join(tmpDir, "src/auth/token.rs"),
        [
          "pub fn verify_token(tok: &str) -> bool {",
          '    tok.starts_with("tok_") && tok.len() > 8',
          "}",
          "",
          "pub fn format_label(s: &str) -> String {",
          "    s.trim().to_string()",
          "}",
          "",
        ].join("\n"),
      );
      git("add", "-A");
      git("commit", "-m", "harden rust token verifier");

      const report = await analyzeRepositoryImpact({
        range: "HEAD~1..HEAD",
        cwd: tmpDir,
      });

      expect(report.changedFiles[0]?.path).toBe("src/auth/token.rs");
      expect(report.changedFiles[0]?.changedSymbols?.map((s) => s.name)).toEqual([
        "verify_token",
      ]);

      const impacted = report.impactedNodes.map((n) => n.file);
      expect(impacted).toContain("src/auth/mod.rs");
      expect(impacted).toContain("src/lib.rs");
      expect(impacted).toContain("src/main.rs");
      expect(impacted).toContain("tests/auth_test.rs");
      expect(report.affectedTests).toEqual(["tests/auth_test.rs"]);
      expect(report.affectedEntrypoints).toContain("src/main.rs");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
