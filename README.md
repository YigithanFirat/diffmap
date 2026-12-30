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
# Analyze changes against main
npx diffmap main..HEAD

# Output a Mermaid markdown report for PR descriptions
npx diffmap main..HEAD --format markdown

# Output machine-readable JSON for CI pipelines
npx diffmap main..HEAD --format json
```

## GitHub Action (Coming in v0.1)

```yaml
name: PR Impact Map
on:
  pull_request:

jobs:
  diffmap:
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: YigithanFirat/diffmap@v0.1
```

## Architecture

```text
src/
├── cli.ts                # CLI entrypoint (diffmap <range>)
├── index.ts              # Programmatic API
├── git/diff.ts           # Git diff & changed line/hunk extraction
├── parser/index.ts       # AST symbol & import/reference extractor
├── graph/impact.ts       # Dependency graph & blast-radius traversal
└── reporters/
    ├── terminal.ts       # Human-friendly terminal tree reporter
    └── mermaid.ts        # Mermaid diagram + PR markdown reporter
```

## Roadmap

- [x] Repository scaffold, TypeScript toolchain, CI & test setup
- [ ] Git diff hunk & changed-file parser
- [ ] TypeScript / JavaScript AST symbol & import graph engine
- [ ] Blast-radius traversal & affected test discovery
- [ ] Terminal tree & Mermaid PR markdown reporters
- [ ] GitHub Action PR auto-commenter
- [ ] Python & Go language support via WASM Tree-sitter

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
