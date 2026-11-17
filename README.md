# Handwriting Platform

Private, quality-first application for turning digital text into printable multi-page handwritten PDFs personalized from a user's handwriting.

## Product flow

1. Print a handwriting capture sheet, write naturally, and upload a scan/photo.
2. Inspect extracted glyphs, correct poor captures, and generate a reusable font/profile.
3. Paste text (or upload a plain-text file), select the handwriting profile, paper and ink options.
4. Preview and export a deterministic multi-page PDF.

## Architecture

- Web: React, TypeScript, Vite, Tailwind, shadcn/ui.
- API and worker: Node.js, TypeScript, NestJS, Prisma, PostgreSQL, BullMQ/Redis.
- Font pipeline: Python, OpenCV, fontTools, optional Potrace.
- Renderer: Rust; evaluate Rustybuzz and PDF backend via an early technical spike before committing to Cairo/FreeType.
- Storage: S3-compatible object store (MinIO in local development).

## Development approach

Read [AGENTS.md](AGENTS.md) and [the roadmap](docs/implementation-roadmap.md). Start with a renderer using an existing legally usable TTF; do not attempt the entire SaaS in one step.

## Continue in Codex

Start with [the handoff](docs/codex-handoff.md), [prototype evidence and limitations](docs/prototype-session-record.md), and [requirements traceability](docs/requirements-traceability.md). [Synthetic demo inputs](fixtures/demo/README.md) are included so the complete flow can be tested without personal uploads. Read the relevant [milestone contract](docs/implementation-roadmap.md) before implementation.

## Status

At handoff, the inspected `main` revision (`44442809f8de71ee6fba8855a1958c28e7dd0040`) contains planning files only. A separate temporary Inkwell prototype demonstrated parts of the flow, but its source was not imported into this repository, its tests are not repository test results, and no deployment was completed. A concurrently running Codex task may have additional unpushed work; inspect it before starting over.

## Safety and privacy

Private repository. Never commit credentials, handwriting uploads, generated fonts or user PDFs. No public deployment or paid services without owner approval.
