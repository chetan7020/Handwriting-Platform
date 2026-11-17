# Product requirements (v0.1)

## Goal

Generate realistic, printable handwritten notes from digital text, using a reusable font derived from a person's handwritten paper samples. Quality and legibility take priority over feature count.

## MVP user journey

1. User opens the application and can test it immediately using seeded demo text and a bundled appropriately licensed handwriting font.
2. User can paste text or upload UTF-8 .txt (additional formats are later scope).
3. User can choose A4 plain or ruled paper, margins, ink color, font size, line spacing, and natural variation strength.
4. User previews pages, requests PDF generation, and downloads a valid multi-page PDF.
5. User can download a printable capture template, upload a photo/scan, inspect glyph extraction warnings, and generate/select a handwriting profile.
6. User can regenerate with the same seed and get the same rendered page content/placement.

## Functional requirements

- DOC-001: Accept text input and UTF-8 .txt uploads with clear size and encoding errors.
- DOC-002: Preserve paragraphs, whitespace policy and explicit newlines according to documented layout rules.
- FONT-001: Render with an existing TTF before attempting custom font generation.
- FONT-002: Provide printable A4 glyph-capture template covering supported Latin letters, digits and common punctuation.
- FONT-003: Preprocess photo/scan, detect template cells, extract glyphs and report low-confidence cells.
- FONT-004: Build and validate a reusable TTF, including Unicode mapping and font metrics; allow correction/re-upload of failed cells.
- STYLE-001: Versioned style schema with explicit physical units, defaults and bounds.
- STYLE-002: Support plain/ruled A4 paper, ink color, margins, font size, line spacing and deterministic natural variation.
- RENDER-001: Produce valid, vector-first multi-page PDF with no text outside printable margins.
- RENDER-002: Correctly shape text before applying constrained per-glyph variation; missing glyphs yield visible warnings or a defined fallback.
- RENDER-003: Same canonical input, font, style and seed produces the same glyph selection and layout.
- RENDER-004: Generate preview images from the same render pipeline as export.
- JOB-001: Long-running font generation/rendering runs in background jobs with progress, retries and idempotency.
- SEC-001: Uploaded scans, fonts, documents and PDFs remain private to their owner; enforce validation and bounded resource use.
- DEMO-001: Provide sample text and a licensed demo font to exercise the workflow without a user upload.

## Non-goals for MVP

Payments, subscriptions, mobile native app, advanced DOCX import, handwriting OCR/transcription, math/diagrams, complex-script handwriting synthesis, AI model training, photorealistic ink physics and collaboration.

## Quality acceptance

- Export at least a three-page A4 document without clipping or missing content using the bundled demo font.
- Confirm PDF structure with qpdf and rasterize pages with pdftoppm/mutool for visual regression.
- Same seed produces identical canonical layout output; different seeds may vary while remaining readable.
- Font extraction failures are surfaced; users are never told a poor scan generated a perfect match.
- A real human reviews preview and printed sample before marking handwriting quality accepted.

## Open technical risks

Handwriting realism with single glyph per character; glyph segmentation and baseline metrics; licensing of demo fonts; cross-platform native dependencies; preserving selectable/searchable text alongside custom glyph variation. Resolve with experiments rather than assumptions.

## Session handoff and interaction detail

Read [Codex handoff](codex-handoff.md), [UX/style contract](ux-and-style-contract.md), [API contract](api-contract.md), and [prototype evidence](prototype-session-record.md). Synthetic inputs are in [fixtures/demo](../fixtures/demo/README.md).

The required reusable style is intended to become a validated TTF/OTF-backed profile. Direct letter drawing, alternate samples, profile coverage/correction and style backup are useful interaction patterns. A raster-only sample style can demonstrate the flow but must be labeled and cannot complete FONT-004.

MVP priority remains A4, Latin supported set, UTF-8 text and reliable multi-page output. Letter/dotted paper, .md-as-plain-text, export history and additional UI refinements are extensions after core acceptance. Ligatures/contextual alternates/kerning must be preserved when supported; do not advertise controls the selected font cannot implement. Unsupported scripts require visible feedback, not silent loss.

Quality acceptance is separate from feature implementation. A historical preview/download is not a current golden-image, print-quality, security or deployment pass.
