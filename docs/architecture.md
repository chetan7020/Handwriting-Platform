# Architecture (v0.1)

## Modules

- apps/web: React + TypeScript + Vite; TanStack Query for server state, Zustand for local editor state.
- apps/api: NestJS REST, Zod validation, Prisma/PostgreSQL; modules for documents, profiles, styles, jobs, assets and access control.
- apps/worker: Node.js BullMQ processors, orchestrates Rust renderer and Python font generation as isolated subprocesses.
- engine/renderer: Rust CLI taking canonical JSON + font path + style JSON, producing PDF and machine-readable layout diagnostics.
- services/font-generator: Python/OpenCV/fontTools template preprocessing, extraction, vectorization, font building and validation.
- packages/document-schema, packages/style-schema: versioned contracts shared through JSON schema or generated types.
- Local infrastructure: Docker Compose with PostgreSQL, Redis and MinIO.

## Processing

Web -> REST API -> Postgres metadata + object storage -> BullMQ -> worker -> Rust/Python subprocess -> validation -> object storage -> authorized download.

## Renderer stages

Canonical blocks -> Unicode shaping (Rustybuzz spike) -> glyph selection -> seeded bounded variation -> line/page layout -> page composition -> vector-first PDF + optional selective texture -> preview rasterization.

The PDF drawing backend is an explicit early architecture decision: benchmark available Rust PDF libraries and Cairo integration for vector paths, font handling, text extraction, Windows/WSL/cloud builds and print quality. Do not commit to a native dependency without a working proof of concept.

## Data model (initial)

User, Document, HandwritingProfile, FontAsset, GlyphVariant, Style, RenderJob, GeneratedPdf. Files live in S3-compatible storage, not PostgreSQL or local server disk.

## Trust boundaries

Treat scans, fonts, text uploads and render configurations as untrusted. Bound file sizes, pixels, page counts, CPU time and subprocess memory. Avoid global font installation. Isolate file processing; enforce per-user authorization on every object.

## Deployment

First prove the pipeline locally/cloud CI; then use private access-controlled hosting. No public URL or paid infrastructure until explicitly approved.

## Prototype boundary and contracts

The independent Inkwell experiment used browser-local PNG glyph styles and a pdf-lib/fontkit backend on a Node-compatible Workers runtime. It was never deployed and is not the production Node API/native pipeline. Preserve the agreed direction unless the measured M1 decision requires an explicitly documented change.

See [ADR 0001](decisions/0001-rendering-and-prototype-boundary.md), [API contract](api-contract.md) and [style contract](ux-and-style-contract.md). Production previews should derive from final renderer output; browser canvas/font metrics alone are not a correctness guarantee. Every artifact must carry source revisions/hashes and belong to its authorized owner.
