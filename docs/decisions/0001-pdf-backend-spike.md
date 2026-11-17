# ADR 0001: defer the PDF backend choice to an executable M1 spike

Status: accepted experiment plan; no backend selected or benchmark claimed.

Keep a dependency-light Rust CLI boundary in M0. Do not add Cairo/FreeType
until a working proof demonstrates that their native build cost is worthwhile.
M1 compares `printpdf`, `pdf-writer`, and Cairo using the same licensed TTF,
canonical paragraphs, style and seed. Use Rustybuzz shaping for each candidate.

Measure cold build time, binary size, render time, peak RSS, PDF size, glyph
coverage, searchable text, vector paths and cross-platform build friction on
Linux CI and Windows/WSL where available. Record versions, commands, inputs,
font license, and actual results; unavailable platforms remain unverified.

Required fixture: at least three A4 pages containing blank lines, punctuation,
long paragraphs and missing-glyph cases. Validate with `qpdf --check`, compare
canonical layout diagnostics for identical seeds, rasterize with `pdftoppm`,
and obtain owner review of previews/printed output. No automatic approval of
golden images. Compare output quality before speed; reject clipping or broken
shaping. Select a backend only after publishing the evidence in a follow-up ADR.

M0 deliberately emits health diagnostics only; it does not create a PDF or
claim to fulfill RENDER-001/002/003. This avoids prematurely committing to an
untested backend while preserving the documented worker/subprocess boundary.
