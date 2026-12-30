# Changelog

All notable changes to `diffmap` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Added
- **Git Diff & Repository Scanner (`src/git/diff.ts`)**:
  - Parses `git diff --unified=0` hunks and `--name-status` (`added`, `modified`, `deleted`, `renamed`).
  - Supports commit ranges (`main..HEAD`, `origin/main...HEAD`), `--staged`, and `--working`.
  - Uses `.gitignore`-aware `git ls-files` with recursive filesystem fallback.
- **TypeScript & JavaScript AST Engine (`src/parser/index.ts`, `src/parser/resolver.ts`)**:
  - Extracts functions, classes, methods, variables, interfaces, type aliases, and enums with exact line spans.
  - Resolves ESM imports, barrel re-exports, dynamic `import()`, CommonJS `require()`, `.js -> .ts` mappings, and `tsconfig.json` `paths` aliases.
- **Python AST & Import Engine (`src/parser/python.ts`)**:
  - Extracts `def`, `async def`, `class`, class methods, decorators, top-level constants, and `__all__` exports while ignoring docstrings/comments.
  - Resolves relative (`from .utils import ...`, `from ..core import ...`), absolute, `src/`-layout, multi-line imports, and `__init__.py` re-exports.
  - Detects Python test files (`test_*.py`, `*_test.py`) and entrypoints (`main.py`, `app.py`, `cli.py`, `manage.py`, `wsgi.py`, `asgi.py`, `routes/`).
- **Symbol-Aware Blast-Radius & Risk Engine (`src/graph/impact.ts`)**:
  - Computes transitive downstream impact with exported-symbol precision and barrel re-export propagation.
  - Detects affected tests, entrypoints, and computes deterministic risk scores (`low` / `medium` / `high` / `critical`).
- **Reporters (`src/reporters/`)**:
  - Colorized terminal tree (`--format terminal`).
  - PR-ready Markdown with Mermaid `flowchart LR` diagram (`--format markdown`).
  - Self-contained interactive HTML impact map with pan/zoom, search, role filters, and inspector sidebar (`--format html -o impact.html`).
  - Machine-readable JSON (`--format json`).
- **GitHub Action (`action.yml`, `.github/workflows/diffmap.yml`, `src/github/action.ts`)**:
  - Portable composite GitHub Action with in-place PR comment updates (`<!-- diffmap-report -->`), `GITHUB_STEP_SUMMARY`, and `GITHUB_OUTPUT` (`risk_level`, `risk_score`, `affected_tests`, etc.).
  - Graceful `403` skip handling for fork PRs and optional `--fail-on-risk` CI gate.
