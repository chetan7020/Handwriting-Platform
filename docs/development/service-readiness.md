# Private dependency readiness

The loopback API's bodyless `GET /health` remains liveness. Use an authorized
`GET /v1/readiness` before a local release smoke. It probes PostgreSQL, the
configured object bucket, and the presence of a BullMQ render worker in Redis.
It responds with HTTP 200 when all checks pass and HTTP 503 when a dependency
is unavailable. Requests without a valid local access token receive HTTP 401.

The response lists only ready/unavailable status. It omits credentials, object
keys, job IDs, and dependency error text. The probes run concurrently, share one
in-flight check, and return within a two-second check budget. This is a service
signal. Use the full workflow smoke to verify that the worker can render.

The first Vitest run failed because the probe module did not exist. After
implementation, both tests passed, including a timeout and a redacted error.
The local S3 emulator, PostgreSQL, and Redis smoke observed HTTP 503 before
the worker started, HTTP 401 without credentials, and HTTP 200 after startup.
