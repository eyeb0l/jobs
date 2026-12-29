import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { fingerprintOf } from "./dedupe";
import { dataDir } from "./env";
import { linkKey, urlDedupeKey } from "./job-url";

const MIGRATIONS: (string | ((db: DatabaseSync) => void))[] = [
  /* 1: initial schema */ `
  CREATE TABLE auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    passphrase_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE cv (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    structured TEXT,
    raw_text TEXT,
    file_name TEXT,
    file_mime TEXT,
    file_data TEXT,
    parse_report TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    external_id TEXT,
    url TEXT,
    apply_url TEXT,
    title TEXT NOT NULL,
    company TEXT,
    location TEXT,
    remote TEXT NOT NULL DEFAULT 'unknown',
    salary_min REAL,
    salary_max REAL,
    salary_currency TEXT,
    salary_period TEXT,
    salary_text TEXT,
    contract_type TEXT,
    description TEXT NOT NULL DEFAULT '',
    description_truncated INTEGER NOT NULL DEFAULT 0,
    posted_at TEXT,
    closing_date TEXT,
    dedupe_key TEXT NOT NULL UNIQUE,
    fingerprint TEXT NOT NULL,
    triage TEXT NOT NULL DEFAULT 'new',
    location_ok INTEGER NOT NULL DEFAULT 1,
    filter_reason TEXT,
    prescore REAL,
    match_score REAL,
    match_verdict TEXT,
    match_json TEXT,
    match_model TEXT,
    matched_at TEXT,
    match_error TEXT,
    cover_letter_requested INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX jobs_fingerprint ON jobs (fingerprint);
  CREATE INDEX jobs_triage ON jobs (triage, location_ok);
  CREATE TABLE applications (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL UNIQUE REFERENCES jobs (id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    applied_at TEXT,
    method TEXT,
    next_action TEXT,
    next_action_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE application_events (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    status TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX events_app ON application_events (application_id, created_at);
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    model TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX documents_job ON documents (job_id, created_at);
  CREATE TABLE fetch_runs (
    id TEXT PRIMARY KEY,
    trigger TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    summary TEXT,
    error TEXT
  );
  CREATE TABLE ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    task TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL,
    error TEXT
  );
  `,
  /* 2: browser-extension tokens */ `
  CREATE TABLE api_tokens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  );
  `,
  /* 3: URL dedupe keys keep identifying query parameters (see job-url.ts) */ (db) => {
    const rows = db.prepare("SELECT id, url, dedupe_key FROM jobs WHERE dedupe_key LIKE 'url:%' AND url IS NOT NULL").all() as { id: string; url: string; dedupe_key: string }[];
    const taken = db.prepare("SELECT 1 FROM jobs WHERE dedupe_key = ?");
    const update = db.prepare("UPDATE jobs SET dedupe_key = ? WHERE id = ?");
    for (const r of rows) {
      const key = urlDedupeKey(r.url);
      // On a clash (two old rows that now canonicalise alike), the row keeps its old key.
      if (key !== r.dedupe_key && !taken.get(key)) update.run(key, r.id);
    }
  },
  /* 4: per-browser permission to fill application forms (off for existing connections) */ (db) => {
    const cols = db.prepare("PRAGMA table_info(api_tokens)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "autofill")) db.exec("ALTER TABLE api_tokens ADD COLUMN autofill INTEGER NOT NULL DEFAULT 0");
  },
  /* 5: quick screening with the Decisions endpoint (see matching/screen.ts) */ (db) => {
    const cols = new Set((db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[]).map((c) => c.name));
    for (const [name, type] of [
      ["screen_score", "REAL"],
      ["screen_blocker", "REAL"],
      ["screen_json", "TEXT"],
      ["screen_model", "TEXT"],
      ["screened_at", "TEXT"],
      ["screen_error", "TEXT"],
    ]) {
      if (!cols.has(name!)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} ${type}`);
    }
  },
  /* 6: explicit, review-only batches for the skipped-vacancy backlog */ (db) => {
    const cols = db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "screen_review_only")) db.exec("ALTER TABLE jobs ADD COLUMN screen_review_only INTEGER NOT NULL DEFAULT 0");
    db.exec(`CREATE TABLE IF NOT EXISTS skipped_screen_batches (
    id TEXT PRIMARY KEY,
    job_ids TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    keyword_threshold REAL NOT NULL,
    estimated_tokens INTEGER NOT NULL,
    estimated_usd REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'quoted',
    created_at TEXT NOT NULL,
    finished_at TEXT,
    summary TEXT
  );`);
  },
  /* 7: conversation preparation and immutable copies of submitted documents */ (db) => {
    const cols = db.prepare("PRAGMA table_info(applications)").all() as { name: string }[];
    if (!cols.some(c => c.name === "conversation")) db.exec("ALTER TABLE applications ADD COLUMN conversation TEXT NOT NULL DEFAULT 'employer'");
    db.exec(`CREATE TABLE IF NOT EXISTS submitted_documents (
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    PRIMARY KEY (job_id, kind)
  );
  CREATE TABLE IF NOT EXISTS preparation_briefs (
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    conversation TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    request_id TEXT NOT NULL,
    result TEXT,
    PRIMARY KEY (job_id, stage, conversation)
  );`);
  },
  /* 8: keep application history when the editable applied date is cleared */ (db) => {
    const cols = db.prepare("PRAGMA table_info(applications)").all() as { name: string }[];
    if (cols.some(c => c.name === "submission_defaults_used")) return;
    // Older trackers did not log date edits or document removals. Preserve their submitted copies and gaps.
    db.exec(`ALTER TABLE applications ADD COLUMN submission_defaults_used INTEGER NOT NULL DEFAULT 0;
      UPDATE applications SET submission_defaults_used = 1;`);
  },
  /* 9: NIJobs direct applications. Keep the listing number after deletion so an
     uncertain or confirmed submission cannot be retried by importing another URL. */ (db) => {
    const cols = db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[];
    if (!cols.some(c => c.name === "match_basis")) db.exec("ALTER TABLE jobs ADD COLUMN match_basis TEXT");
    db.exec(`CREATE TABLE IF NOT EXISTS auto_apply_attempts (
    id TEXT PRIMARY KEY,
    job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
    listing TEXT NOT NULL,
    browser_id TEXT NOT NULL,
    rule TEXT NOT NULL,
    basis TEXT NOT NULL,
    state TEXT NOT NULL,
    reason TEXT,
    letter INTEGER NOT NULL DEFAULT 0,
    cv_id TEXT,
    letter_id TEXT,
    documents_hash TEXT,
    pending TEXT,
    started_at TEXT NOT NULL,
    writing_at TEXT,
    sending_at TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS auto_apply_job ON auto_apply_attempts(job_id, updated_at);
  CREATE UNIQUE INDEX IF NOT EXISTS auto_apply_once ON auto_apply_attempts(listing)
    WHERE state NOT IN ('checked', 'archived');
  CREATE TRIGGER IF NOT EXISTS forget_auto_apply_documents BEFORE DELETE ON jobs BEGIN
    UPDATE auto_apply_attempts SET pending = NULL,
      state = CASE WHEN state IN ('sent','sending','unknown') THEN state ELSE 'archived' END
    WHERE job_id = OLD.id;
  END;`);
  },
  /* 10: which AI calls ran, and were charged, in fast mode */ (db) => {
    const cols = db.prepare("PRAGMA table_info(ai_usage)").all() as { name: string }[];
    if (!cols.some(c => c.name === "fast")) db.exec("ALTER TABLE ai_usage ADD COLUMN fast INTEGER NOT NULL DEFAULT 0");
  },
  /* 11: bulk-apply packs. The items are also the work queue (see bulk-apply.ts). */ `
  CREATE TABLE IF NOT EXISTS bulk_apply_batches (
    id TEXT PRIMARY KEY,
    stopped TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bulk_apply_items (
    batch_id TEXT NOT NULL REFERENCES bulk_apply_batches(id) ON DELETE CASCADE,
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    error TEXT,
    queued_at TEXT NOT NULL,
    finished_at TEXT,
    PRIMARY KEY (batch_id, job_id)
  );
  CREATE INDEX IF NOT EXISTS bulk_apply_job ON bulk_apply_items(job_id);
  CREATE INDEX IF NOT EXISTS bulk_apply_document ON bulk_apply_items(document_id);
  `,
  /* 12: the relocation place whose job board search found an advert, and every place a remote role is
     limited to as a JSON array, since its location text may list only the first few (see location.ts) */ (db) => {
    const cols = db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[];
    for (const name of ["found_near", "remote_regions"]) {
      if (!cols.some(c => c.name === name)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} TEXT`);
    }
  },
  /* 13: look up possible duplicates by employer and by link (see dedupe.ts). The identities are
     linkKey of each link. A change to linkKey or fingerprintOf needs a migration that recalculates them. */ (db) => {
    const cols = db.prepare("PRAGMA table_info(jobs)").all() as { name: string }[];
    for (const name of ["url_identity", "apply_identity"]) {
      if (!cols.some(c => c.name === name)) db.exec(`ALTER TABLE jobs ADD COLUMN ${name} TEXT`);
    }
    const update = db.prepare("UPDATE jobs SET fingerprint = ?, url_identity = ?, apply_identity = ? WHERE id = ?");
    const rows = db.prepare("SELECT id, title, company, url, apply_url FROM jobs").all() as
      { id: string; title: string; company: string | null; url: string | null; apply_url: string | null }[];
    for (const row of rows) {
      update.run(fingerprintOf(row), row.url ? linkKey(row.url) : null, row.apply_url ? linkKey(row.apply_url) : null, row.id);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS jobs_url_identity ON jobs (url_identity);
      CREATE INDEX IF NOT EXISTS jobs_apply_identity ON jobs (apply_identity);`);
  },
  /* 14: bind queued CVs and retries to the inputs reviewed before launch. */ (db) => {
    const cols = db.prepare("PRAGMA table_info(bulk_apply_items)").all() as { name: string }[];
    if (!cols.some(c => c.name === "review_basis")) db.exec("ALTER TABLE bulk_apply_items ADD COLUMN review_basis TEXT");
    const packs = db.prepare("PRAGMA table_info(bulk_apply_batches)").all() as { name: string }[];
    if (!packs.some(c => c.name === "retry_revision")) db.exec("ALTER TABLE bulk_apply_batches ADD COLUMN retry_revision TEXT");
  },
];

const g = globalThis as unknown as { __jobsDb?: DatabaseSync };

function openDb(): DatabaseSync {
  const dir = dataDir();
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "jobs.db");
  const db = new DatabaseSync(/*turbopackIgnore: true*/ file);
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ f)) fs.chmodSync(/*turbopackIgnore: true*/ f, 0o600);
  }
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.prepare("SELECT version FROM schema_version").get() as { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) db.prepare("INSERT INTO schema_version (version) VALUES (0)").run();
  while (version < MIGRATIONS.length) {
    db.exec("BEGIN");
    try {
      const m = MIGRATIONS[version]!;
      if (typeof m === "string") db.exec(m);
      else m(db);
      version += 1;
      db.prepare("UPDATE schema_version SET version = ?").run(version);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return db;
}

export function db(): DatabaseSync {
  if (!g.__jobsDb) g.__jobsDb = openDb();
  return g.__jobsDb;
}

type Params = SQLInputValue[];
export const all = <T>(sql: string, ...params: Params) => db().prepare(sql).all(...params) as T[];
export const get = <T>(sql: string, ...params: Params) => db().prepare(sql).get(...params) as T | undefined;
export const run = (sql: string, ...params: Params) => db().prepare(sql).run(...params);

export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
}

export const now = () => new Date().toISOString();
