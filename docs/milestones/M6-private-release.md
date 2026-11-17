# M6 contract — quality, privacy and private deployment

Prerequisites: M0–M5 core path with executed test evidence. The owner requested a private deployed prototype and prohibited public publication. Read existing privacy and stop conditions.

## Scope

Resource/isolation hardening, privacy checks, CI/release documentation, bounded observability, backup/recovery, print/performance review, private hosting and verified delivery.

## Acceptance

- M6-AC-01: Review upload/decode/font/process limits, owner authorization, rate/concurrency limits, secret handling and private logs. Exercise malicious and cross-owner cases.
- M6-AC-02: Reproducible install/build/migrations and current CI results are recorded; distinguish local pass from observed CI.
- M6-AC-03: Structurally validate PDFs; rasterize all relevant pages, review visual changes and obtain actual print-quality approval before calling print quality accepted.
- M6-AC-04: Document retention, backups, restore and deletion behavior for profiles, documents, generated fonts/PDFs and temporary files.
- M6-AC-05: Select a feasible hosting setup within authorized cost/access. Private deployment is requested; no public audience change, new paid subscription or unnecessary service. Obtain missing credentials/cost decisions only when required.
- M6-AC-06: Deploy exact tested source privately, verify a successful deployment and literal live URL, then exercise the core workflow on that deployment.
- M6-AC-07: Verify unauthenticated/unauthorized visitors cannot access the workspace, assets or downloads; do not confuse an unguessable URL with private access.
- M6-AC-08: Deliver private URL, version/commit, actual tests, quality evidence, current limitations and recovery instructions. Never report an expected or reserved URL as deployed.

The old Inkwell Site has no saved version/live deployment. Reusing it requires appropriate source preparation and access verification; the production Node/native architecture may need different private hosting. Do not deploy native pipelines to an incompatible runtime just to obtain a URL.
