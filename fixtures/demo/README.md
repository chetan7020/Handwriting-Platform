# Synthetic demo fixtures

These files are test inputs and product seed data, not a running application or completed test suite. They contain no real handwriting or private notes.

| File                     | Use                                                    |
| ------------------------ | ------------------------------------------------------ |
| sample-note.txt          | Original synthetic Inkwell note, UTF-8 and LF newlines |
| default-style.v1.json    | Explicit-unit style settings; reproducible seed 42     |
| capture-template.v1.json | Historical 76-character grid and drawing-pad geometry  |
| layout-cases.v1.json     | Starter edge cases and intended assertions             |
| manifest.json            | Provenance, asset gaps and interpretation              |

The prototype note was 1,531 characters before a terminal newline and produced three pages with Caveat and the prototype layout. Exact production pagination depends on real font metrics and shaping; measure it. For a guaranteed multi-page stress test, repeat the fixture within resource limits until at least three pages render, record repeats and canonical input, and verify the resulting PDF.

No font binaries are supplied by this documentation handoff. During M1 obtain a legally usable TTF, retain its license/source/hash and document any modifications. The historical demo choices were Caveat, Kalam and Patrick Hand. Do not use a user's handwriting as a redistributable test fixture.

The capture metadata describes pixel coordinates used by an experiment. M3 must add a printable physical A4 representation, reliable template version/alignment handling, correction and validated TTF generation. Generate filled synthetic sheets with the licensed font to test plumbing; that does not demonstrate real handwriting fidelity.

No visual golden is approved. Generate preview/PDF fixtures from the new renderer, perform structural and layout checks, then request the actual visual/printed review at the designated milestone.
