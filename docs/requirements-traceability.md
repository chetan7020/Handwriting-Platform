# Requirements traceability

Baseline: repository implementation was not visible at the inspected main revision. Fill this table using the current Codex task's actual code/tests. Historical prototype observations are evidence for design only and do not mark requirements complete.

| Requirement | Acceptance home | Required repository evidence                                   | Status at handoff                                                                                                                                      |
| ----------- | --------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DOC-001     | M4, M5          | input/schema/encoding/limit tests; .txt upload E2E             | M4 local API integration validates canonical documents, immutable revisions, UTF-8 text and upload limits. Browser E2E pending.                        |
| DOC-002     | M1, M2, M5      | whitespace/content-order/layout cases                          | M2 schema and CLI tests verify line ending normalization, blank lines, explicit page breaks and ordered text.                                          |
| FONT-001    | M1              | licensed TTF, embedded/vector PDF, diagnostics                 | M1 Kalam Regular OFL TTF is pinned and embedded as a vector TrueType subset.                                                                           |
| FONT-002    | M3              | versioned printable A4 template and geometry tests             | M3 PDF, PNG and JSON come from one 76-cell template. qpdf and A4 dimensions verified.                                                                  |
| FONT-003    | M3              | alignment/extraction/correction tests and warnings             | M3 synthetic clean and distorted capture, coverage, missing markers and per-cell correction tests passed.                                              |
| FONT-004    | M3              | generated TTF, cmap/metrics checks, render smoke test          | M3 deterministic TTF, cmap, outline and metric checks passed. Generated font rendered three A4 pages with qpdf and extraction checks.                  |
| STYLE-001   | M2              | versioned validated schema and canonicalization tests          | M2 version-1 document/style schema tests cover defaults, physical spacing, color canonicalization and invalid values.                                  |
| STYLE-002   | M2, M5          | settings/layout bounds and UI integration                      | M2 geometry tests and local PDF verifier cover ruled/plain A4, ink, spacing, margins, decorations and seeded shifts.                                   |
| RENDER-001  | M1, M2          | ≥3 pages; bounds; content integrity; qpdf; raster review       | M1 eight-page regression and four M2 fixtures passed qpdf. Bounds tests passed, print review pending.                                                  |
| RENDER-002  | M1, M2, M3      | shaping/cluster/feature/fallback assertions                    | M2 cluster-preserving tracking and M3 opt-in OpenType alternates passed renderer integration. Unsupported features warn or are rejected as documented. |
| RENDER-003  | M1, M2          | canonical diagnostics equality; seed variation; zero variation | M2 same-seed, changed-seed and zero-variation layout comparisons passed at boundary settings.                                                          |
| RENDER-004  | M2, M5          | same renderer output for preview/export; revision alignment    | M2 Poppler previews match PDF hash, page count and dimensions on all four fixtures. Browser integration pending.                                       |
| JOB-001     | M4              | idempotency, lifecycle, retry/crash/cancel integration         | M4 licensed-render integration verifies Redis dispatch, concurrent idempotency, retry, cancellation, crash and abandoned artifact cleanup.             |
| SEC-001     | M3, M4, M6      | upload/process limits, private storage, tenant access tests    | M4 text render enforces owner scope and private downloads. Capture/profile uploads, isolation and pinned MinIO verification pending.                   |
| DEMO-001    | M1, M5          | synthetic fixtures plus licensed bundled font, demo E2E        | M1 synthetic fixture and licensed font passed local CLI verification. Web demo E2E pending.                                                            |

For every implementation update record test path/ID, exact command, commit, observed result (pass/fail/skipped/not-run), artifact and review status. Link to CI only after observing the result. Do not mark all cells pass because one happy-path PDF downloaded.

Synthetic fixture checks executed during this documentation handoff only validate JSON, alphabet/template geometry and local document links. They do not test the application or font/renderer pipeline.

[M1 commands, observed output and artifact locations](development/renderer-m1.md) cover the renderer entries above.

[M2 verification commands and observed results](development/layout-m2.md) cover the layout and preview entries above.

[M3 verification commands and observed results](development/capture-m3.md) cover the capture and font entries above.

[M4 private render API, integration commands and status](development/backend-m4.md) cover the backend entries above.
