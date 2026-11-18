# Documentation-driven TDD strategy

## Workflow

1. Choose one requirement ID from docs/product-requirements.md.
2. Write measurable acceptance criteria and map to test IDs in the feature spec.
3. Write tests; run them and confirm they fail for the intended reason.
4. Implement; run relevant unit/integration/property tests until green.
5. Refactor; run regression suite and update requirements traceability.
6. For rendering, generate preview PNGs and compare with human-approved baselines.
7. Review implementation independently before merging.

## Tools

- Rust: cargo test, proptest, insta snapshots.
- Python: pytest, Hypothesis, fontTools validation.
- NestJS/Node: Vitest, Supertest, isolated PostgreSQL/Redis integration tests.
- React: Vitest, React Testing Library.
- End-to-end: Playwright.
- PDF: qpdf --check; pdftoppm or mutool draw; Pillow/OpenCV visual diffs.

## Critical cases

- RENDER-001: long text, blank lines, page boundaries, margins, page dimensions, no clipping.
- RENDER-002: punctuation, unsupported glyphs, Unicode shaping and fallback.
- RENDER-003: identical seed/input gives identical canonical layout; disabled variation yields stable glyph positions; configured bounds never exceeded.
- FONT-003/004: skewed, rotated, shadowed, low-resolution and missing-cell scans; reject invalid fonts and warn on missing glyphs.
- JOB-001: duplicate jobs, cancellation, retries, process crashes and artifact cleanup.
- SEC-001: cross-tenant access, malicious uploads, decompression/image bombs, path traversal and signed URL expiration.

## Gates

Fast: formatting, type checking, unit tests. Full: integration/property tests and PDF structural checks. Release: visual regression, E2E, security review and manually approved printed samples.

Never automatically approve changed golden images. Do not compare raw PDF bytes as a substitute for layout validation. Record actual executed commands/results in each PR.

## Current evidence and fixtures

Start with [requirements traceability](requirements-traceability.md) and [synthetic demo fixtures](../fixtures/demo/README.md). Preserve a red/green execution record per milestone. The [historical prototype record](prototype-session-record.md) reports earlier checks with pruned inputs; it is not current repository or CI evidence.

Test style/font coverage separately from image quality; include feature availability, cluster boundaries, glyph metrics, actual outline bounds and preview/export revision agreement. A synthetically generated capture sheet tests plumbing only, not matching a real person's handwriting.

Browser tests must verify text-file upload, template upload/correction/font generation, persistence/reload, settings, pagination, PDF download, errors and mobile access. Mark unavailable checks explicitly. Do not promote the surviving prototype screenshot to an approved golden image.
