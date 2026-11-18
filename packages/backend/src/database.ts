import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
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
    const { rows } = await this.#pool.query<JobRecord>(
      `INSERT INTO m4_render_jobs (id,owner,document_id,idem,fingerprint,style,font,state)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'queued')
       ON CONFLICT (owner,idem) DO NOTHING RETURNING *`,
      [randomUUID(), owner, doc.id, idem, fingerprint, style, font],
    );
    const job =
      rows[0] ??
      (
        await this.#pool.query<JobRecord>(
          "SELECT * FROM m4_render_jobs WHERE owner=$1 AND idem=$2",
          [owner, idem],
        )
      ).rows[0];
    return job.fingerprint === fingerprint ? job : undefined;
  }

  async createProfile(
    id: string,
    owner: string,
    name: string,
    previous: string | null,
    characters: string | null,
  ) {
    return (
      await this.#pool.query<ProfileRecord>(
        `INSERT INTO m4_capture_profiles (id,owner,name,previous_id,characters,state)
       VALUES ($1,$2,$3,$4,$5,'queued') RETURNING *`,
        [id, owner, name, previous, characters],
      )
    ).rows[0];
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
