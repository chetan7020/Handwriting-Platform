# M0 development setup

This repository is a private, local-first scaffold. It does not deploy an
application, create cloud resources, or contain user handwriting, fonts, PDFs,
or credentials.

## Supported toolchains

| Tool           | Pinned/supported version       | Purpose                            |
| -------------- | ------------------------------ | ---------------------------------- |
| Node.js        | 24.22.1 (`.nvmrc`)             | Web, API, worker, package tooling  |
| npm            | 11.9.0 (`package.json`)        | Workspace installation and scripts |
| Rust           | 1.91.1 (`rust-toolchain.toml`) | Renderer CLI scaffold              |
| Python         | 3.12                           | Font-generator scaffold and tests  |
| Docker Compose | v2                             | Local PostgreSQL, Redis, and MinIO |

The cloud setup keeps the Rust toolchain below `/workspace/.toolchains` and
uses an npm cache below `/workspace/.cache`. Neither is tracked. On a normal
developer machine, let `rustup` honour `rust-toolchain.toml` and use the
system npm cache.

## Install and run

```sh
npm ci --no-audit --no-fund
python3 -m venv services/font-generator/.venv
services/font-generator/.venv/bin/pip install -r services/font-generator/requirements-dev.txt
services/font-generator/.venv/bin/pip install --no-build-isolation -e services/font-generator
node scripts/init-local-env.mjs
docker compose up --build -d --wait --wait-timeout 120
```

`node scripts/init-local-env.mjs` creates a local `.env` with random
development-only credentials if one does not already exist. It preserves an
existing `.env`; never commit that file or replace it with production values.
All Compose ports bind to `127.0.0.1`.

MinIO Community Edition is source-only. The Compose build uses the official
MinIO source commit `7aac2a2c5b7c882e68c1ce017d8256be2feea27f` and validates
the downloaded source archive checksum in `infrastructure/minio/Dockerfile`.
It creates a local image only; it does not publish it.

`node scripts/init-local-env.mjs` also prepares an ignored, build-context-local
CA file at `infrastructure/minio/.local/proxy-ca.crt`. When
`CODEX_PROXY_CERT` is explicitly set, its contents are copied unchanged into
that file and mounted as a BuildKit secret. Without that variable the file is
empty, so the builder uses its normal system trust. No host-absolute certificate
path is passed to Docker and the CA is never copied into an image layer.
This also avoids assuming a Linux system-certificate path exists on Windows.
An unreadable explicitly configured certificate fails setup rather than silently
weakening TLS verification.

Start development processes in separate terminals after the services report
healthy:

```sh
npm run dev:web
npm run dev:api
npm run dev:worker
```

The M0 web page and health endpoints are scaffolds. The API exposes
`GET /health`; the worker accepts only the `bootstrap` queue's `health` job.
PDF generation, uploads, object access, and font processing are intentionally
out of scope until later milestones.

## Verification

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
cargo fmt --manifest-path engine/renderer/Cargo.toml --check
cargo clippy --manifest-path engine/renderer/Cargo.toml --locked -- -D warnings
cargo test --manifest-path engine/renderer/Cargo.toml --locked
services/font-generator/.venv/bin/ruff check services/font-generator
services/font-generator/.venv/bin/ruff format --check services/font-generator
services/font-generator/.venv/bin/python -m pytest services/font-generator/tests -q
npm run test:infra
```

## Observed results

The first bootstrap-contract run was intentionally red: four assertions failed
because the workspace, native scaffolds, Compose file, CI workflow, and PDF
decision record did not yet exist. The first Python smoke-test run also failed
because `font_generator` had not been implemented. Those failures demonstrate
the test-first starting state; their commands and outputs were retained in the
implementation session.

After implementation, the Node bootstrap suite passed 4 tests; Vitest passed
8 tests across 5 files; the Rust CLI suite passed 2 tests; and pytest passed 2
tests. Prettier, ESLint, TypeScript type checking, and every workspace build
also passed in this cloud environment.

The Compose configuration parsed successfully and PostgreSQL plus Redis became
healthy. MinIO's local source build reached Go dependency compilation after
the proxy CA was mounted correctly, then was denied when `proxy.golang.org`
redirected module downloads to `storage.googleapis.com`. That hostname is not
in the managed environment's enforced egress policy. No TLS validation was
disabled and no alternate, unverified artifact was used. As a result, MinIO
readiness and the end-to-end BullMQ smoke test were not run here. Reproduce
with `docker compose build minio`; permit the redirected storage host in a
managed environment, or run on a machine that permits Go module redirects.

`npm audit --audit-level=high` was also run after upgrading Vitest and tsx.
It no longer reported critical findings, but it reported 11 high-severity
findings through the current Vite, Vitest, and TypeScript-ESLint development
dependency trees. The audit tool's only offered remediation was a forced,
incompatible downgrade to Vitest 3.1.4 and Vite 6.2.7. It was not applied.
These tools are not shipped in production; revisit the advisories when a
compatible upstream release is available.

| M0 contract | Status                 | Evidence                                                        |
| ----------- | ---------------------- | --------------------------------------------------------------- |
| M0-AC-01    | pass                   | 4 Node bootstrap, 8 Vitest, 2 Rust, and 2 pytest tests passed   |
| M0-AC-02    | pass                   | Prettier, ESLint, TypeScript, Rust checks and builds passed     |
| M0-AC-03    | blocked                | MinIO build redirected to a host denied by the egress policy    |
| M0-AC-04    | configured; unobserved | `.github/workflows/ci.yml`; no GitHub Actions run claimed       |
| M0-AC-05    | pass                   | This document records versions, setup, commands and limitations |
| M0-AC-06    | pass                   | `.gitignore` excludes secrets and generated/private artifacts   |
| M0-AC-07    | pass                   | Red bootstrap and Python tests recorded above before scaffolds  |
| M0-AC-08    | blocked                | Branch pushed; GitHub GraphQL denied PR creation with Forbidden |
| M0-AC-09    | pass                   | Local-only Compose bindings; no deployment or paid service      |

## M0 limitations and next step

M0 does not render a PDF, process a scan, generate a font, authenticate users,
or prove visual quality. M1 should implement the executable PDF-backend spike
described in [ADR 0001](../decisions/0001-pdf-backend-spike.md), using an
appropriately licensed TTF and its stated structural and visual checks.

## Follow-up review of the pushed M0 revision

GitHub Actions run 44158502414 for commit
`f196942c0509c8b659ea5eba4eeb0be9d86bbbc4` independently passed the Node
format/lint/type/test/build checks, Rust format/Clippy/tests, and Python
Ruff/pytest. It failed before MinIO compilation because the Docker build
rejected the host-absolute CA secret path. CI is therefore **failed**, not an
unobserved result or a full infrastructure pass.

The review fix places the optional certificate inside the build context via
`scripts/prepare-build-ca.mjs` and initializes `/data` ownership before running
MinIO as uid 1000. New setup tests first failed with the intended missing-module
error, then `node --test tests/*.test.mjs` passed all seven tests (four bootstrap
and three CA setup cases). A full dependency-based suite and Docker were not
available in the reviewing workspace; CI must validate the patched revision.
The separate managed-environment Go redirect restriction remains documented.

PR creation through the connected GitHub interface succeeded: PR #9 tracks M0.
The GraphQL CLI restriction did not prevent opening that PR. Current main
handoff/fixtures were incorporated without replacing the scaffold. No code is
merged or deployment accepted by this review alone.

M0-AC-03 remains pending a healthy MinIO and worker round trip. M0-AC-04 has an
observed failed CI run plus a pending patched run. M0-AC-08 is resolved by PR #9.
M1 can proceed independently of object-storage integration. Before M1 layout
implementation, align the bootstrap style-schema field names/units/defaults
with the demo fixture contract; neither shape is a proven production format yet.
