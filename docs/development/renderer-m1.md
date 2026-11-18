# M1 licensed-font renderer

This private development workflow renders synthetic fixtures locally. The Rust
CLI keeps the existing machine-readable `--health` response. A future Node
worker can invoke `render` as a subprocess. The M0 worker still handles its
bootstrap health job.

## Run the proof

Use Rust 1.91.1 from `rust-toolchain.toml`, Python 3.12, qpdf, and the Poppler
commands `pdfinfo`, `pdffonts`, `pdfimages`, `pdftotext` and `pdftoppm` on
PATH. On Debian or Ubuntu, install `qpdf` and `poppler-utils` from signed
distribution packages. Use the same commands inside WSL. On native Windows,
install the Rust MSVC toolchain and its linker plus qpdf and Poppler for
Windows, then use `renderer.exe` as the executable argument below. Linux
x86-64 was verified. WSL and native Windows are unverified.

```sh
cargo fmt --manifest-path engine/renderer/Cargo.toml --check
cargo clippy --manifest-path engine/renderer/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path engine/renderer/Cargo.toml --locked
cargo build --release --manifest-path engine/renderer/Cargo.toml --locked
python3 scripts/verify-renderer.py engine/renderer/target/release/renderer artifacts/m1
```

To render your own synthetic canonical inputs:

```sh
engine/renderer/target/release/renderer render document.json style.json \
  fixtures/demo/fonts/Kalam-Regular.ttf output.pdf layout.json
```

A document uses `{"version":1,"blocks":[{"type":"paragraph","text":"Demo note."}]}`.
The M0 version-1 style schema accepts `{"version":1}` and optional
`marginMm`, `fontSizePt`, `lineHeight`, `inkColor` and `seed`.
M1 accepts plain A4 and zero variation. The historical
`fixtures/demo/default-style.v1.json` describes additional prototype controls.
The verifier writes the canonical M1 style it actually uses.

The renderer normalizes CRLF and CR to LF, preserves paragraph starts and
explicit blank lines, and renders a tab as one space. It wraps on whitespace
and splits overlong tokens at grapheme boundaries. Diagnostic text retains
the original characters of each line. Unsupported characters and scripts
produce a distinct warning and a visible question mark. M1 shapes Latin
left-to-right. Kalam also has Devanagari glyphs, and shaping those is outside
this proof. The seed contributes to the style identity. M2 will use it for
variation.

Diagnostics use points from the upper-left corner. Cluster offsets are UTF-8
byte offsets into the source line. Positions and bounds describe individual
glyphs, and SHA-256 hashes identify the normalized document, effective style,
and supplied font. The renderer caps JSON and font inputs, shaped run size,
and page count. Use controlled static TrueType files. Isolation for uploaded
assets belongs to later milestones.

## PDF backend decision

Use Rustybuzz 0.20.1 with Krilla 0.5.0 for this proof. Krilla sits on
`pdf-writer` and accepts explicit shaped glyph IDs, advances, offsets and
source clusters. Its embedded TrueType subsets and Unicode mappings let the
PDF keep selectable vector text while using the same positions as diagnostics.

Direct `pdf-writer` would require this project to own CID mapping, subsetting
and Unicode mapping. Printpdf provides document-level operations and would
need a separate positioned-glyph and extraction integration spike. Cairo
adds a native graphics/font stack, and the cloud machine has no Cairo or
Cairo-FT development package visible to pkg-config. Only Krilla was built
and benchmarked. The backend choice is scoped to M1 until broader
cross-platform and rendering evidence is available.

## Observed results on 18 November 2026

| Check                                  | Result                                                                                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Red renderer CLI tests against M0      | 3 failed with the M0 usage message.                                                                                                                                                                                                                                |
| Locked Rust renderer tests             | 5 passed, including 2 M0 and 3 M1 tests. The M1 cases cover empty input, line breaks, a Kalam Latin fi cluster, punctuation, unsupported input, repeatability, and A4 pagination with a 600-character token and glyph bounds.                                      |
| Rust formatting, Clippy, release build | Passed. Initial release build took 86.5 seconds including dependency compilation. Release executable was 5,266,272 bytes.                                                                                                                                          |
| qpdf 12.2.0                            | PDF 1.7, unencrypted, not linearized. “No syntax or stream encoding errors found; the file may still contain errors that qpdf cannot detect.”                                                                                                                      |
| Poppler                                | 8 A4 pages. `pdffonts` identified embedded, subset, Unicode-mapped CID TrueType Kalam. `pdfimages -list` found zero images. Extracted text matched the input in order after removing layout whitespace and applying the documented crab-to-question-mark fallback. |
| Raster review                          | Poppler 26.05.0 rasterized all 8 pages at 110 dpi. The final contact sheet was visually inspected for clipping and wrapping. Owner approval, an approved golden baseline and print review remain pending.                                                          |
| Release render                         | 0.050 s in the verifier. A separate run took 0.098 s and reported peak RSS of 8,448 KiB. Final PDF was 22,579 bytes.                                                                                                                                               |
| M0 regressions                         | Node lint, typecheck, build, 7 bootstrap tests and 8 Vitest tests passed. Python Ruff and 2 pytest tests passed. PostgreSQL and Redis were healthy. API health, served web bundle and the Redis/BullMQ health round trip passed locally.                           |
| Full infrastructure smoke              | MinIO build failed because the managed proxy denied a Go module redirect to `storage.googleapis.com`. The object-storage smoke was unrun.                                                                                                                          |

The font license, pinned upstream source, and SHA-256 are recorded with the
[demo font](../../fixtures/demo/fonts/README.md). The local review run used
`artifacts/m1-final/` for the PDF, diagnostic JSON, extracted text, page PNGs,
and contact sheet. The verifier recreates the core artifacts in any chosen
directory. Generated files are ignored by Git.

M2 can extend the layout to ruled paper, stable paragraph spacing, bounded
variation and preview agreement. M1 leaves web and worker integration for
their planned milestones.
