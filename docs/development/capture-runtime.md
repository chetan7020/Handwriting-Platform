# Local isolated capture runtime

Build the release renderer on a compatible Linux host and build the pinned
Python/Debian image from the repository root. The Dockerfile allowlists its
build context. An optional proxy certificate is supplied only as a BuildKit
secret. Dependency installation retains TLS and package verification.

```sh
cargo build --release --locked --manifest-path engine/renderer/Cargo.toml
node scripts/init-local-env.mjs
docker build --secret id=proxy_ca,src=infrastructure/minio/.local/proxy-ca.crt -f infrastructure/capture/Dockerfile -t handwriting-capture:local .
npm run build
node scripts/verify-capture-runtime.mjs
```

Only a non-root worker invokes the local Docker daemon. Each operation uses
a fresh container with no network, no capabilities, a read-only root, and a
single job-directory mount. Runtime limits cover memory, CPU, PIDs, output
file size, file descriptors and time. The helper reads only bounded regular
files at known paths and rejects symlinks. Docker access belongs to the trusted
worker operator. The API process does not need daemon access.

The first smoke run failed because the isolation helper did not exist.
After building the image with the trusted cloud CA, the smoke generated a
76-cell template and decoded it as a blank capture in separate containers.
It also rejected a symlink, a parent path and an unknown operation.
