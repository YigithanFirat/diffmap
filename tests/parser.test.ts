import { describe, expect, it } from "vitest";
import { parseSourceCode, resolveImportSpecifier } from "../src/index.js";

describe("AST parser & import resolver", () => {
  it("extracts functions, classes, methods, types, and imports/re-exports", () => {
    const code = `
import { helper } from "./helper.js";
import type { Config } from "@/types/config";
export { verify } from "./verify.js";

export function createSession(id: string) {
  return helper(id);
}

export class AuthService {
  login(user: string) {
    return createSession(user);
  }
}

export interface User {
  id: string;
}

const lazy = () => import("./lazy");
`;

    const knownFiles = new Set([
      "src/auth/service.ts",
      "src/auth/helper.ts",
      "src/auth/verify.ts",
      "src/auth/lazy/index.ts",
      "src/types/config.ts",
    ]);

    const aliasConfig = {
      paths: [{ prefix: "@/", suffix: "", targets: ["src/*"] }],
    };

    const analysis = parseSourceCode("src/auth/service.ts", code, knownFiles, aliasConfig);

    expect(analysis.symbols.map((s) => `${s.name}:${s.kind}:${s.exported}`)).toEqual([
      "createSession:function:true",
      "AuthService:class:true",
      "AuthService.login:method:true",
      "User:interface:true",
      "lazy:function:false",
    ]);

    expect(analysis.imports).toEqual([
      {
        specifier: "./helper.js",
        resolvedPath: "src/auth/helper.ts",
        importedNames: ["helper"],
        isTypeOnly: false,
        isReExport: false,
      },
      {
        specifier: "@/types/config",
        resolvedPath: "src/types/config.ts",
        importedNames: ["Config"],
        isTypeOnly: true,
        isReExport: false,
      },
      {
        specifier: "./verify.js",
        resolvedPath: "src/auth/verify.ts",
        importedNames: ["verify"],
        isTypeOnly: false,
        isReExport: true,
      },
      {
        specifier: "./lazy",
        resolvedPath: "src/auth/lazy/index.ts",
        importedNames: ["*"],
        isTypeOnly: false,
        isReExport: false,
      },
    ]);
  });

  it("ignores external npm packages when resolving imports", () => {
    const resolved = resolveImportSpecifier(
      "src/cli.ts",
      "commander",
      new Set(["src/cli.ts"]),
      { paths: [] },
    );
    expect(resolved).toBeNull();
  });
});
