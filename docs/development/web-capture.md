# Browser capture and export checks

The authenticated editor can download the versioned A4 capture template
and submit a PNG or JPEG. The review panel displays job state, coverage,
cell warnings and correction results. Uploads create immutable profile
versions. A ready version can be selected as the font for the current
note. Missing glyphs produce a visible fallback message on the rendered
preview. Unlock after a reload to see stored private profiles again.

Start from the [local capture profile setup](capture-profiles.md) and build
the frontend and backend with `npm run build`. With Chromium, qpdf and
Poppler available, set the following in an isolated local shell:

```sh
HANDWRITING_WEB_BROWSER=1 \
HANDWRITING_CHROMIUM=/usr/bin/chromium \
HANDWRITING_SYNTHETIC_CAPTURE=/absolute/path/to/synthetic.png \
HANDWRITING_TEMPLATE_PDF=/absolute/path/to/template.pdf \
node scripts/smoke-backend-local.mjs
```

Use the optional S3 emulator variable from the backend smoke documentation
when the pinned MinIO service is unavailable. The harness starts loopback
processes and generates disposable test identities. Playwright drives
the built site through Vite preview. It records screenshots and synthetic
PDF downloads in an ignored artifacts directory.

The editor copies no real capture into the repository. Tests use the
licensed synthetic capture fixture. Printed quality, real handwritten
samples, broader accessibility review and private release remain pending.

## Observed results

On 18 November 2026, Chromium drove the built app with local PostgreSQL,
Redis, an S3 emulator and the isolated capture runtime. The test validated a
three-page demo download and a one-page custom-font download with qpdf. Poppler
confirmed the custom font was embedded and recovered the imported text. The
test also verified page navigation, zoom, stale export invalidation, invalid
UTF-8 preserving the draft, valid import and tab reload, template download,
76/76 synthetic capture coverage, selective correction and profile reuse.
The 390 px view fit without page-level horizontal overflow and accepted keyboard
focus on the render action. Desktop and mobile screenshots were inspected.
The run wrote the synthetic PDFs and screenshots under `artifacts/web-final/`.

All 20 Node tests, 7 Rust tests and 7 Python tests passed. The local profile
test separately verified cross-owner denial and isolated rendering with the
selected font. Node lint, type checking, formatting and workspace builds passed.

## Numbered preview with an incomplete captured font

A ready profile can legitimately lack a digit. A synthetic sheet with digit
`1` omitted produced a 75/76 profile. With page numbering enabled, the original
renderer exited with `page numbers require a font containing ASCII digits`
for a 39-word note. This explains one reproducible path for the generic render
message. The Windows report's exact job error and options remain unverified.

The renderer uses the bundled Kalam face for page numbers when the selected
font lacks any digit. The selected handwriting profile still renders the note.
The workspace reports allowlisted render errors and a job reference.

`HANDWRITING_RENDERER=engine/renderer/target/release/renderer
services/font-generator/.venv/bin/pytest -q services/font-generator/tests`
passed all 10 tests with qpdf and Poppler on PATH. The new test checked the PDF,
the embedded captured font, unchanged extracted text, and a nonblank raster
footer matching a Kalam reference. The Rust suite passed all seven tests.
Node lint, typecheck, 37 tests and the workspace build passed. A separate
Chromium run using the local trial startup, rebuilt isolation image, and the
75/76 profile successfully generated the numbered preview and downloaded a
qpdf-validated PDF. Only synthetic local artifacts were generated.
