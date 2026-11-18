# M2 layout and preview

M2 extends the existing version-1 document and style contracts. M1 inputs
remain valid. Unsupported versions, unknown fields and values outside the
contract are rejected. The prototype fixture with `schemaVersion`, `units`
and `settings` remains historical input. See the canonical schemas in
`packages/document-schema` and `packages/style-schema`.

| Setting                            | Default              | Supported behavior                                                          |
| ---------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| `paper`, `ruling`                  | `A4`, `plain`        | A4 with plain or ruled paper                                                |
| `paperColor`, `inkColor`           | `#ffffff`, `#182536` | White or ivory paper, RGB hex ink, canonical lowercase                      |
| `marginMm`                         | 20                   | 5–50 mm per edge                                                            |
| `fontSizePt`, `lineHeight`         | 12, 1.5              | 6–72 pt and a 1–3 line-height multiplier                                    |
| `letterSpacingPt`, `wordSpacingPt` | 0, 0                 | 0–2 pt between shaped clusters and 0–6 extra pt after a whitespace cluster  |
| `paragraphSpacingPt`               | 0                    | 0–24 pt between consecutive paragraph blocks                                |
| `marginLine`, `pageNumbers`        | false, false         | Optional guide left of the content margin and outlined digits in the footer |
| `variation`, `seed`                | 0, 0                 | Strength from 0–1 and an unsigned 32-bit seed                               |

Paragraphs normalize CRLF and CR to LF and keep leading spaces, tabs and
explicit blank lines. Tabs display as one space. Wrap at whitespace with
punctuation attached. Oversized words break at grapheme boundaries and each
line is shaped in context. An explicit `{"type":"page-break"}` always starts
a page, including at the beginning, end, or after another break. A paragraph
starts a new line. Its optional extra gap applies when it follows another
paragraph on the same page. Empty documents yield one blank page.

Rustybuzz applies the selected Latin font's OpenType defaults. Tracking is
added after a cluster's final glyph, preserving internal cluster positions
and advances. Negative tracking, custom rotation and random alternate glyph
substitution are outside M2. Diagnostics report the effective shaping
behavior and the disabled alternate mechanism.

At strength 1 a deterministic line shift can use up to 1.2 pt horizontally
and 1.4 pt vertically. The limits shrink with strength and the actual spare
geometry measured after shaping. Each line stays within its own reserved
slot, and no individual glyph moves relative to its cluster or neighboring
glyphs. A zero-strength render has identical page placement for every seed.
Seed still contributes to style identity. The rule grid is drawn underneath
the text. The guide and numbers sit outside the content box, and outlined
numbers leave extracted document text intact.

## Preview and validation

From the repository root with Rust, Python, qpdf and Poppler available:

```sh
cargo fmt --manifest-path engine/renderer/Cargo.toml --check
cargo clippy --locked --all-targets --manifest-path engine/renderer/Cargo.toml -- -D warnings
cargo test --locked --manifest-path engine/renderer/Cargo.toml
cargo build --release --locked --manifest-path engine/renderer/Cargo.toml
python3 scripts/verify-renderer.py engine/renderer/target/release/renderer artifacts/m1-regression
python3 scripts/verify-layout.py engine/renderer/target/release/renderer artifacts/m2-review
```

For a controlled PDF produced by this renderer, run
`python3 scripts/render_preview.py export.pdf artifacts/preview`. Choose a
new directory on each run. The tool rasterizes the PDF itself and validates
the page order, A4 dimensions and PNG pixel sizes. Its manifest includes
the export SHA-256 so consumers can match previews to the correct revision.
The script is a local tool. Worker isolation and browser delivery are later
milestones.

| Run on 18 November 2026                                          | Observed result                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First schema and renderer acceptance runs against M1             | Two new schema and two new renderer tests failed on unknown options or block types. The preview acceptance verifier separately reached the expected missing-command failure.                                                     |
| `npm run lint && npm run typecheck && npm test && npm run build` | Passed, with 7 Node bootstrap tests and 10 Vitest tests.                                                                                                                                                                         |
| Locked Rust checks above                                         | Formatting, Clippy, all 7 tests and the release build passed.                                                                                                                                                                    |
| `verify-renderer.py` regression                                  | 8 A4 pages passed qpdf 12.2.0 and Poppler checks, including the text order and TrueType subset.                                                                                                                                  |
| `verify-layout.py`                                               | qpdf 12.2.0 found no syntax or stream encoding errors in the 3-page demo, 1-page short note, 2-page boundary case, or 1-page fallback case. For all 7 pages, extracted text, preview dimensions and the source PDF hash matched. |
| Visual review                                                    | Inspected the 7-page contact sheet under `artifacts/m2-final/`. Golden image approval and print quality review remain pending.                                                                                                   |

The fixture PDFs, their PNGs and manifests are generated locally and ignored
by Git. M3 uses these stable layout and font boundaries for capture-to-font
work.
