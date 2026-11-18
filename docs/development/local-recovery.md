# Local backup and recovery

A backup pairs a PostgreSQL custom dump with private S3-compatible objects.
The manifest records SHA-256 and byte length for the dump and every object.
The archive contains document text, images, generated files and private
metadata in plaintext. Place it on an access-controlled, encrypted local
volume outside the checkout. The tool creates a new directory with mode
0700 and files with mode 0600. Keep credentials and local access tokens in
separate secure configuration.

## Back up a quiesced local workspace

Use the PostgreSQL service from the local Compose project, a dedicated app
database and its private S3 bucket. Drain pending jobs, then stop the API and
worker and close other connections to the app database. Keep PostgreSQL and
object storage running. Ensure no other client is changing the bucket while
the backup runs.

```sh
npm run build:contracts
HANDWRITING_BACKUP_DATABASE=handwriting \
  node scripts/local-recovery.mjs backup /private/path/to/new-backup
```

The S3 endpoint, bucket and credential bindings are the same as the local API
uses. The command refuses open application database connections, pending
jobs and an existing archive directory. It writes the completion manifest
last. An interrupted backup without that manifest is incomplete. Current
limits are 5,000 objects, 32 MiB per object, a 64 MiB dump and 2 GiB combined.
Only the application's known S3 keys and `m4_*`/`m6_*` PostgreSQL tables
are copied. Redis queue state is transient and excluded.

## Restore into separate, empty local destinations

Use a trusted archive created by this tool. The checksums detect corruption.
Protect the archive and its manifest against unauthorized changes. Provision
a new PostgreSQL database and a private empty bucket. Leave the source
database, bucket and archive available until recovery is verified.

```sh
docker compose exec -T postgres createdb -U handwriting -T template0 handwriting_restore
HANDWRITING_BACKUP_DATABASE=handwriting_restore \
HANDWRITING_S3_BUCKET=handwriting-restore \
  node scripts/local-recovery.mjs restore /private/path/to/new-backup
```

Restore validates every checksum before writing any destination data and
refuses a nonempty database or bucket. It copies objects and then restores
SQL in one database transaction. If a failure occurs after object copying
starts, keep that target isolated and investigate it before retrying.
For a clean retry, provision separate empty destinations. Point the local API
and worker at the restored database and bucket, configure the original owner
IDs with securely managed tokens, then verify owner-only reads, profile
selection and PDF download before switching over.

## Retention and deletion behavior

- Documents are immutable revisions. Profiles retain prior versions and
  activated capture sources. Published PDFs and previews remain available
  to their owners. There is no end-user purge endpoint or automatic
  expiration for these retained records.
- Unactivated capture reservations expire after ten minutes. Worker
  maintenance removes abandoned upload objects, old attempt objects and
  attempt scratch directories. Committed artifacts are preserved.
- Keep backups according to the workspace owner's retention requirements.
  Deleting an active record later will require corresponding decisions
  about archived copies. The tested restore flow preserves all owner IDs
  and does not overwrite live data.

## Recovery drill

`HANDWRITING_S3RVER=/path/to/s3rver node scripts/verify-recovery.mjs` creates
disposable PostgreSQL databases and a loopback S3 emulator. The synthetic PDF
defaults to `artifacts/web-final/demo-export.pdf` and the capture fixture
defaults to `artifacts/m3-final/test_generated_font_renders_th0`. Override
them with `HANDWRITING_RECOVERY_PDF` and
`HANDWRITING_RECOVERY_CAPTURE_FIXTURE` after running
[the browser](web-capture.md) and [capture](capture-m3.md) checks.

On 18 November 2026 the drill passed with real PostgreSQL and the local
S3 protocol emulator. It verified a document and profile round trip, four
byte-identical objects (source capture, outlines, font and PDF), cross-owner
denial after restore, rejection of a corrupted object before writing, and a
refused attempt to restore over an occupied database. The initial command
failed because the recovery entry point was missing. The pinned MinIO
service and managed hosting restore were outside this local run.
