# M3 contract — handwriting capture to reusable font

Prerequisites: proven renderer using a licensed TTF and stable style/layout contracts. Trace FONT-002/003/004, SEC-001 and RENDER-002. Keep Python pipeline isolated and invoked by Node worker/CLI boundaries.

## Scope

Versioned printable A4 capture template, image preprocessing, alignment/cell detection, glyph extraction and correction, outline/vector generation, Unicode/metrics construction, validated reusable TTF, and renderer smoke output.

## Acceptance

- M3-AC-01: Template declares exact supported characters, geometry, baseline, version and alignment markers. Generate printable PDF and image forms from one definition.
- M3-AC-02: Validate signature, decode, file/pixel dimensions and resource limits. Reject malformed or incompatible captures with useful instructions.
- M3-AC-03: Detect/correct supported rotation/perspective/crop cases or give an explicit recapture path. Do not assume an arbitrary phone photo is already aligned.
- M3-AC-04: Extraction produces character mapping, source-cell reference, coverage and confidence/warnings. Missing/poor cells can be corrected and regenerated without losing good captures.
- M3-AC-05: Build a real TTF with cmap, unitsPerEm, glyph outlines, baseline/ascender/descender/advance metrics and appropriate names/version. Validate and render it through M1/M2.
- M3-AC-06: Support a documented alternate mechanism; reject unavailable font-feature toggles. Do not randomly replace characters inside shaping clusters.
- M3-AC-07: Test clean, skewed, shadowed, low-resolution, blank, missing-cell and malformed synthetic inputs; document limits on real samples. No perfect-matching or freeform-training claim.
- M3-AC-08: qpdf/font validation and multi-page render smoke checks execute. Real handwriting quality/printed acceptance remains pending human review unless actually approved.

Raster sample styles may be a labeled fallback. They do not complete FONT-004. Sample-derived fonts are private assets in object storage, never committed. Exportable font downloads require an explicit product/ownership choice; reusable in-app profiles are required. Next: M4.
