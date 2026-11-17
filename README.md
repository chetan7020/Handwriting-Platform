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

## Status

Planning/bootstrap only. No running product, tests, or deployment have been verified yet.

## Safety and privacy

Private repository. Never commit credentials, handwriting uploads, generated fonts or user PDFs. No public deployment or paid services without owner approval.
