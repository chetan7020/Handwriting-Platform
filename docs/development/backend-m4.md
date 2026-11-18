# M4 private render API

This first M4 slice connects owner-scoped text documents, PostgreSQL job
metadata, Redis/BullMQ, the Rust renderer, and private S3-compatible PDF and
preview storage. The local API and worker opt in with `HANDWRITING_M4=1`.
The worker supports the pinned Kalam demo font. Capture uploads, handwriting
profiles, and their Python jobs require an isolated processing runtime and
are a separate M4 slice.

## Run and verify

Use the repository's Node, Rust and local Docker setup, plus Python 3.12,
Poppler, qpdf and Linux `prlimit` on PATH. Initialize local credentials, start
PostgreSQL and Redis, and build the workspace and release renderer.

```sh
node scripts/init-local-env.mjs
docker compose up -d --wait postgres redis
npm ci --no-audit --no-fund
npm run build
cargo build --locked --release --manifest-path engine/renderer/Cargo.toml
```

For MinIO, bring up the repository's local Compose service and create a
private bucket. The API and worker use `DATABASE_URL`, `REDIS_HOST` and
`REDIS_PORT`, a loopback `HANDWRITING_S3_ENDPOINT`, a
`HANDWRITING_S3_BUCKET`, and the local `MINIO_ROOT_USER` and
`MINIO_ROOT_PASSWORD` bindings. Use `HANDWRITING_LOCAL_TOKENS` on the API as
a JSON object mapping configured local owner IDs to distinct random
base64url bearer tokens of at least 32 characters. Keep real values in
ignored environment settings. Run `node --env-file=.env apps/api/dist/main.js`
and `node --env-file=.env apps/worker/dist/main.js` in separate shells. The
API serves loopback only. This is local token authentication. Deployment or
an externally reachable identity service requires a separate design and review.

The integration harness starts its own API and worker and generates
temporary test identities. Use a disposable local database, Redis instance
and bucket for fault injection. With the configured MinIO service running,
execute `node scripts/smoke-backend-local.mjs`. With the proxy restriction,
the same tests can use a loopback S3 emulator installed in a temporary directory:

```sh
s3_smoke_dir=$(mktemp -d)
npm install --prefix "$s3_smoke_dir" --no-audit --no-fund s3rver@3.7.1
HANDWRITING_S3RVER="$s3_smoke_dir/node_modules/.bin/s3rver" node scripts/smoke-backend-local.mjs
```

The emulator is a test tool. It uses synthetic inputs and its disposable
object directory is removed by the harness. For a running stack with the two
test tokens, `scripts/verify-backend.mjs` also runs the HTTP assertions alone.

## API contract

All routes are under `/v1` and require an Authorization bearer token.

| Method and route                | Contract                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /documents`               | Strict JSON `{title, document}`. Uses the shared canonical version-1 schema.                                                                                              |
| `POST /documents/text`          | UTF-8 `text/plain` with `X-Document-Title`. Invalid encoding is rejected.                                                                                                 |
| `GET /documents/:id`            | Retrieve one owner-scoped immutable revision.                                                                                                                             |
| `POST /documents/:id/revisions` | Same input as create. Returns a new immutable revision linked to the original.                                                                                            |
| `POST /render-jobs`             | `{documentId, style}` and an `Idempotency-Key` header. Returns 202 with the job. Identical requests share an ID, and reuse with different input returns 409.              |
| `GET /jobs/:id`                 | State (`queued`, `running`, `succeeded`, `failed`, or `cancelled`), stage, and safe retry/error status. Successful jobs expose the page count and reproducibility hashes. |
| `DELETE /jobs/:id`              | Cancel a queued or running job. Terminal jobs retain their existing state.                                                                                                |
| `GET /jobs/:id/pdf`             | Owner-authorized PDF download using a fixed safe filename.                                                                                                                |
| `GET /jobs/:id/preview/:page`   | Owner-authorized PNG, using a one-based page number.                                                                                                                      |

The server takes the owner from a validated token. Foreign records return 404. JSON and raw text requests are limited to 1 MiB and 400 KiB respectively.
Compressed request bodies are rejected. Errors and subprocess logs omit
request content, internal storage paths, and child output.

The worker dispatches pending PostgreSQL jobs with stable BullMQ IDs.
Attempts use distinct UUIDs and object prefixes. Only the current running
attempt can publish successfully validated artifacts. Cancellation aborts
active processing and clears its write fence. Retries are bounded, and
worker maintenance removes staged files and objects left by expired attempts.
The worker validates qpdf output, preview dimensions and hash, and font
identity before publishing readiness. Each job uses a private scratch
directory. Child commands use argument arrays, a minimal environment,
resource and time limits, a 50-page delivery cap, and a pinned trusted font.
The active cloud runtime denied a Bubblewrap user namespace, so the API
does not invoke the CLI on external images or fonts.

## Observed results

| Check on 18 November 2026 | Result                                                                                                                                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests first               | The existing Nest API returned 404 for the new HTTP contract before implementation.                                                                                                                                               |
| Local integration         | Real PostgreSQL 17 and Redis 7 with S3rver. Verified UTF-8 upload and normalized line endings, malformed/oversized input, immutable document revisions, cross-owner denial, concurrent idempotency, and owner PDF/PNG bytes.      |
| Recovery integration      | Transient subprocess failure retried, a running job was cancelled, BullMQ recovered a deliberately killed worker, and maintenance removed an abandoned staged object and scratch directory while preserving the committed export. |
| Regression                | Node build, format, type checking, lint, 7 bootstrap tests and 11 Vitest tests passed. Locked Rust and Python integration suites passed with 7 tests each.                                                                        |
| MinIO                     | The approved package network still denied the source build's `storage.googleapis.com` redirect. The pinned MinIO service was unverified.                                                                                          |
| Remaining M4 work         | Owner-scoped capture assets and profiles, Python worker integration with upload isolation, and validation on the pinned MinIO service.                                                                                            |

No new visual baseline was created. The PDF checks exercise the already
reviewed synthetic renderer path.
