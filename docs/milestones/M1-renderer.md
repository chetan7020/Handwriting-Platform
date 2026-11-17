# M1 contract — renderer proof of concept

Prerequisites: inspect M0 code and actual test evidence; read AGENTS, requirements, architecture, testing, handoff and ADR 0001. Do not depend on an issue body.

## Scope

Build the smallest runnable Rust CLI that consumes canonical document/style JSON and a controlled, licensed TTF, produces vector-first A4 PDF and canonical layout diagnostics. Keep Node orchestration boundaries. Compare the practical PDF/shaping approaches before fixing a backend. Do not implement custom handwriting font generation yet.

## Acceptance

- M1-AC-01: Pin a redistributable demo font, license, source/provenance and file hash. No font from a real user in Git.
- M1-AC-02: Shape Unicode into glyphs/clusters with advances/offsets; preserve valid kerning/ligature behavior for supported features. Unsupported glyphs warn or use a documented fallback.
- M1-AC-03: Render a fixture of at least three A4 pages. Every expected text segment appears once in order; long words and boundary cases remain inside content bounds.
- M1-AC-04: Emit diagnostics with physical units, canonical input/font/renderer identity and deterministic glyph/cluster placement.
- M1-AC-05: qpdf --check passes for generated PDFs; record tool version and actual output. Rasterize all fixture pages with pdftoppm or mutool. If a required tool is unavailable, report not-run, not pass.
- M1-AC-06: Compare PDF text extraction with source (document any justified limitations) and confirm font embedding/vector paths. Do not infer these from a filename or PDF byte size.
- M1-AC-07: Record the backend decision, build/runtime limitations, Windows/WSL/Linux setup and measured performance; do not fabricate comparisons.
- M1-AC-08: Write relevant tests first, observe intended failures, implement, rerun and update traceability. Provide artifacts for visual review; no automatically approved golden baseline.

## Tests and evidence

Cover empty input, paragraphs/newlines, punctuation, very long unbroken text, missing glyphs, page dimensions, content bounds and deterministic repeated input. Assert diagnostics and parsed PDF structure, not raw-byte equality alone. Include exact commands, result statuses, artifact locations, font license/hash, branch/commit and remaining risks in a PR.

Done means a reproducible renderer proof, not SaaS completion, perfect handwriting matching, or approved print quality. Next: M2 layout/variation.
