FROM python:3.12.12-slim-trixie@sha256:f3fa41d74a768c2fce8016b98c191ae8c1bacd8f1152870a3f9f87d350920b7c

RUN apt-get update && apt-get install -y --no-install-recommends qpdf poppler-utils libglib2.0-0t64 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/capture
COPY services/font-generator/pyproject.toml ./
COPY services/font-generator/src ./src
RUN --mount=type=secret,id=proxy_ca \
    if [ -s /run/secrets/proxy_ca ]; then \
      cat /etc/ssl/certs/ca-certificates.crt /run/secrets/proxy_ca > /tmp/build-ca.pem; \
      export PIP_CERT=/tmp/build-ca.pem; \
    fi; \
    pip install --no-cache-dir . && rm -f /tmp/build-ca.pem
COPY --chmod=755 engine/renderer/target/release/renderer /usr/local/bin/renderer
COPY --chmod=644 scripts/render_preview.py ./render_preview.py
ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1
WORKDIR /work
