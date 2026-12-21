// The database is two files: your own data in a small state file, rebuildable copies in a cache file. Run: node --test delivery/test/dbsplit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbsplit-'));
const dataDir = path.join(tmp, 'data'); const stateDir = path.join(tmp, 'state');
fs.mkdirSync(dataDir, { recursive: true });

// an older single-file database with your data, cache rows, an unknown table of yours and a stale-cache table
const old = new Database(path.join(dataDir, 'tracker.db'));
old.exec(`
  CREATE TABLE issue_important (issue_key TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO issue_important (issue_key) VALUES ('NGK-1'), ('NGK-2');
  CREATE TABLE qa_new (issue_key TEXT PRIMARY KEY, first_seen_at TEXT NOT NULL, read_at TEXT);
  INSERT INTO qa_new VALUES ('NGK-9', '2020-01-01T00:00:00.000Z', '2020-01-02T00:00:00.000Z'), ('NGK-10', '2099-01-01T00:00:00.000Z', NULL);
  CREATE TABLE todos (id INTEGER PRIMARY KEY, title TEXT);
  INSERT INTO todos VALUES (1, 'call someone');
  CREATE TABLE archive_cache (id INTEGER PRIMARY KEY, data_json TEXT);
  INSERT INTO archive_cache VALUES (1, 'x');
  CREATE TABLE s3_files (path TEXT PRIMARY KEY, tenant TEXT NOT NULL, scope TEXT NOT NULL, env TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL);
  INSERT INTO s3_files VALUES ('a', 't', 's', 'dev', 'h', 1);
`);
old.close();
const legacyBefore = fs.readFileSync(path.join(dataDir, 'tracker.db'));

process.env.DATA_DIR = dataDir; process.env.STATE_DIR = stateDir;
const D = await import('../../src/db/database.js');
const db = D.initDb();

test('your own data moves to the state file; cache tables start empty in the cache file', () => {
  assert.ok(fs.existsSync(path.join(stateDir, 'tracker-state.db')));
  assert.ok(fs.existsSync(path.join(dataDir, 'tracker-cache.db')));
  assert.deepEqual(db.prepare('SELECT issue_key FROM issue_important ORDER BY 1').all().map((r) => r.issue_key), ['NGK-1', 'NGK-2']);
  assert.equal(db.prepare('SELECT title FROM todos').get().title, 'call someone');        // a table only the old file had is carried over
  assert.equal(db.prepare('SELECT count(*) c FROM s3_files').get().c, 0);                  // rebuilt by a Refresh
  assert.equal(db.prepare("SELECT count(*) c FROM sqlite_master WHERE name = 'archive_cache'").get().c, 0);
});

test('state tables really live in the state file, cache tables in the cache file', () => {
  const inState = db.prepare("SELECT name FROM state.sqlite_master WHERE type='table'").all().map((r) => r.name);
  const inMain = db.prepare("SELECT name FROM main.sqlite_master WHERE type='table'").all().map((r) => r.name);
  for (const t of D.STATE_TABLES) { assert.ok(inState.includes(t), `${t} in state`); assert.ok(!inMain.includes(t), `${t} not in cache`); }
  assert.ok(inMain.includes('s3_files') && inMain.includes('trend_tickets'));
  assert.equal(db.pragma('state.journal_mode', { simple: true }), 'delete');              // one file, nothing for OneDrive to catch half-written
});

test('the old file is read only, and a second start does not copy again', () => {
  assert.deepEqual(fs.readFileSync(path.join(dataDir, 'tracker.db')), legacyBefore);
  db.prepare("DELETE FROM issue_important WHERE issue_key = 'NGK-2'").run();
  assert.equal(D.migrateLegacy(db), null);
  assert.deepEqual(db.prepare('SELECT issue_key FROM issue_important').all().map((r) => r.issue_key), ['NGK-1']);
});

test('history older than six months is dropped, newer and unread rows stay', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');
  db.prepare("INSERT INTO state.tenant_changes (tenant, at, scope, env, kind, path, summary) VALUES ('t', ?, 's', 'dev', 'k', 'p', 'old'), ('t', ?, 's', 'dev', 'k', 'p', 'new')").run('2026-05-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z');
  D.pruneOld(db, { now });
  assert.deepEqual(db.prepare('SELECT summary FROM tenant_changes').all().map((r) => r.summary), ['new']);
  assert.deepEqual(db.prepare('SELECT issue_key FROM qa_new').all().map((r) => r.issue_key), ['NGK-10']);   // the old read mark went, the unread one stays
});

test('a state file replaced under the open connection (a sync client) is opened again, and writes land in the new file', () => {
  const f = path.join(stateDir, 'tracker-state.db');
  db.prepare("INSERT OR IGNORE INTO issue_important (issue_key) VALUES ('NGK-77')").run();
  const before = D.getDb();
  // what a sync client does: put a different file at the same path (new inode)
  fs.copyFileSync(f, `${f}.new`); fs.renameSync(`${f}.new`, f);
  const after = D.getDb();
  assert.notEqual(after, before);                                                       // reopened
  after.prepare("INSERT OR IGNORE INTO issue_important (issue_key) VALUES ('NGK-78')").run();   // would throw "readonly database" on the old connection
  const check = new Database(f, { readonly: true });
  assert.ok(check.prepare("SELECT 1 FROM issue_important WHERE issue_key = 'NGK-78'").get());
  check.close();
});
