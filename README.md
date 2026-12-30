# diffmap

> **AST-based PR blast-radius & impact analyzer** — turn messy git diffs into a clear symbol dependency graph, risk summary, affected test list, and interactive HTML map for **TypeScript, JavaScript, Python, Go, and Rust**.

[![CI](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml/badge.svg)](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@yigithanfirat/diffmap.svg)](https://www.npmjs.com/package/@yigithanfirat/diffmap)
[![Release](https://img.shields.io/github/v/release/YigithanFirat/diffmap)](https://github.com/YigithanFirat/diffmap/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)

<p align="center">
  <img src="./docs/preview.svg" alt="diffmap interactive HTML blast-radius impact map preview" width="100%" />
</p>

---

## Why `diffmap`?

Modern teams (and AI coding assistants) ship larger Pull Requests than ever, but `git diff` only shows **lines changed** — not **what those changes break or touch**.

`diffmap` parses your codebase and git diff at the AST level (zero LLM required, 100% local & deterministic) to answer three questions in seconds:

1. **What symbols actually changed?** (functions, classes, methods, structs, traits, exported hooks, types)
2. **What is the blast radius?** (which modules, routes, and callers depend on them — with symbol-level precision through barrel re-exports)
3. **Which tests should run first?** (affected unit/integration test files for faster CI feedback)

## Supported Languages

| Language | Extensions | Highlights |
| --- | --- | --- |
| **TypeScript / JavaScript** | `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` | ESM imports, barrel re-exports, dynamic `import()`, `require()`, `.js -> .ts` mappings, `tsconfig.json` `paths` aliases |
| **Python** | `.py` | `def` / `async def` / `class` / methods / decorators / `__all__`, relative & absolute imports, `src/` layouts, `__init__.py` re-exports |
| **Go** | `.go` | Exported/unexported funcs, receiver methods, structs, interfaces, `go.mod` module resolution, automatic same-package `*_test.go` linking |
| **Rust** | `.rs` | `pub` funcs/structs/enums/traits/`impl` methods, `mod`, `use crate::`/`super::`/`self::`, `pub use` re-exports, `Cargo.toml` crate resolution for `tests/*.rs` |

## Quick Start

```bash
# Run without installing
npx @yigithanfirat/diffmap main..HEAD

# Or install globally to use the `diffmap` command anywhere
npm install -g @yigithanfirat/diffmap
diffmap main..HEAD

# Analyze uncommitted local changes or staged changes
npx @yigithanfirat/diffmap --working
npx @yigithanfirat/diffmap --staged

# Generate an interactive HTML impact map (zero-CDN single file)
npx @yigithanfirat/diffmap main..HEAD --format html -o impact.html

# Output a Mermaid markdown report for PR descriptions
npx @yigithanfirat/diffmap main..HEAD --format markdown

# Output machine-readable JSON for CI pipelines
npx @yigithanfirat/diffmap main..HEAD --format json

# Fail CI if blast-radius risk reaches high or critical
npx @yigithanfirat/diffmap origin/main...HEAD --fail-on-risk high
```

## GitHub Action

Add `diffmap` to any repository to post (and update in-place) a visual Mermaid impact map on every Pull Request and optionally run only affected tests first:

```yaml
name: PR Impact Map
on:
  pull_request:

jobs:
  diffmap:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - id: diffmap
        uses: YigithanFirat/diffmap@v0.2.0

      # Optional: run only affected tests first for faster CI feedback
      - name: Run affected tests
        if: steps.diffmap.outputs.affected_tests != ''
        run: npx vitest run ${{ steps.diffmap.outputs.affected_tests }}
```

### Action Outputs
| Output | Description |
| --- | --- |
| `risk_level` | `low`, `medium`, `high`, or `critical` |
| `risk_score` | Numeric risk score (`0`–`100`) |
| `changed_files` | Number of changed files |
| `impacted_files` | Number of impacted downstream files |
| `affected_tests` | Space-separated list of affected test files |
| `affected_tests_json` | JSON array of affected test files |
| `report` | Full Markdown report |

## Architecture

```text
src/
├── cli.ts                # CLI entrypoint (diffmap <range>)
├── index.ts              # Programmatic API
├── types.ts              # Shared domain types
├── git/diff.ts           # Git diff hunk parser & tracked file scanner
├── parser/
│   ├── index.ts          # TypeScript/JS AST extractor & multi-language router
│   ├── resolver.ts       # Relative, ESM .js->.ts, barrel & tsconfig paths resolver
│   ├── python.ts         # Python AST & module import resolver
│   ├── go.ts             # Go AST, go.mod & same-package test resolver
│   └── rust.ts           # Rust AST, Cargo.toml & pub-use module resolver
├── graph/impact.ts       # Symbol-aware blast-radius traversal & risk scorer
├── github/action.ts      # GitHub Action PR comment upserter, outputs & step summary
└── reporters/
    ├── terminal.ts       # Colorized terminal tree & risk reporter
    ├── mermaid.ts        # Mermaid diagram + PR markdown reporter
    └── html.ts           # Self-contained interactive HTML impact graph
```

## Roadmap

- [x] Git diff hunk & changed-file parser (`--staged`, `--working`, ranges)
- [x] TypeScript / JavaScript AST symbol & import graph engine (`tsconfig.json` paths + barrel re-exports)
- [x] Python AST symbol & import graph engine (`__init__.py` re-exports, relative/absolute imports)
- [x] Go AST symbol & `go.mod` package resolver (including same-package `*_test.go`)
- [x] Rust AST symbol & `Cargo.toml` crate/module resolver (including `pub use` re-exports)
- [x] Symbol-aware blast-radius traversal, risk scoring & affected test discovery
- [x] Terminal tree, Mermaid PR markdown & interactive HTML reporters (`--format html -o`)
- [x] Portable composite GitHub Action + self-dogfooding PR workflow + npm publish workflow
- [ ] Java / C# language support
- [ ] Optional LLM natural-language PR summary plugin

## Local Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

See [CHANGELOG.md](./CHANGELOG.md) for release notes and [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution guidelines.

## License

[MIT](./LICENSE) © 2026 Yigithan Firat
