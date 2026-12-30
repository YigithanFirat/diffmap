# diffmap

> **AST-based PR blast-radius & impact analyzer** — turn messy git diffs into a clear symbol dependency graph, risk summary, affected test list, and interactive HTML map for **TypeScript, JavaScript, and Python**.

[![CI](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml/badge.svg)](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)

---

## Why `diffmap`?

Modern teams (and AI coding assistants) ship larger Pull Requests than ever, but `git diff` only shows **lines changed** — not **what those changes break or touch**.

`diffmap` parses your codebase and git diff at the AST level (zero LLM required, 100% local & deterministic) to answer three questions in seconds:

1. **What symbols actually changed?** (functions, classes, methods, exported hooks, types)
2. **What is the blast radius?** (which modules, routes, and callers depend on them — with symbol-level precision through barrel re-exports)
3. **Which tests should run first?** (affected unit/integration test files for faster CI feedback)

```mermaid
flowchart LR
  A["src/auth/token.ts<br/>verifyToken"] -->|"verifyToken"| B["src/middleware/auth.ts"]
  B --> C["src/routes/billing.ts"]
  B --> D["src/routes/profile.ts"]
  A -.-> T1["tests/auth.test.ts"]
  C -.-> T2["tests/billing.test.ts"]
```

## Supported Languages

- **TypeScript / JavaScript** (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) — ESM imports, re-exports, dynamic `import()`, `require()`, `.js -> .ts` mappings, and `tsconfig.json` `paths` aliases.
- **Python** (`.py`) — `def` / `async def` / `class` / methods / decorators / `__all__`, relative & absolute imports, `src/` layouts, and `__init__.py` re-exports.

## Quick Start

```bash
# Analyze changes against main (or default branch)
npx diffmap main..HEAD

# Analyze uncommitted local changes or staged changes
npx diffmap --working
npx diffmap --staged

# Generate an interactive HTML impact map (zero-CDN single file)
npx diffmap main..HEAD --format html -o impact.html

# Output a Mermaid markdown report for PR descriptions
npx diffmap main..HEAD --format markdown

# Output machine-readable JSON for CI pipelines
npx diffmap main..HEAD --format json

# Fail CI if blast-radius risk reaches high or critical
npx diffmap origin/main...HEAD --fail-on-risk high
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
        uses: YigithanFirat/diffmap@v0.1.0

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
│   ├── python.ts         # Python AST & module import resolver
│   └── resolver.ts       # Relative, ESM .js->.ts, barrel & tsconfig paths resolver
├── graph/impact.ts       # Symbol-aware blast-radius traversal & risk scorer
├── github/action.ts      # GitHub Action PR comment upserter, outputs & step summary
└── reporters/
    ├── terminal.ts       # Colorized terminal tree & risk reporter
    ├── mermaid.ts        # Mermaid diagram + PR markdown reporter
    └── html.ts           # Self-contained interactive HTML impact graph
```

## Roadmap

- [x] Repository scaffold, TypeScript toolchain, CI & test setup
- [x] Git diff hunk & changed-file parser (`--staged`, `--working`, ranges)
- [x] TypeScript / JavaScript AST symbol & import graph engine (`tsconfig.json` paths + barrel re-exports)
- [x] Python AST symbol & import graph engine (`__init__.py` re-exports, relative/absolute imports)
- [x] Symbol-aware blast-radius traversal, risk scoring & affected test discovery
- [x] Terminal tree, Mermaid PR markdown & interactive HTML reporters (`--format html -o`)
- [x] Portable composite GitHub Action + self-dogfooding PR workflow
- [ ] Go & Rust language support
- [ ] Publish `diffmap` to npm registry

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
