# Agent operating instructions

You are building a quality-first handwriting-to-PDF product. The owner delegates engineering; make routine technical decisions without interrupting them.

## Non-negotiable rules

1. Read docs/product-requirements.md, docs/architecture.md, docs/testing-strategy.md and docs/implementation-roadmap.md before modifying code.
2. Work in small, reviewable milestones. Prefer feature branches and pull requests. Never force-push or delete user data.
3. Documentation-driven TDD: map requirement IDs to acceptance tests; write tests first, demonstrate the expected failure, implement minimally, run tests, refactor, update traceability.
4. Report only tests actually executed; distinguish passing, failing, skipped and unavailable. Never weaken tests to obtain green status.
5. Rendering must be deterministic for equal canonical document + font + style + seed. Preserve text shaping and avoid clipping/overlap.
6. PDF output must be structurally valid, visually reviewed against approved golden images, and support multi-page layout. Never rely solely on PDF byte equality.
7. Keep the API and background worker in Node.js/TypeScript. Rust renderer and Python font-generation pipeline are invoked by the worker initially; avoid microservices, Kubernetes, Kafka, subscriptions and paid AI APIs.
8. Store binaries in object storage; database stores metadata and object keys. Validate uploaded content, enforce tenant isolation and avoid executing untrusted fonts or image files without isolation.
9. Do not publish the repository or deploy publicly. Ask approval for spending, credentials, external account access, destructive operations and major product-scope changes.
10. Do not claim handwriting matching is perfect. Flag extraction uncertainty and provide a correction path.

## Task completion report

- Requirement IDs implemented
- Files changed and decisions made
- Tests written, commands run and observed results
- Visual artifacts and their review status
- Risks, limitations and next task

## Development phases

M0: bootstrap/specs; M1: renderer proof of concept with existing font; M2: page layout and variation; M3: capture/font generation; M4: API/worker; M5: web UI and integration; M6: quality, privacy and private deployment. Follow docs/implementation-roadmap.md.

## Stop conditions

Stop for owner approval before spending money, creating public resources, exposing user content, or destructive changes. Routine build/debug/test decisions are delegated.

## Self-contained milestone contracts and API fallback

Before implementing a milestone, read `docs/milestones/M0-bootstrap.md` for M0 (and corresponding local contract for later milestones). Local repository contracts are authoritative; GitHub issues only mirror tracking. If Issues API returns 403/404, proceed without asking the owner for issue text. If PR API fails, complete the work on a feature branch, preserve commits and report the blocker. Never claim unexecuted tests passed.

## November 2026 product/session handoff

Before continuing an existing task, read `docs/codex-handoff.md` and `docs/prototype-session-record.md`. Preserve uncommitted or unpushed work from the current Codex session; inspect its branch and tests before choosing the next incomplete milestone. The standalone Inkwell experiment is historical evidence, not implementation already present in this repository. Its raster letter styles do not satisfy FONT-004 or the production shaping requirement.

Use the self-contained M1–M6 contracts under `docs/milestones/` when reaching those phases. Use `fixtures/demo/` for synthetic test inputs; preserve font licenses and never commit real handwriting or personal document data. Update `docs/requirements-traceability.md` with actual repository test evidence.

## Continuous implementation workflow

Treat milestones as internal engineering checkpoints in one end-to-end objective. After relevant checks pass, continue with the next dependency-ready work without asking the owner to approve every stage. Keep changes reviewable in feature branches/PRs, preserve existing work, and never fabricate test or visual approval. Human print-quality review remains a separate acceptance result; proceed with other engineering while it is pending. Stop only at the existing authorization boundaries or a concrete unresolved blocker.
