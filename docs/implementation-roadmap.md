# Agent-executable roadmap

Each milestone must have a feature spec, acceptance criteria, test mapping, passing executed tests and a reviewable PR before acceptance. Agent may continue across dependency-ready milestones autonomously; no per-milestone owner approval is required for routine engineering.

## M0 — Repository/bootstrap and technical decisions

Create monorepo skeleton, package manager setup, formatter/linter, Rust/Python test scaffolds, Docker Compose and CI. Document toolchain versions and a PDF backend decision spike.
Done when each app has a runnable smoke test, commands are documented and CI reports observed results.

## M1 — Renderer proof of concept (highest priority)

Implement Rust CLI reading text, style JSON and an existing legally usable TTF; shape glyphs and produce vector-first A4 PDF. Add deterministic layout diagnostics and structural PDF tests.
Done when at least 3 pages of sample text render without clipping, qpdf validates, and rasterized previews are available.

## M2 — Layout, paper and natural variation

Implement paragraph wrapping, blank lines, ruled/plain paper, ink color, page margins, seeded glyph/spacing/baseline variation, previews and approved visual fixtures.
Done when same seed reproduces layout, variation bounds hold, and visual regression suite passes.

## M3 — Handwriting capture to font

Generate printable A4 template; photo/scan preprocessing; cell extraction; glyph vectorization; fontTools TTF building; metrics, mapping and validation; low-confidence feedback/correction.
Done when a real template scan creates a font that the M1 renderer can use; document quality limits.

## M4 — Backend and jobs

NestJS REST, Prisma/Postgres, S3-compatible storage, Redis/BullMQ, Node worker invoking renderer and font pipeline, idempotent jobs, access control.
Done when API integration tests verify uploads, generation, job status and authorized downloads.

## M5 — Web UX and full workflow

React editor, demo samples, text input/.txt upload, font/profile management, style controls, preview, job status and download.
Done when Playwright passes the end-to-end demo and a real user can export a multi-page PDF.

## M6 — Hardening and private deployment

Upload safety, resource limits, privacy checks, CI, observability, backups, deployment docs, performance/print quality review.
Done when owner approves hosting costs/access, private deployment is validated, and no public exposure exists.

## Task execution policy

Work in dependency order, prefer PRs, include requirements/tests/risks in PR description. Escalate spending, credentials, public access or significant product changes. Do not claim work is deployed or tests passed without evidence.

## Authoritative local milestone contracts

- [M0 bootstrap](milestones/M0-bootstrap.md)
- [M1 renderer](milestones/M1-renderer.md)
- [M2 layout and variation](milestones/M2-layout-and-variation.md)
- [M3 capture to font](milestones/M3-capture-to-font.md)
- [M4 backend and jobs](milestones/M4-backend-and-jobs.md)
- [M5 web workflow](milestones/M5-web-workflow.md)
- [M6 private release](milestones/M6-private-release.md)

Before choosing the next milestone, inspect local/unpushed progress from the already running Codex session and read [the handoff](codex-handoff.md). Do not restart completed work or count the historical Inkwell experiment as repository implementation.
