# diffmap

> **AST-based PR blast-radius & impact analyzer** — turn messy git diffs into a clear symbol dependency graph, risk summary, and affected test list in your terminal or directly on GitHub Pull Requests.

[![CI](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml/badge.svg)](https://github.com/YigithanFirat/diffmap/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)

---

## Why `diffmap`?

Modern teams (and AI coding assistants) ship larger Pull Requests than ever, but `git diff` only shows **lines changed** — not **what those changes break or touch**.

`diffmap` parses your codebase and git diff at the AST level (zero LLM required, 100% local & deterministic) to answer three questions in seconds:

1. **What symbols actually changed?** (functions, classes, exported hooks, types)
2. **What is the blast radius?** (which modules, routes, and callers depend on them)
3. **Which tests should run first?** (affected unit/integration test files)

```mermaid
flowchart LR
  A["src/auth/token.ts<br/>verifyToken()"] --> B["src/middleware/auth.ts"]
  B --> C["src/routes/billing.ts"]
  B --> D["src/routes/profile.ts"]
  A -.-> T1["tests/auth.test.ts"]
  C -.-> T2["tests/billing.test.ts"]
```

## Quick Start

```bash
# Analyze changes against main (or default branch)
npx diffmap main..HEAD

# Analyze uncommitted local changes or staged changes
npx diffmap --working
npx diffmap --staged

# Output a Mermaid markdown report for PR descriptions
npx diffmap main..HEAD --format markdown

# Output machine-readable JSON for CI pipelines
npx diffmap main..HEAD --format json

# Fail CI if blast-radius risk reaches high or critical
npx diffmap origin/main...HEAD --fail-on-risk high
```

## GitHub Action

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
        uses: YigithanFirat/diffmap@main

      # Optional: run only affected tests first for faster CI feedback
      - name: Run affected tests
        if: steps.diffmap.outputs.affected_tests != ''
        run: npx vitest run ${{ steps.diffmap.outputs.affected_tests }}
```

## Architecture

```text
src/
├── cli.ts                # CLI entrypoint (diffmap <range>)
├── index.ts              # Programmatic API
├── types.ts              # Shared domain types
├── git/diff.ts           # Git diff hunk parser & tracked file scanner
├── parser/
│   ├── index.ts          # TypeScript/JS AST symbol & import extractor
│   └── resolver.ts       # Relative, ESM .js->.ts, barrel & tsconfig paths resolver
├── graph/impact.ts       # Symbol-aware blast-radius traversal & risk scorer
├── github/action.ts      # GitHub Action PR comment upserter & step summary
└── reporters/
    ├── terminal.ts       # Colorized terminal tree & risk reporter
    └── mermaid.ts        # Mermaid diagram + PR markdown reporter
```

## Roadmap

- [x] Repository scaffold, TypeScript toolchain, CI & test setup
- [x] Git diff hunk & changed-file parser (`--staged`, `--working`, ranges)
- [x] TypeScript / JavaScript AST symbol & import graph engine (`tsconfig.json` paths + barrel re-exports)
- [x] Symbol-aware blast-radius traversal, risk scoring & affected test discovery
- [x] Terminal tree & Mermaid PR markdown reporters
- [x] GitHub Action PR auto-commenter (in-place updates via `<!-- diffmap-report -->`)
- [ ] Python & Go language support via WASM Tree-sitter
- [ ] Interactive HTML graph export & npm publish (`v0.1.0`)

## Local Development

```bash
npm install
npm run build
npm test
npm run typecheck
```

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## License

[MIT](./LICENSE) © 2026 Yigithan Firat
