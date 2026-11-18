# syntax=docker/dockerfile:1
FROM golang:1.24.8-alpine AS build
WORKDIR /src
# Official MinIO community source, immutable commit; verify the archive before use.
ADD --checksum=sha256:71794c2df26aad0cc99e8421c58b7aa2dd55969f979b0e7d1e931042e9fabcd6 https://codeload.github.com/minio/minio/tar.gz/7aac2a2c5b7c882e68c1ce017d8256be2feea27f /tmp/minio.tar.gz
RUN tar -xzf /tmp/minio.tar.gz --strip-components=1 && rm /tmp/minio.tar.gz
# Optional session trust bundle is mounted, never copied into an image layer.
RUN --mount=type=secret,id=proxy_ca \
    if [ -s /run/secrets/proxy_ca ]; then export SSL_CERT_FILE=/run/secrets/proxy_ca; fi; \
    CGO_ENABLED=0 GOMAXPROCS=2 go build -mod=readonly -p 2 -trimpath -o /out/minio .
FROM alpine:3.22.2
COPY --from=build /out/minio /usr/local/bin/minio
COPY --from=build /src/LICENSE /usr/share/licenses/minio/LICENSE
RUN mkdir -p /data && chown 1000:1000 /data
# A fresh named volume inherits the writable directory ownership.
USER 1000:1000
WORKDIR /data
ENTRYPOINT ["minio"]
