# Synthetic print review packet

Build the release renderer and run the packet builder with a new local output
directory. The optional input is a synthetic custom-font PDF produced by the
browser or native capture integration tests.

```sh
cargo build --release --locked --manifest-path engine/renderer/Cargo.toml
python3 scripts/prepare-print-review.py engine/renderer/target/release/renderer \
  artifacts/print-review --capture-pdf artifacts/web-final/capture-export.pdf
```

The packet keeps each PDF and every preview page together, with a JSON index
of page counts, PDF hashes, the renderer hash, checkout commit, tool version
and elapsed time. The existing layout verifier checks A4 dimensions, ordered
text, structure and preview agreement for the four Kalam fixtures. The packet
builder additionally checks embedded fonts, Unicode maps, page order and
preview identity for every included PDF. The capture attachment is structurally
and visually checked with the same preview path.

On 18 November 2026 the initial command failed because the packet builder
was absent. The implemented command completed in 2.948 seconds on local
x86-64 Linux with qpdf 12.2.0. It produced eight A4 pages across five PDFs.
All pages were rasterized and the contact sheet was reviewed. The output was
saved under `artifacts/m6-print-review/`.

The generated checklist and index always record approval as pending.
Print at actual size on A4 and record paper, printer, measured margins,
legibility, fallback and page order. Physical print approval and an approved
golden baseline remain pending.
