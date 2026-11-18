# API and job contract (proposed v1)

Status: the first M4 slice implements the [private text render API](development/backend-m4.md). Capture and profile operations below remain planned. Prefer ordinary Node REST endpoints and one Node job worker. Exact DTOs should be generated from shared schemas and covered by tests.

## Resources and operations

| Operation                  | Contract                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Create/update document     | Versioned title/text or canonical blocks; persist owner and revision; reject unsupported encoding and oversized input        |
| Create handwriting profile | Name, supported character/template version, optional licensed base font; owner-scoped draft                                  |
| Upload capture asset       | Authenticated, bounded image upload; verify signature, dimensions and actual decode; random object key                       |
| Extract/generate font      | Create idempotent job tied to profile revision; expose progress and correctable glyph diagnostics                            |
| Submit corrections         | Versioned glyph corrections/alternate samples; regenerate derived font as a new version                                      |
| Create render job          | Document revision + ready profile/font version + style version + seed; validated canonical request                           |
| Job status/cancel          | queued, running, succeeded, failed, cancel-requested/cancelled; progress stage, safe error code and retryability             |
| Preview pages              | Owner-authorized renderer-produced preview assets with dimensions/page count/revision                                        |
| Download PDF               | Authorize owner for exact successful artifact; safe filename and application/pdf; short-lived access if signed URLs are used |
| Delete resources           | Explicit owner action, documented retention/derived-artifact cleanup; avoid unrequested destructive changes                  |

Suggested namespaces: /v1/documents, /v1/profiles, /v1/assets, /v1/jobs and /v1/render-jobs. Choose exact route names in the M4 feature spec. Historical /api/render and /api/pdf were prototype endpoints, not compatibility requirements.

## Canonical rendering request

Reference document revision, profile/font asset hash, style schema version, effective style settings, seed, feature flags and renderer version. Resolve authorization and source assets before launching an isolated subprocess. Never accept an arbitrary user-controlled local path or executable. Return a job/artifact ID, not an internal filesystem path.

The renderer CLI should accept a canonical input JSON and a controlled font path and produce:

- PDF.
- Canonical diagnostics: page dimensions, content boxes, glyph/cluster IDs and positions, advances, font/profile/renderer identity, seed and warnings.
- Renderer-derived preview pages or a reproducible rasterization step.

## Reliability and isolation

Idempotency keys are scoped to the authenticated owner and request fingerprint. Repeated submissions return the same job or a clear conflict. Store attempts, terminal status and artifact metadata transactionally enough to recover after a worker crash. Retry transient failures with bounded attempts; do not retry malformed inputs indefinitely.

Enforce streaming body size, image pixels, decoded dimensions, font size/complexity, text length, page count, CPU/memory/time and concurrency limits. Content-Length alone is insufficient. Do not log raw handwriting/text/font bytes. Test cross-owner access to documents, job polling, previews and downloads.

## Error contract

Use stable codes with a user-safe message and field/cell diagnostics where useful: invalid_input, unsupported_encoding, too_large, unsupported_template, low_confidence_capture, missing_glyph, invalid_font, resource_limit, render_failed, unauthorized, not_found and conflict. Do not return stack traces, secrets or internal paths. A successful HTTP response must not conceal a failed job.
