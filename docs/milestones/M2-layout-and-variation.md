# M2 contract — layout, paper and natural variation

Prerequisites: M1 renderer with known font metrics, structural checks and reproducible setup. Read UX/style contract and existing tests. Trace STYLE-001/002 and RENDER-001/002/003/004.

## Scope

Versioned style/document contracts; paragraph and line breaking; whitespace policy; plain/ruled A4; ink, margins, size and spacing; seeded bounded variation; canonical diagnostics; previews derived from exported renderer output.

## Acceptance

- M2-AC-01: Shared schemas define units, defaults, allowed values, bounds, effective font features and migration/rejection of unsupported versions.
- M2-AC-02: Specify CRLF normalization, tabs, leading spaces, multiple blank lines, explicit page breaks and oversized words. Tests demonstrate content order and no dropped/duplicated text.
- M2-AC-03: Keep shaping clusters intact. Alternates/tracking and placement remain compatible with advances and layout.
- M2-AC-04: Equal canonical document, font version, style and seed yield equal diagnostic layout. Changed seed changes permitted marks; zero variation disables random changes.
- M2-AC-05: Variation is bounded by actual glyph geometry and content boxes; detect/prevent clipping and unacceptable overlaps at minimum/maximum settings.
- M2-AC-06: Paper lines, guides and numbers do not obscure text; PDF/preview page counts, dimensions and content agree.
- M2-AC-07: Generate all pages of visual fixtures, including three-page demo, short note, boundary stress and missing-glyph cases. Establish golden images only after owner/human review; keep unapproved fixtures explicitly unapproved.
- M2-AC-08: Relevant schema, property, layout, PDF structural and regression tests execute; document failures/skips and update traceability.

Letter, dotted paper, custom rotation and export history are useful extensions; implement only after A4 core passes and record scope. Existing fixture defaults are starting inputs, not an approved final visual identity. Next: M3.
