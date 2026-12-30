# Contributing to `diffmap`

Thank you for your interest in contributing to `diffmap`!

## Development Setup

1. Fork and clone the repository.
2. Ensure you have **Node.js >= 20** installed.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run checks locally before opening a PR:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Guidelines

- Keep PRs focused on a single feature or bug fix.
- Add or update unit tests in `tests/` for any behavioral change.
- Follow the existing TypeScript strict mode settings (`tsconfig.json`).
- Use clear, descriptive commit messages (Conventional Commits recommended, e.g. `feat:`, `fix:`, `docs:`, `refactor:`).
