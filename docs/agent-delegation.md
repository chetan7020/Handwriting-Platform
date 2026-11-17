# Codex delegation guide

## Initial task

Read AGENTS.md and all docs. Inspect existing repository. Implement M0 in a feature branch and open a PR. Create runnable scaffolds for React, NestJS, Node worker, Rust renderer and Python font generator. Add Docker Compose for PostgreSQL, Redis and MinIO, CI, and smoke tests. Write tests before implementation; run them; report observed results. Do not deploy or incur charges.

## Next task

Implement M1 renderer proof of concept using an existing licensed TTF, with PDF backend benchmark/decision, structural tests, deterministic diagnostics and sample multi-page output. Keep a reviewable PR with generated artifacts and real test results, then continue with dependency-ready work under the continuous implementation policy.

## Review task

Independently check PR against requirements and AGENTS.md. Identify missing tests, unsafe assumptions, quality issues and security risks. Do not silently change specifications or approve golden snapshots.

## Owner approval checkpoints

1. Visual/printed quality after M1/M2.
2. Actual handwriting sample results after M3.
3. Hosting provider, spending, credentials and private access before M6.

## Issue API fallback

Milestone instructions must be self-contained in repository files. For M0, read `docs/milestones/M0-bootstrap.md` for the complete acceptance criteria. Do not request issue text from the owner if GitHub Issues API returns Forbidden/404. The GitHub issue is a tracking mirror, not a dependency. If PR creation is blocked, preserve changes on a feature branch and report the blocker.

## Resume an already running Codex task

Use this self-contained continuation prompt:

> Read AGENTS.md and docs/codex-handoff.md from the handoff branch/PR, then the product, architecture, testing and relevant milestone contract. Inspect your existing branch, uncommitted work and completed tests before making changes. Incorporate the handoff documentation without overwriting current work. Continue the first incomplete milestone using documentation-driven TDD and fixtures/demo. Preserve private repository/deployment access, and report actual tests, commits, limitations and next steps. Do not restart M0 if it already works. Historical Inkwell results are design evidence only; generated TTF, shaping, current tests and private deployment still need proof.

A new GitHub PR does not automatically update an existing Codex conversation or checkout. Fetch/read the referenced handoff commit; avoid a destructive reset. GitHub issues are still optional tracking mirrors, never a required source of acceptance criteria.

## Continuous task policy

The owner prefers one end-to-end implementation task. Use M0–M6 as internal checkpoints; do not require a new user prompt or approval after each. Report actual results, keep reviewable changes, and continue whenever the next step is technically ready. Do not wait for MinIO to build before starting the licensed-font renderer spike, which has no object-storage dependency. Required spending/credentials/destructive/public-access decisions and final human visual approval retain their existing boundaries.
