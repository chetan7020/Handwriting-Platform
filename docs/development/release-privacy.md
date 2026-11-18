# M6 local privacy hardening

The loopback API validates the configured bearer token before it invokes a
body parser. Missing or invalid tokens receive a generic 401 even when the
payload is malformed. Valid credentials resolve to an owner on the server.
The public health route admits bodyless GET and HEAD requests. API
responses disable caching and MIME sniffing. The request header and body
timeouts are 10 and 35 seconds, respectively.

Per API process, each owner can send up to 300 admitted requests in a
60-second window and hold eight active requests. At most two PNG or JPEG
requests can be in flight across owners. These limits apply before buffering.
Requests that exceed a limit receive HTTP 429 and a Retry-After header.

PostgreSQL enforces eight pending renders and three pending captures per
owner across API processes. Captures still being uploaded count toward the
limit. An identical render retry with an existing idempotency key returns
its original job even when the queue is full. Capture upload reservations
are durable and expire after ten minutes. The worker removes abandoned
reservation objects and their metadata. A completed upload is activated
atomically and retains its source and prior versions.

## Observed results

- The new Vitest suite first failed because the admission module was absent.
  The compiled database integration first failed because the queue admission
  contract was absent. Both passed after implementation.
- `node scripts/verify-admission.mjs` used local PostgreSQL to exercise
  concurrent queue limits, idempotent retries at capacity, owner-scoped
  capture reservations, and expiration.
- The local backend and Playwright smoke checks passed with PostgreSQL,
  Redis, the S3 emulator and the network-disabled capture container. They
  exercised the unauthorized malformed-body case, cross-owner denial,
  capture correction, validation of both downloaded PDFs, and job recovery.
- The Node build, lint, formatting, type checking and all 23 Node tests
  passed. The standard Rust and Python suites passed with 7 tests each.

The rate limiter is process-local. Hosted ingress, centralized admission and
production identity need separate verification if the app moves beyond the
single private local API. Pinned MinIO remains unverified under the current
proxy policy. Deployment and actual print approval remain pending.
