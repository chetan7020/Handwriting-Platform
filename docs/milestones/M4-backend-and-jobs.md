# M4 contract — Node backend, storage and jobs

Prerequisites: executable renderer/font pipeline and schemas. Read API contract. Trace DOC-001, JOB-001 and SEC-001.

## Scope

NestJS API; Node/TypeScript worker; PostgreSQL metadata; S3-compatible private assets; Redis/BullMQ jobs; private identity/access; uploads, corrections, font/profile versions, render jobs, status, previews and authorized downloads.

## Acceptance

- M4-AC-01: All resources and jobs are owner-scoped. Test cross-owner document, profile, upload, job, preview and PDF access.
- M4-AC-02: Uploaded assets stay out of Git/database blobs and have enforced body/decode/resource limits. Reject traversal paths, malformed images/fonts and unsupported formats.
- M4-AC-03: Node invokes isolated Python/Rust processes with controlled inputs, bounded execution, safe errors and artifact validation. Do not interpolate user input into a shell command.
- M4-AC-04: Jobs expose documented lifecycle, progress and retryability; implement idempotency and duplicate submission behavior.
- M4-AC-05: Worker-crash, retry, cancellation and partial-artifact cleanup behavior is tested. Never report a job successful before artifacts validate.
- M4-AC-06: Authorized downloads return correct MIME, safe filename and correct bytes. Short-lived access cannot be reused to cross tenant boundaries.
- M4-AC-07: Private content is absent from logs; metadata includes reproducibility/version references.
- M4-AC-08: Integration tests run with real configured local services where available. Any unavailable Docker/service checks are not-run with reproduction steps.

Deliver API schemas, local setup/migrations, worker commands, test evidence and a feature PR. No new paid hosting or public endpoints. Next: M5.
