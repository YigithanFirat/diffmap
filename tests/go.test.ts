import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepositoryImpact, parseGoSourceCode } from "../src/index.js";

describe("Go AST & module analysis", () => {
  it("extracts exported/unexported functions, receiver methods, structs, interfaces, and module imports", () => {
    const code = `package auth

import (
	"fmt"
	"github.com/acme/pay/internal/config"
)

type Verifier interface {
	Verify(token string) bool
}

type Service struct {
	prefix string
}

func (s *Service) VerifyToken(tok string) bool {
	return len(tok) > 0 && fmt.Sprint(config.DefaultPrefix) != ""
}

func helper() {}
`;

    const known = new Set([
      "internal/auth/service.go",
      "internal/config/config.go",
    ]);

    const analysis = parseGoSourceCode(
      "internal/auth/service.go",
      code,
      known,
      "github.com/acme/pay",
    );

    expect(analysis.symbols.map((s) => `${s.name}:${s.kind}:${s.exported}`)).toEqual([
      "Verifier:interface:true",
      "Service:class:true",
      "Service.VerifyToken:method:true",
      "helper:function:false",
    ]);

    expect(analysis.imports.filter((i) => i.resolvedPath !== null)).toEqual([
      {
        specifier: "github.com/acme/pay/internal/config",
        resolvedPath: "internal/config/config.go",
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      },
    ]);
  });

  it("analyzes a real Go repository with go.mod and same-package *_test.go end-to-end", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "diffmap-go-e2e-"));
    try {
      const git = (...args: string[]) =>
        execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" });

      git("init", "-b", "main");
      git("config", "user.name", "Test User");
      git("config", "user.email", "test@example.com");

      mkdirSync(path.join(tmpDir, "internal/auth"), { recursive: true });
      mkdirSync(path.join(tmpDir, "cmd/api"), { recursive: true });

      writeFileSync(path.join(tmpDir, "go.mod"), "module github.com/acme/pay\n\ngo 1.22\n");
      writeFileSync(
        path.join(tmpDir, "internal/auth/token.go"),
        [
          "package auth",
          "",
          "func VerifyToken(tok string) bool {",
          "	return len(tok) > 0",
          "}",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "internal/auth/token_test.go"),
        [
          "package auth",
          "",
          'import "testing"',
          "",
          "func TestVerifyToken(t *testing.T) {",
          '	_ = VerifyToken("ok")',
          "}",
          "",
        ].join("\n"),
      );
      writeFileSync(
        path.join(tmpDir, "cmd/api/main.go"),
        [
          "package main",
          "",
          'import "github.com/acme/pay/internal/auth"',
          "",
          "func main() {",
          '	_ = auth.VerifyToken("tok")',
          "}",
          "",
        ].join("\n"),
      );

      git("add", "-A");
      git("commit", "-m", "initial go repo");

      writeFileSync(
        path.join(tmpDir, "internal/auth/token.go"),
        [
          "package auth",
          "",
          "func VerifyToken(tok string) bool {",
          "	return len(tok) > 8",
          "}",
          "",
        ].join("\n"),
      );
      git("add", "-A");
      git("commit", "-m", "tighten go token length");

      const report = await analyzeRepositoryImpact({
        range: "HEAD~1..HEAD",
        cwd: tmpDir,
      });

      expect(report.changedFiles[0]?.path).toBe("internal/auth/token.go");
      expect(report.changedFiles[0]?.changedSymbols?.map((s) => s.name)).toEqual([
        "VerifyToken",
      ]);
      expect(report.impactedNodes.map((n) => n.file)).toEqual([
        "cmd/api/main.go",
        "internal/auth/token_test.go",
      ]);
      expect(report.affectedTests).toEqual(["internal/auth/token_test.go"]);
      expect(report.affectedEntrypoints).toEqual(["cmd/api/main.go"]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
