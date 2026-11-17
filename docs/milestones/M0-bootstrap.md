# M0 execution contract — authoritative local acceptance criteria

This file contains the complete acceptance criteria for GitHub issue #1 ("M0: Bootstrap monorepo, local services and CI"). It is intentionally self-contained: agents MUST NOT depend on GitHub Issues API access to proceed.

## Scope

- Follow `AGENTS.md`, `docs/architecture.md`, `docs/testing-strategy.md` and `docs/implementation-roadmap.md`.
- Bootstrap a monorepo with runnable scaffolds for:
  - `apps/web`: React + TypeScript + Vite.
  - `apps/api`: Node.js + NestJS.
  - `apps/worker`: Node.js + BullMQ worker.
  - `engine/renderer`: Rust CLI.
  - `services/font-generator`: Python package.
  - Shared document/style contracts with explicit versioning; avoid premature feature complexity.

- Set up local Docker Compose services for PostgreSQL, Redis and MinIO.
- Configure package manager, formatting, linting, type checking, build scripts and test runners.
- Configure GitHub Actions CI for relevant bootstrap checks.
- Document supported toolchain versions, installation/setup commands and a plan for the M1 PDF-backend decision spike.

## Acceptance criteria

- **M0-AC-01**: All five components exist and have runnable smoke tests; tests are executed and results recorded.
- **M0-AC-02**: Relevant build, lint and type-check commands execute successfully, or any environmental blockers are explicitly reported with reproduction steps.
- **M0-AC-03**: Docker Compose defines PostgreSQL, Redis and MinIO; start and health checks are attempted where Docker is available. If Docker is unavailable in the cloud environment, mark integration checks **not run** and document why; do not fabricate success.
- **M0-AC-04**: CI workflow is committed and runs the checks available in GitHub Actions. CI status is not claimed as passing until observed.
- **M0-AC-05**: Commands executed, observed results, toolchain versions and known limitations are documented in `docs/development/setup.md`.
- **M0-AC-06**: No secrets, credentials, handwriting uploads, fonts generated from users, or PDFs containing private user data are committed.
- **M0-AC-07**: Documentation-driven TDD is demonstrated: smoke tests are written before implementing corresponding scaffolds, and the expected failing state is recorded where feasible.
- **M0-AC-08**: Changes are made on a feature branch and proposed as a PR if permissions allow. If PR creation is blocked, preserve the branch and report the exact blocker; do not abandon the implementation.
- **M0-AC-09**: No deployment, paid services, public exposure or unnecessary cloud resources are created.

## Scope boundaries

M0 is infrastructure and scaffold work only. Do **not** claim that handwriting extraction, PDF rendering, font generation or visual-quality checks work yet. Those belong to later milestones.

## Agent autonomy and API fallback

1. Read local milestone contracts first. GitHub issues are optional mirrors for tracking, not required inputs.
2. If GitHub Issues API returns 403/404, proceed using this file. Do not ask the owner to paste issue text.
3. If GitHub PR API fails, finish implementation and tests, retain the feature branch, and provide branch name, commit SHA, test evidence and the blocker.
4. Do not make changes to the default branch from an unreviewed task unless explicitly instructed.
5. Stop only for real blockers requiring owner authorization: spending, credentials, destructive operations, public deployment, major scope changes.

## Final report format

- M0-AC-01 through M0-AC-09: pass/fail/not-run with evidence.
- Files changed, branch/commit and PR URL (if available).
- Exact commands run and results.
- Remaining blockers and next milestone.
