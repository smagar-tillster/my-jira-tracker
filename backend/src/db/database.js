import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

/**
 * Two files, one connection.
 *  - the STATE file (tracker-state.db, in STATE_DIR) holds what only you can make: marks, tags, lists, tenant setup, read marks.
 *    It is small, so it can sit in a synced folder (OneDrive); it uses a rollback journal (no -wal/-shm files) so a sync client has one file to copy.
 *  - the CACHE file (tracker-cache.db, in DATA_DIR) holds copies of Jira and S3 that a Refresh rebuilds. It stays local.
 * The state file is attached as schema "state", so existing queries that name a table without a schema keep working.
 */
export const STATE_TABLES = new Set([
  'issue_tags', 'issue_important', 'issue_myday', 'feteam_members', 'client_regions', 'accomplishments',
  'qa_known', 'qa_new', 'qa_state',
  'tenants', 'tenant_links', 'tenant_fields', 'tenant_log', 'tenant_check_groups', 'tenant_check_items', 'tenant_changes',
]);
/** Tables found only in an older database (no code here creates them) that hold your own data: carried over to the state file as they are. */
const LEGACY_OWN_TABLES = ['todos', 'todo_categories', 'todo_checklist'];
/** Months of history kept in the tables that only grow. */
export const KEEP_MONTHS = 6;

export const dataDir = () => process.env.DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'data');
export const stateDir = () => process.env.STATE_DIR || dataDir();
export const paths = () => ({
  cache: path.join(dataDir(), 'tracker-cache.db'),
  state: path.join(stateDir(), 'tracker-state.db'),
  legacy: path.join(dataDir(), 'tracker.db'),
});

let _db = null;
let _stateId = null;        // device and inode of the state file when it was opened: a sync client (OneDrive) can replace the file under an open connection
let _freshState = false;   // the state file did not exist when this connection opened: the one moment an older tracker.db is copied in

const fileId = (f) => { try { const st = fs.statSync(f); return `${st.dev}:${st.ino}`; } catch { return null; } };

export function getDb() {
  // the state file was replaced or removed while we held it open (SQLITE_READONLY_DBMOVED): open it again, so the next write goes to the file that is there now
  if (_db && _stateId !== fileId(paths().state)) { const keep = _freshState; closeDb(); _freshState = keep; }
  if (!_db) {
    const p = paths();
    fs.mkdirSync(path.dirname(p.cache), { recursive: true });
    fs.mkdirSync(path.dirname(p.state), { recursive: true });
    _freshState = !fs.existsSync(p.state);
    _db = new Database(p.cache);
    _db.pragma('journal_mode = WAL');
    _db.pragma('busy_timeout = 5000');
    _db.prepare('ATTACH DATABASE ? AS state').run(p.state);
    _db.pragma('state.journal_mode = DELETE');   // one file: nothing for a sync client to catch half-written
    _db.pragma('foreign_keys = ON');
    _stateId = fileId(p.state);
  }
  return _db;
}

/** Closes the connection (tests and shutdown). The next getDb() opens again. */
export function closeDb() { _stateId = null; _freshState = false; if (_db) { try { _db.close(); } catch { /* already closed */ } _db = null; } }

const tableOf = (stmt) => (/(?:CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS|\bON)\s+(\w+)/i.exec(stmt) || [])[1];
/** Runs schema statements, putting the ones for state tables into the state file. */
const createAll = (db, sql) => {
  const stmts = sql.replace(/--.*$/gm, '').split(';').map((x) => x.trim()).filter(Boolean);
  for (const st of stmts) {
    const t = tableOf(st);
    if (t && STATE_TABLES.has(t)) {
      db.exec(st.replace(/^(CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+)(\w+)/i, '$1state.$2').replace(/^(CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+)(\w+)/i, '$1state.$2'));
    } else db.exec(st);
  }
};

const cutoffIso = (months, now = new Date()) => { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString(); };

/** Drops history older than KEEP_MONTHS from the tables that only grow. Returns how many rows went. */
export function pruneOld(db = getDb(), { months = KEEP_MONTHS, now = new Date() } = {}) {
  const cut = cutoffIso(months, now);
  let n = 0;
  n += db.prepare('DELETE FROM tenant_changes WHERE at < ?').run(cut).changes;
  n += db.prepare('DELETE FROM tenant_log WHERE at < ?').run(cut).changes;
  n += db.prepare('DELETE FROM qa_new WHERE read_at IS NOT NULL AND first_seen_at < ?').run(cut).changes;
  n += db.prepare('DELETE FROM trend_ai WHERE created_at < ?').run(cut).changes;
  return n;
}

/**
 * One time, when the state file does not exist yet and an older single-file tracker.db sits in DATA_DIR: copies your own tables into the state file.
 * The old file is only read, never changed; the cache file starts empty and a Refresh fills it. Returns the tables copied, or null when nothing was to do.
 */
export function migrateLegacy(db) {
  const p = paths();
  if (!_freshState) return null;
  _freshState = false;
  if (!fs.existsSync(p.legacy)) return null;
  let old;
  try { old = new Database(p.legacy, { readonly: true, fileMustExist: true }); } catch { return null; }
  const copied = [];
  try {
    const have = new Set(old.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    db.exec('BEGIN');
    try {
      for (const t of [...STATE_TABLES, ...LEGACY_OWN_TABLES]) {
        if (!have.has(t)) continue;
        const oldCols = old.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
        const target = STATE_TABLES.has(t) ? `state.${t}` : null;
        if (!target) {   // a table this code does not know: copy its definition too
          const ddl = old.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?").get(t).sql;
          db.exec(ddl.replace(/^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?("?\w+"?)/i, `CREATE TABLE IF NOT EXISTS state.${t}`));
        }
        const dest = target || `state.${t}`;
        const newCols = db.prepare(`PRAGMA state.table_info("${t}")`).all().map((c) => c.name);
        const cols = oldCols.filter((c) => newCols.includes(c));
        if (!cols.length) continue;
        const list = cols.map((c) => `"${c}"`).join(', ');
        const ins = db.prepare(`INSERT OR IGNORE INTO ${dest} (${list}) VALUES (${cols.map(() => '?').join(', ')})`);
        for (const row of old.prepare(`SELECT ${list} FROM "${t}"`).iterate()) ins.run(...cols.map((c) => row[c]));
        copied.push(t);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  } finally { old.close(); }
  return copied;
}

export function initDb() {
  const db = getDb();

  createAll(db, `
    CREATE TABLE IF NOT EXISTS issue_tags (
      issue_key TEXT NOT NULL,
      tag       TEXT NOT NULL,
      PRIMARY KEY (issue_key, tag)
    );

    CREATE TABLE IF NOT EXISTS issue_important (
      issue_key TEXT PRIMARY KEY,
      important INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS issue_myday (
      issue_key TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS feteam_members (
      assignee  TEXT PRIMARY KEY,
      is_member INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS client_regions (
      client TEXT PRIMARY KEY,
      region TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accomplishments (
      id         TEXT PRIMARY KEY,
      type       TEXT NOT NULL DEFAULT 'manual',
      title      TEXT NOT NULL,
      detail     TEXT,
      issue_key  TEXT,
      sprint     TEXT,
      date       TEXT NOT NULL,
      category   TEXT NOT NULL DEFAULT 'other',
      impact     TEXT NOT NULL DEFAULT 'medium',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Quick Analysis: every sprint ticket seen at an earlier run, the ones that were new (with whether they were marked read),
    -- the model's analysis per ticket, and the last report with its run state. Times are UTC ISO-8601.
    CREATE TABLE IF NOT EXISTS qa_known (
      issue_key     TEXT PRIMARY KEY,
      first_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qa_new (
      issue_key     TEXT PRIMARY KEY,
      first_seen_at TEXT NOT NULL,
      read_at       TEXT
    );

    CREATE TABLE IF NOT EXISTS qa_analysis (
      issue_key  TEXT PRIMARY KEY,
      updated    TEXT NOT NULL,
      json       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qa_state (
      id               INTEGER PRIMARY KEY CHECK (id = 1),
      last_run_at      TEXT,
      last_status      TEXT,
      last_error       TEXT,
      last_duration_ms INTEGER,
      report_json      TEXT,
      viewed_at        TEXT,
      group_hash       TEXT,
      group_json       TEXT
    );

    -- Trends: a local copy of the NGK tickets that were in a sprint, with only what the trend pages count. Times are ISO-8601 as Jira gave them.
    CREATE TABLE IF NOT EXISTS tenants (
      id          TEXT PRIMARY KEY,
      brand       TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'Onboarding',
      uat_date    TEXT,
      prod_date   TEXT,
      pos         TEXT,
      payment     TEXT,
      menu_source TEXT,
      kiosk_model TEXT,
      loyalty     TEXT,
      fiscal      TEXT,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_links (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      label     TEXT NOT NULL,
      url       TEXT NOT NULL,
      sort      INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tenant_fields (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      grp       TEXT NOT NULL DEFAULT 'Program',
      label     TEXT NOT NULL,
      value     TEXT,
      sort      INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS s3_files (
      path   TEXT PRIMARY KEY,
      tenant TEXT NOT NULL,
      scope  TEXT NOT NULL,
      env    TEXT NOT NULL,
      hash   TEXT NOT NULL,
      size   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_s3_files_tenant ON s3_files(tenant);

    CREATE TABLE IF NOT EXISTS s3_deploy (
      path TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_changes (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant  TEXT NOT NULL,
      at      TEXT NOT NULL,
      scope   TEXT NOT NULL,
      env     TEXT NOT NULL,
      kind    TEXT NOT NULL,
      path    TEXT NOT NULL,
      summary TEXT NOT NULL,
      detail  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_changes_tenant ON tenant_changes(tenant, at);

    CREATE TABLE IF NOT EXISTS tenant_facts (
      tenant TEXT NOT NULL,
      key    TEXT NOT NULL,
      value  TEXT,
      PRIMARY KEY (tenant, key)
    );

    CREATE TABLE IF NOT EXISTS tenant_log (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      at        TEXT NOT NULL,
      kind      TEXT NOT NULL DEFAULT 'note',
      text      TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_check_groups (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      title     TEXT NOT NULL,
      sort      INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tenant_check_items (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id  INTEGER NOT NULL REFERENCES tenant_check_groups(id) ON DELETE CASCADE,
      title     TEXT NOT NULL,
      done      INTEGER NOT NULL DEFAULT 0,
      na        INTEGER NOT NULL DEFAULT 0,
      due       TEXT,
      added     INTEGER NOT NULL DEFAULT 0,
      sort      INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS trend_tickets (
      issue_key          TEXT PRIMARY KEY,
      type               TEXT NOT NULL,
      created            TEXT,
      resolved           TEXT,
      status_category    TEXT,
      first_sprint_start TEXT,
      updated            TEXT,
      assignee           TEXT,
      clients            TEXT,
      summary            TEXT,
      description        TEXT,
      component          TEXT,
      components         TEXT,
      labels             TEXT,
      priority           TEXT
    );

    -- Trends: model answers kept by a hash of the numbers they were written from, so the same numbers never cost a second call.
    CREATE TABLE IF NOT EXISTS trend_ai (
      hash       TEXT PRIMARY KEY,
      kind       TEXT NOT NULL,
      model      TEXT,
      json       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trend_sync (
      id               INTEGER PRIMARY KEY CHECK (id = 1),
      last_sync_at     TEXT,
      last_full_at     TEXT,
      last_status      TEXT,
      last_error       TEXT,
      last_duration_ms INTEGER,
      last_count       INTEGER
    );
  `);

  // trend_tickets from before the assignee and clients columns existed
  const trendCols = db.prepare('PRAGMA table_info(trend_tickets)').all().map((c) => c.name);
  if (!trendCols.includes('assignee')) db.exec('ALTER TABLE trend_tickets ADD COLUMN assignee TEXT');
  if (!trendCols.includes('clients')) db.exec('ALTER TABLE trend_tickets ADD COLUMN clients TEXT');
  for (const col of ['summary', 'description', 'component', 'components', 'labels', 'priority']) if (!trendCols.includes(col)) db.exec(`ALTER TABLE trend_tickets ADD COLUMN ${col} TEXT`);
  // time logged on the ticket, in seconds (Jira's aggregate time spent); empty until the next read from Jira
  if (!trendCols.includes('time_spent')) db.exec('ALTER TABLE trend_tickets ADD COLUMN time_spent INTEGER');

  const moved = migrateLegacy(db);
  if (moved) console.log(`✓ Moved your data from tracker.db into the state file: ${moved.join(', ')}`);
  const dropped = pruneOld(db);
  if (dropped) console.log(`✓ Dropped ${dropped} rows older than ${KEEP_MONTHS} months`);

  console.log('✓ SQLite database initialized');
  return db;
}
