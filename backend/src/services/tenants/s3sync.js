// Refresh from S3: syncs the text-like files of each tenant folder of the bucket into the local mirror with the AWS CLI
// (the user's own credentials, read-only), then scans the mirror and records what changed. One run at a time; progress is polled.
import { execFile } from 'child_process';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { scanMirror, recordChanges, storeFacts } from './s3.js';

export const MIRROR_DIR = process.env.S3_MIRROR_DIR || path.join(os.homedir(), 'Documents/git/data/bk-kiosk-deploy');
export const BUCKET = process.env.S3_BUCKET || 'bk-kiosk-deploy';
const HEAVY = new Set(['POS-Backups', 'temp_test', 'staging', 'occ']);
const INCLUDE = ['*.json', '*.csv', '*.xml', '*.properties', '*.sql'];
const CONCURRENCY = 4;
const TIMEOUT_MS = 10 * 60 * 1000;

export const defaultRunAws = (args) => new Promise((resolve, reject) => {
  const env = { ...process.env, ...(process.env.S3_PROFILE ? { AWS_PROFILE: process.env.S3_PROFILE } : {}) };
  execFile('aws', args, { env, timeout: TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) reject(new Error((stderr || err.message).trim().split('\n').slice(-2).join(' ').slice(0, 300))); else resolve(stdout);
  });
});

export const syncArgs = (prefix, dir) => [
  's3', 'sync', `s3://${BUCKET}/${prefix}`, dir, '--only-show-errors', '--delete', '--exclude', '*',
  ...INCLUDE.flatMap((i) => ['--include', i]), '--exclude', '*credential*', '--exclude', '*secret*',
];

/** Runs `fn` (sync or async), trying again a few times when SQLite reports a disk I/O error. */
export const retryIo = async (fn, tries = 4, waitMs = 1500) => {
  for (let i = 1; ; i += 1) {
    try { return await fn(); } catch (e) {
      if (i >= tries || !/disk I\/O error|SQLITE_IOERR|database is locked|SQLITE_BUSY|readonly database|SQLITE_READONLY/i.test(`${e.code || ''} ${e.message}`)) throw e;
      await new Promise((r) => setTimeout(r, waitMs * i));
    }
  }
};

let job = { state: 'idle' };
export const status = () => ({ ...job, mirrorDir: MIRROR_DIR, mirrorExists: fs.existsSync(MIRROR_DIR) });

const pool = async (items, n, fn) => {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); }));
};

/** Starts a refresh in the background. `sync: false` only rescans what is already in the mirror. */
export const startRefresh = ({ sync = true, runAws = defaultRunAws, mirrorDir = MIRROR_DIR } = {}) => {
  if (job.state === 'running') return status();
  job = { state: 'running', phase: sync ? 'syncing' : 'scanning', startedAt: new Date().toISOString(), done: 0, total: 0, errors: [] };
  const mine = job;
  (async () => {
    try {
      if (sync) {
        const listing = await runAws(['s3', 'ls', `s3://${BUCKET}/`]);
        const prefixes = listing.split('\n').map((l) => l.match(/^\s*PRE (.+)\/\s*$/)?.[1]).filter((p) => p && !HEAVY.has(p));
        mine.total = prefixes.length;
        await pool(prefixes, CONCURRENCY, async (p) => {
          try { await runAws(syncArgs(p, path.join(mirrorDir, p))); } catch (e) { mine.errors.push(`${p}: ${e.message}`); }
          mine.done += 1;
        });
        if (mine.errors.length === prefixes.length && prefixes.length) throw new Error(mine.errors[0]);
      }
      mine.phase = 'scanning';
      const files = scanMirror(mirrorDir);
      // a synced folder (OneDrive) can briefly lock the database file: try the writes again before giving up
      const result = await retryIo(() => recordChanges(files));
      await retryIo(() => storeFacts(mirrorDir, [...new Set(files.map((f) => f.tenant))]));
      Object.assign(mine, { state: 'done', phase: 'done', finishedAt: new Date().toISOString(), baseline: result.baseline, changes: result.changes, files: result.files });
    } catch (e) {
      Object.assign(mine, { state: 'error', finishedAt: new Date().toISOString(), error: e.message });
    }
  })();
  return status();
};

/** For tests. */
export const resetJob = () => { job = { state: 'idle' }; };
