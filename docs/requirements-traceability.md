# Requirements traceability

Baseline: repository implementation was not visible at the inspected main revision. Fill this table using the current Codex task's actual code/tests. Historical prototype observations are evidence for design only and do not mark requirements complete.

| Requirement | Acceptance home | Required repository evidence                                   | Status at handoff                                                                                                                                      |
| ----------- | --------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DOC-001     | M4, M5          | input/schema/encoding/limit tests; .txt upload E2E             | Playwright verified valid UTF-8 import, invalid UTF-8 preserving drafts, reload and export. Local API limits also passed.                              |
| DOC-002     | M1, M2, M5      | whitespace/content-order/layout cases                          | M2 schema and CLI tests verify line ending normalization, blank lines, explicit page breaks and ordered text.                                          |
| FONT-001    | M1              | licensed TTF, embedded/vector PDF, diagnostics                 | M1 Kalam Regular OFL TTF is pinned and embedded as a vector TrueType subset.                                                                           |
| FONT-002    | M3              | versioned printable A4 template and geometry tests             | Browser downloaded the authenticated, versioned A4 template. PDF structure and 76-cell geometry were verified in M3.                                   |
| FONT-003    | M3              | alignment/extraction/correction tests and warnings             | Browser and local HTTP tests verified selective correction. The phone-photo regression and isolated capture verified 76/76 synthetic coverage.         |
| FONT-004    | M3              | generated TTF, cmap/metrics checks, render smoke test          | Browser verified corrected and partial captured fonts, including numbered preview and PDF export. Print approval pending.                              |
| STYLE-001   | M2              | versioned validated schema and canonicalization tests          | M2 version-1 document/style schema tests cover defaults, physical spacing, color canonicalization and invalid values.                                  |
| STYLE-002   | M2, M5          | settings/layout bounds and UI integration                      | M2 geometry tests and local PDF verifier cover ruled/plain A4, ink, spacing, margins, decorations and seeded shifts.                                   |
| RENDER-001  | M1, M2          | ≥3 pages; bounds; content integrity; qpdf; raster review       | M1 eight-page regression and four M2 fixtures passed qpdf. Bounds tests passed, print review pending.                                                  |
| RENDER-002  | M1, M2, M3      | shaping/cluster/feature/fallback assertions                    | M2 cluster-preserving tracking and M3 opt-in OpenType alternates passed renderer integration. Unsupported features warn or are rejected as documented. |
| RENDER-003  | M1, M2          | canonical diagnostics equality; seed variation; zero variation | M2 same-seed, changed-seed and zero-variation layout comparisons passed at boundary settings.                                                          |
| RENDER-004  | M2, M5          | same renderer output for preview/export; revision alignment    | Playwright verified PDF-derived previews, page navigation, zoom and invalidation after draft edits.                                                    |
| JOB-001     | M4              | idempotency, lifecycle, retry/crash/cancel integration         | M4 licensed-render integration verifies Redis dispatch, concurrent idempotency, retry, cancellation, crash and abandoned artifact cleanup.             |
| SEC-001     | M3, M4, M6      | upload/process limits, private storage, tenant access tests    | Local capture and render integration verified owner scope and network-disabled Docker processing. Pinned MinIO and production identity remain pending. |
| DEMO-001    | M1, M5          | synthetic fixtures plus licensed bundled font, demo E2E        | Playwright generated and downloaded the licensed three-page demo. qpdf passed.                                                                         |

For every implementation update record test path/ID, exact command, commit, observed result (pass/fail/skipped/not-run), artifact and review status. Link to CI only after observing the result. Do not mark all cells pass because one happy-path PDF downloaded.

Synthetic fixture checks executed during this documentation handoff only validate JSON, alphabet/template geometry and local document links. They do not test the application or font/renderer pipeline.

[M1 commands, observed output and artifact locations](development/renderer-m1.md) cover the renderer entries above.

[M2 verification commands and observed results](development/layout-m2.md) cover the layout and preview entries above.

[M3 verification commands and observed results](development/capture-m3.md) cover the capture and font entries above.

[M4 private render API, integration commands and status](development/backend-m4.md) cover the backend entries above.

[Private capture profile and browser checks](development/web-capture.md) extend the local M4/M5 evidence.

[M6 request admission and privacy evidence](development/release-privacy.md) covers local HTTP and durable job limits.

[M6 local backup and restore drill](development/local-recovery.md) verifies owner scope and recovery integrity for PostgreSQL and S3-compatible assets.

[M6 service readiness, release checks and print evidence](development/release-checks.md) document the local verification and pending release gates.
