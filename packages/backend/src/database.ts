import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import type { CanonicalDocument } from "@handwriting/document-schema";
import type { Style } from "@handwriting/style-schema";

export function sha256(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}
export type DocumentRecord = {
  id: string;
  title: string;
  document: CanonicalDocument;
  revision: string;
  previousId: string | null;
};
export type JobState =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";
export type Artifacts = {
  prefix: string;
  pdfSha256: string;
  pageCount: number;
  fontSha256: string;
  rendererVersion: string;
  styleSha256: string;
  documentRevision: string;
  missingGlyphs?: string[];
};
export type JobRecord = {
  id: string;
  owner: string;
  document_id: string;
  fingerprint: string;
  style: Style;
  font: FontReference | null;
  state: JobState;
  attempt: string | null;
  artifacts: Artifacts | null;
  error: string | null;
};

export type CaptureReport = {
  coverage: number;
  total: number;
  cells: {
    character: string;
    confidence: "clear" | "review" | "missing";
    warnings: string[];
  }[];
  corrections: { character: string; applied: boolean; warnings: string[] }[];
};
export type ProfileRecord = {
  id: string;
  owner: string;
  name: string;
  previous_id: string | null;
  characters: string | null;
  state: "queued" | "running" | "ready" | "needs_correction" | "failed";
  attempt: string | null;
  report: CaptureReport | null;
  profile_key: string | null;
  font_key: string | null;
  font_sha256: string | null;
  error: string | null;
};
export type FontReference = { id: string; key: string; sha256: string };

export class QueueCapacityError extends Error {}

export class Database {
  #pool: Pool;

  constructor(connectionString: string) {
    this.#pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
    });
  }

  async migrate() {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(14121704)");
      await client.query(`
        CREATE TABLE IF NOT EXISTS m4_documents (
          id uuid PRIMARY KEY, owner text NOT NULL, title text NOT NULL,
          document jsonb NOT NULL, revision text NOT NULL, UNIQUE (owner, id)
        );
        ALTER TABLE m4_documents ADD COLUMN IF NOT EXISTS previous_id uuid REFERENCES m4_documents(id);
        CREATE TABLE IF NOT EXISTS m4_render_jobs (
          id uuid PRIMARY KEY, owner text NOT NULL, document_id uuid NOT NULL,
          idem text NOT NULL, fingerprint text NOT NULL, style jsonb NOT NULL,
          state text NOT NULL CHECK (state IN ('queued','running','succeeded','failed','cancelled')),
          attempt uuid, artifacts jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (owner, idem), FOREIGN KEY (owner, document_id) REFERENCES m4_documents(owner, id)
        );
        ALTER TABLE m4_render_jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
        ALTER TABLE m4_render_jobs ADD COLUMN IF NOT EXISTS font jsonb;
        CREATE TABLE IF NOT EXISTS m4_capture_profiles (
          id uuid PRIMARY KEY, owner text NOT NULL, name text NOT NULL, previous_id uuid, characters text,
          state text NOT NULL CHECK (state IN ('queued','running','ready','needs_correction','failed')),
          attempt uuid, report jsonb, profile_key text, font_key text, font_sha256 text, error text,
          created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE(owner,id), FOREIGN KEY (owner,previous_id) REFERENCES m4_capture_profiles(owner,id)
        );
        CREATE TABLE IF NOT EXISTS m6_capture_uploads (
          id uuid PRIMARY KEY, owner text NOT NULL, name text NOT NULL,
          previous_id uuid, characters text,
          expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
          FOREIGN KEY (owner,previous_id) REFERENCES m4_capture_profiles(owner,id)
        );
        CREATE INDEX IF NOT EXISTS m6_capture_upload_expiry ON m6_capture_uploads (expires_at);
        CREATE INDEX IF NOT EXISTS m6_capture_owner_active ON m4_capture_profiles (owner) WHERE state IN ('queued','running');
        CREATE INDEX IF NOT EXISTS m6_render_owner_active ON m4_render_jobs (owner) WHERE state IN ('queued','running');
        CREATE INDEX IF NOT EXISTS m4_capture_pending ON m4_capture_profiles (created_at) WHERE state='queued';
        CREATE TABLE IF NOT EXISTS m4_capture_attempts (
          id uuid PRIMARY KEY, profile_id uuid NOT NULL REFERENCES m4_capture_profiles(id),
          expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
        );
        CREATE INDEX IF NOT EXISTS m4_pending_jobs ON m4_render_jobs (created_at) WHERE state = 'queued';
        CREATE TABLE IF NOT EXISTS m4_render_attempts (
          id uuid PRIMARY KEY, job_id uuid NOT NULL REFERENCES m4_render_jobs(id),
          expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
        );
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async withOwner<T>(
    owner: string,
    transaction: (client: PoolClient) => Promise<T>,
  ) {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(14121705, hashtext($1))",
        [owner],
      );
      const result = await transaction(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async available() {
    const probe = { text: "SELECT 1", query_timeout: 1500 };
    await this.#pool.query(probe);
    return true;
  }

  async close() {
    await this.#pool.end();
  }

  async createDocument(
    owner: string,
    title: string,
    document: CanonicalDocument,
    previousId: string | null = null,
  ) {
    const result = await this.#pool.query<DocumentRecord>(
      `INSERT INTO m4_documents (id, owner, title, document, revision, previous_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,title,document,revision,previous_id AS "previousId"`,
      [
        randomUUID(),
        owner,
        title,
        document,
        sha256(JSON.stringify(document)),
        previousId,
      ],
    );
    return result.rows[0];
  }

  async document(owner: string, id: string) {
    return (
      await this.#pool.query<DocumentRecord>(
        `SELECT id,title,document,revision,previous_id AS "previousId" FROM m4_documents WHERE owner=$1 AND id=$2`,
        [owner, id],
      )
    ).rows[0];
  }

  async submit(
    owner: string,
    doc: DocumentRecord,
    idem: string,
    style: Style,
    font: FontReference | null = null,
  ) {
    const fingerprint = sha256(
      JSON.stringify({
        document: doc.id,
        revision: doc.revision,
        style,
        profile: font ?? "kalam-regular/v1",
      }),
    );
    return this.withOwner(owner, async (client) => {
      const existing = (
        await client.query<JobRecord>(
          "SELECT * FROM m4_render_jobs WHERE owner=$1 AND idem=$2",
          [owner, idem],
        )
      ).rows[0];
      if (existing)
        return existing.fingerprint === fingerprint ? existing : undefined;
      const pending = (
        await client.query<{ count: number }>(
          "SELECT count(*)::int FROM m4_render_jobs WHERE owner=$1 AND state IN ('queued','running')",
          [owner],
        )
      ).rows[0].count;
      if (pending >= 8) throw new QueueCapacityError();
      return (
        await client.query<JobRecord>(
          `INSERT INTO m4_render_jobs (id,owner,document_id,idem,fingerprint,style,font,state)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'queued') RETURNING *`,
          [randomUUID(), owner, doc.id, idem, fingerprint, style, font],
        )
      ).rows[0];
    });
  }

  async reserveCapture(
    id: string,
    owner: string,
    name: string,
    previous: string | null,
    characters: string | null,
  ) {
    await this.withOwner(owner, async (client) => {
      const pending = (
        await client.query<{ count: number }>(
          `SELECT ((SELECT count(*) FROM m4_capture_profiles WHERE owner=$1 AND state IN ('queued','running'))
          + (SELECT count(*) FROM m6_capture_uploads WHERE owner=$1 AND expires_at > now()))::int AS count`,
          [owner],
        )
      ).rows[0].count;
      if (pending >= 3) throw new QueueCapacityError();
      await client.query(
        "INSERT INTO m6_capture_uploads (id,owner,name,previous_id,characters) VALUES ($1,$2,$3,$4,$5)",
        [id, owner, name, previous, characters],
      );
    });
  }

  async activateCapture(owner: string, id: string) {
    return (
      await this.#pool.query<ProfileRecord>(
        `WITH reservation AS (
         DELETE FROM m6_capture_uploads WHERE owner=$1 AND id=$2 AND expires_at > now()
         RETURNING id,owner,name,previous_id,characters
       ) INSERT INTO m4_capture_profiles (id,owner,name,previous_id,characters,state)
         SELECT id,owner,name,previous_id,characters,'queued' FROM reservation RETURNING *`,
        [owner, id],
      )
    ).rows[0];
  }

  async expiredUploads() {
    return (
      await this.#pool.query<{ id: string }>(
        "SELECT id FROM m6_capture_uploads WHERE expires_at <= now() ORDER BY expires_at LIMIT 20",
      )
    ).rows.map(({ id }) => id);
  }

  async clearExpiredUpload(id: string) {
    await this.#pool.query(
      "DELETE FROM m6_capture_uploads WHERE id=$1 AND expires_at <= now()",
      [id],
    );
  }

  async profile(owner: string, id: string) {
    return (
      await this.#pool.query<ProfileRecord>(
        "SELECT * FROM m4_capture_profiles WHERE owner=$1 AND id=$2",
        [owner, id],
      )
    ).rows[0];
  }

  async profiles(owner: string) {
    return (
      await this.#pool.query<ProfileRecord>(
        "SELECT * FROM m4_capture_profiles WHERE owner=$1 ORDER BY created_at DESC LIMIT 100",
        [owner],
      )
    ).rows;
  }

  async pendingProfiles() {
    return (
      await this.#pool.query<{ id: string }>(
        `SELECT id FROM m4_capture_profiles
       WHERE state='queued' OR (state='running' AND updated_at < now() - interval '5 minutes')
       ORDER BY created_at LIMIT 30`,
      )
    ).rows.map(({ id }) => id);
  }

  async claimProfile(id: string) {
    return (
      await this.#pool.query<ProfileRecord>(
        `WITH claimed AS (
        UPDATE m4_capture_profiles SET state='running',attempt=$2,updated_at=now(),error=NULL
        WHERE id=$1 AND state IN ('queued','running') RETURNING *
      ), recorded AS (
        INSERT INTO m4_capture_attempts (id,profile_id) SELECT attempt,id FROM claimed
      ) SELECT * FROM claimed`,
        [id, randomUUID()],
      )
    ).rows[0];
  }

  async publishProfile(
    id: string,
    attempt: string,
    report: CaptureReport,
    profileKey: string,
    font: FontReference | null,
  ) {
    await this.#pool.query(
      `UPDATE m4_capture_profiles SET state=$3,attempt=NULL,report=$4,profile_key=$5,font_key=$6,
       font_sha256=$7,updated_at=now() WHERE id=$1 AND attempt=$2 AND state='running'`,
      [
        id,
        attempt,
        font ? "ready" : "needs_correction",
        report,
        profileKey,
        font?.key,
        font?.sha256,
      ],
    );
  }

  async failProfile(
    id: string,
    attempt: string,
    retry: boolean,
    error: string,
  ) {
    await this.#pool.query(
      `UPDATE m4_capture_profiles SET state=$3,attempt=NULL,error=$4,updated_at=now()
       WHERE id=$1 AND attempt=$2`,
      [id, attempt, retry ? "queued" : "failed", error],
    );
  }

  async failProfileTerminal(id: string) {
    await this.#pool.query(
      `UPDATE m4_capture_profiles SET state='failed',attempt=NULL,error='capture_failed',updated_at=now()
       WHERE id=$1 AND state IN ('queued','running')`,
      [id],
    );
  }

  async expiredProfileAttempts() {
    return (
      await this.#pool.query<{ id: string; profile_id: string }>(
        "SELECT id,profile_id FROM m4_capture_attempts WHERE expires_at < now() ORDER BY expires_at LIMIT 20",
      )
    ).rows;
  }

  async profileDisposition(id: string, attempt: string) {
    const { rows } = await this.#pool.query<{
      state: "active" | "committed" | "abandoned";
    }>(
      `SELECT CASE WHEN attempt=$2::uuid THEN 'active' WHEN profile_key=$3 THEN 'committed'
       ELSE 'abandoned' END AS state FROM m4_capture_profiles WHERE id=$1`,
      [id, attempt, `${profilePrefix(id, attempt)}/profile.json`],
    );
    return rows[0]?.state ?? "abandoned";
  }

  async clearProfileAttempt(attempt: string) {
    await this.#pool.query("DELETE FROM m4_capture_attempts WHERE id=$1", [
      attempt,
    ]);
  }

  async job(owner: string, id: string) {
    return (
      await this.#pool.query<JobRecord>(
        "SELECT * FROM m4_render_jobs WHERE owner=$1 AND id=$2",
        [owner, id],
      )
    ).rows[0];
  }

  async cancel(owner: string, id: string) {
    const { rows } = await this.#pool.query<JobRecord>(
      `UPDATE m4_render_jobs SET state='cancelled', attempt=NULL, error=NULL,updated_at=now()
       WHERE owner=$1 AND id=$2 AND state IN ('queued','running') RETURNING *`,
      [owner, id],
    );
    return rows[0] ?? this.job(owner, id);
  }

  async pending() {
    return (
      await this.#pool.query<{ id: string }>(
        "SELECT id FROM m4_render_jobs WHERE state='queued' OR (state='running' AND updated_at < now() - interval '5 minutes') ORDER BY created_at LIMIT 50",
      )
    ).rows.map(({ id }) => id);
  }

  async claim(id: string) {
    const attempt = randomUUID();
    return (
      await this.#pool.query<JobRecord>(
        `WITH claimed AS (
        UPDATE m4_render_jobs SET state='running', attempt=$2, error=NULL,updated_at=now()
        WHERE id=$1 AND state IN ('queued','running') RETURNING *
      ), recorded AS (
        INSERT INTO m4_render_attempts (id,job_id) SELECT attempt,id FROM claimed
      ) SELECT * FROM claimed`,
        [id, attempt],
      )
    ).rows[0];
  }

  async finish(id: string, attempt: string, artifacts: Artifacts) {
    const result = await this.#pool.query(
      `UPDATE m4_render_jobs SET state='succeeded', artifacts=$3, attempt=NULL,updated_at=now()
       WHERE id=$1 AND attempt=$2 AND state='running'`,
      [id, attempt, artifacts],
    );
    return result.rowCount === 1;
  }

  async fail(id: string, attempt: string, retry: boolean, error: string) {
    await this.#pool.query(
      `UPDATE m4_render_jobs SET state=$3,error=$4,attempt=NULL,updated_at=now()
       WHERE id=$1 AND attempt=$2 AND state='running'`,
      [id, attempt, retry ? "queued" : "failed", error],
    );
  }

  async failTerminal(id: string) {
    await this.#pool.query(
      "UPDATE m4_render_jobs SET state='failed',error='worker_failed',attempt=NULL,updated_at=now() WHERE id=$1 AND state IN ('running','queued')",
      [id],
    );
  }

  async expiredAttempts() {
    return (
      await this.#pool.query<{ id: string; job_id: string }>(
        "SELECT id, job_id FROM m4_render_attempts WHERE expires_at < now() ORDER BY expires_at LIMIT 20",
      )
    ).rows;
  }

  async disposition(jobId: string, attempt: string) {
    const { rows } = await this.#pool.query<{
      state: "active" | "committed" | "abandoned";
    }>(
      `SELECT CASE WHEN attempt=$2::uuid THEN 'active'
                   WHEN artifacts->>'prefix'=$3 THEN 'committed'
                   ELSE 'abandoned' END AS state
       FROM m4_render_jobs WHERE id=$1`,
      [jobId, attempt, artifactPrefix(jobId, attempt)],
    );
    return rows[0]?.state ?? "abandoned";
  }

  async clearAttempt(attempt: string) {
    await this.#pool.query("DELETE FROM m4_render_attempts WHERE id=$1", [
      attempt,
    ]);
  }
}

export function artifactPrefix(job: string, attempt: string) {
  return `renders/${job}/${attempt}`;
}

export const profilePrefix = (id: string, attempt: string) =>
  `profiles/${id}/versions/${attempt}`;
