# Requirements traceability

Baseline: repository implementation was not visible at the inspected main revision. Fill this table using the current Codex task's actual code/tests. Historical prototype observations are evidence for design only and do not mark requirements complete.

| Requirement | Acceptance home | Required repository evidence                                   | Status at handoff                                                                                          |
| ----------- | --------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| DOC-001     | M4, M5          | input/schema/encoding/limit tests; .txt upload E2E             | Not verified                                                                                               |
| DOC-002     | M1, M2, M5      | whitespace/content-order/layout cases                          | M1 CLI tests preserve normalized line breaks, paragraph boundaries and ordered line text.                  |
| FONT-001    | M1              | licensed TTF, embedded/vector PDF, diagnostics                 | M1 Kalam Regular OFL TTF is pinned and embedded as a vector TrueType subset.                               |
| FONT-002    | M3              | versioned printable A4 template and geometry tests             | Not verified                                                                                               |
| FONT-003    | M3              | alignment/extraction/correction tests and warnings             | Not verified                                                                                               |
| FONT-004    | M3              | generated TTF, cmap/metrics checks, render smoke test          | Not verified; historical raster style does not qualify                                                     |
| STYLE-001   | M2              | versioned validated schema and canonicalization tests          | Not verified                                                                                               |
| STYLE-002   | M2, M5          | settings/layout bounds and UI integration                      | Not verified                                                                                               |
| RENDER-001  | M1, M2          | ≥3 pages; bounds; content integrity; qpdf; raster review       | M1 bounds assertions and independent validation of an 8-page A4 PDF passed. Owner print review pending.    |
| RENDER-002  | M1, M2, M3      | shaping/cluster/feature/fallback assertions                    | M1 Latin shaping and fi cluster assertions passed. Missing glyph fallback and extracted PDF text verified. |
| RENDER-003  | M1, M2          | canonical diagnostics equality; seed variation; zero variation | M1 repeated canonical layout matched, including hashes and positions. Variation is deferred to M2.         |
| RENDER-004  | M2, M5          | same renderer output for preview/export; revision alignment    | Not verified                                                                                               |
| JOB-001     | M4              | idempotency, lifecycle, retry/crash/cancel integration         | Not verified                                                                                               |
| SEC-001     | M3, M4, M6      | upload/process limits, private storage, tenant access tests    | Not verified                                                                                               |
| DEMO-001    | M1, M5          | synthetic fixtures plus licensed bundled font, demo E2E        | M1 synthetic fixture and licensed font passed local CLI verification. Web demo E2E pending.                |

For every implementation update record test path/ID, exact command, commit, observed result (pass/fail/skipped/not-run), artifact and review status. Link to CI only after observing the result. Do not mark all cells pass because one happy-path PDF downloaded.

Synthetic fixture checks executed during this documentation handoff only validate JSON, alphabet/template geometry and local document links. They do not test the application or font/renderer pipeline.

[M1 commands, observed output and artifact locations](development/renderer-m1.md) cover the renderer entries above.
