import express from 'express';
import fs from 'fs';
import path from 'path';
import { spawn, execFile } from 'child_process';
import { fileURLToPath } from 'url';
import { loadLedger } from '../../delivery/lib/releases.mjs';
import { releaseReport } from '../../delivery/lib/releasereport.mjs';
import { loadPrLedger } from '../../delivery/lib/prledger.mjs';
import { repoUpdates, buildsByPr } from '../../delivery/lib/repoupdates.mjs';
import { KIOSK_ROOT, repoStamp } from '../services/changes/repos.js';
import * as s3sync from '../services/tenants/s3sync.js';
import { sameMachineOnly } from './reviews.js';

// Release & PRs data for the My Tracker tabs. The data file is written by backend/delivery/scripts/daily.mjs
// (the "Run latest report" button below); this route only filters it. Read-only for Jira and GitHub.
// Per-PR AI analysis is started on request by scripts/analyze-pr.mjs.
const router = express.Router();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DELIVERY_DIR = path.resolve(HERE, '../../delivery'); // scripts, libs and config.json (in this repo)
const DATA_DIR = process.env.NGK_DATA_DIR ? path.resolve(process.env.NGK_DATA_DIR) : path.resolve(HERE, '../../data/delivery'); // ledgers, caches, delivery.json (git-ignored)
const DATA_FILE = path.join(DATA_DIR, '.cache', 'data', 'delivery.json');
const NODE_ENV = () => ({ ...process.env, PATH: `${process.env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin` });

const loadData = () => {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return null; }
};
const configuredRepos = () => {
  try { return JSON.parse(fs.readFileSync(path.join(DELIVERY_DIR, 'config.json'), 'utf8')).repos || []; } catch { return []; }
};
const noData = (res) => res.status(404).json({ success: false, error: 'No delivery data yet. Click "Run latest report".' });

// GET /api/delivery/meta
router.get('/delivery/meta', (req, res) => {
  const d = loadData();
  if (!d) return noData(res);
  res.json({ success: true, data: { generatedAt: d.generatedAt, day: d.day, window: d.window, lastReleasedDay: d.lastReleasedDay, tenants: d.tenants, envs: d.envs, timing: d.timing || null, prsGeneratedAt: d.prsGeneratedAt || null, prsTiming: d.prsTiming || null,
    counts: { releases: d.releases.length, toRelease: d.toRelease.length, prsToday: d.prs.filter((p) => p.day === d.day).length, prsPendingAi: d.pendingAi || 0, openPrs: (d.openPrs || []).length } } });
});

// GET /api/delivery/release-report — the Releases tab: every release of the last two months, with the S3 check against the local copy.
router.get('/delivery/release-report', (req, res) => {
  try {
    const ledger = loadLedger();
    if (!ledger.updated) return noData(res);
    const n = new Date();
    const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    res.json({ success: true, data: { today, updated: ledger.updated, rows: releaseReport({ ledger, today }) } });
  } catch (e) { console.error('Release report failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
});

// The S3 Sync section. Refresh copies the bucket to the local folder with the user's own AWS login, so only this Mac may start it.
const AWS_AUTH = /ExpiredToken|token (has )?expired|Unable to locate credentials|InvalidAccessKeyId|SignatureDoesNotMatch|SSO|credentials/i;
const s3State = () => {
  const s = s3sync.status();
  const failed = s.state === 'error' ? s.error : s.errors?.length ? `${s.errors.length} folder(s) did not sync: ${s.errors[0]}` : null;
  return { state: failed ? 'error' : s.state, done: s.done || 0, total: s.total || 0, finishedAt: s.finishedAt || null, mirrorExists: s.mirrorExists,
    error: failed && (AWS_AUTH.test(failed) ? 'AWS login expired or missing. Log in to AWS, then press Refresh.' : failed) };
};
router.get('/delivery/s3-sync', (req, res) => res.json({ success: true, data: s3State() }));
router.post('/delivery/s3-sync', sameMachineOnly, (req, res) => { s3sync.startRefresh(); res.status(202).json({ success: true, data: s3State() }); });

// GET /api/delivery/repo-updates — the Repo updates tab: PRs of the last two months; merged ones with the build that carries them.
const git = (repo, args) => new Promise((resolve) => {
  execFile('git', ['-C', path.join(KIOSK_ROOT, repo), ...args], { timeout: 30000, maxBuffer: 50 * 1024 * 1024 }, (err, out) => resolve(err ? null : out));
});
let buildCache = { stamp: null, repos: new Map() };
const buildsFor = async (repo) => {
  if (!buildCache.repos.has(repo)) {
    const [log, tags] = await Promise.all([
      git(repo, ['log', '--all', '--since=100.days', '--format=%H%x1f%P%x1f%ct%x1f%s']),
      git(repo, ['for-each-ref', '--sort=creatordate', '--format=%(refname:short)|%(creatordate:short)|%(objectname)|%(*objectname)', 'refs/tags']),
    ]);
    buildCache.repos.set(repo, log === null || tags === null ? null : buildsByPr(log, tags));
  }
  return buildCache.repos.get(repo);
};
router.get('/delivery/repo-updates', async (req, res) => {
  const d = loadData();
  if (!d) return noData(res);
  try {
    const stamp = repoStamp();
    if (stamp !== buildCache.stamp) buildCache = { stamp, repos: new Map() };
    const known = (d.tenants || []).filter((t) => /^[A-Z]{2,6}(-[A-Z]{2,3})?$/.test(t) && t !== 'TI-XX');
    const now = new Date();
    const day = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const rows = await repoUpdates({ ledgerPrs: Object.values(loadPrLedger().prs), dataPrs: d.prs, openPrs: d.openPrs || [], known, from: day(new Date(now.getTime() - 62 * 86400000)), buildsFor });
    res.json({ success: true, data: { today: day(now), fetchedAt: d.prsGeneratedAt || d.generatedAt, rows } });
  } catch (e) { console.error('Repo updates failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
});

// ---- Run latest report / Fetch latest PRs: one at a time (both write the same data file).
// The full run is not --no-save, so it covers PRs merged since the previous run and moves that marker forward.
// "PRs only" (--prs-only) skips the Jira sprint and release sync, so it is much quicker, and it leaves the marker alone.
let job = { state: 'idle', kind: null, startedAt: null, finishedAt: null, log: [] };

/** Start the daily report for the 8 AM schedule (see services/dailySchedule.js). Returns false when another run is in progress. */
export const runScheduledReport = () => {
  if (job.state === 'running') return false;
  launch('full', []);
  return true;
};

const startJob = (res, kind, extraArgs = []) => {
  if (job.state === 'running') return res.status(409).json({ success: false, error: 'A report is already running', data: job });
  launch(kind, extraArgs);
  res.status(202).json({ success: true, data: job });
};

function launch(kind, extraArgs) {
  job = { state: 'running', kind, startedAt: new Date().toISOString(), finishedAt: null, log: [] };
  const child = spawn(process.execPath, [path.join(DELIVERY_DIR, 'scripts', 'daily.mjs'), ...extraArgs], { cwd: DELIVERY_DIR, env: NODE_ENV() });
  const keep = (buf) => { job.log.push(...String(buf).split('\n').filter(Boolean)); job.log = job.log.slice(-40); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('error', (e) => { job.state = 'failed'; job.finishedAt = new Date().toISOString(); job.log.push(`Could not start: ${e.message}`); });
  child.on('close', (code) => { job.finishedAt = new Date().toISOString(); job.state = code === 0 ? 'done' : 'failed'; });
}

router.post('/delivery/refresh', (req, res) => startJob(res, 'full'));
router.post('/delivery/refresh-prs', (req, res) => startJob(res, 'prs', ['--prs-only']));
// "Refresh releases" (--releases-only) re-reads Jira only: releases and To Release Today. PR lists, the PR ledger and the marker are left alone.
router.post('/delivery/refresh-releases', (req, res) => startJob(res, 'releases', ['--releases-only']));

router.get('/delivery/refresh/status', (req, res) => res.json({ success: true, data: job }));

// ---- AI analysis of one PR, on request (merged or open). state: running | done | queued (claude CLI unusable; request saved for a Claude session) | failed
const analyses = new Map();
const MAX_PARALLEL = 2;

router.post('/delivery/prs/:repo/:number/analyze', (req, res) => {
  const { repo } = req.params;
  const number = Number(req.params.number);
  if (!configuredRepos().includes(repo) || !Number.isInteger(number) || number <= 0) return res.status(400).json({ success: false, error: 'Unknown repo or PR number' });
  const id = `${repo}#${number}`;
  if (analyses.get(id)?.state === 'running') return res.status(409).json({ success: false, error: 'Already running', data: analyses.get(id) });
  if ([...analyses.values()].filter((j) => j.state === 'running').length >= MAX_PARALLEL) return res.status(429).json({ success: false, error: 'Two analyses are already running; try again in a minute' });
  const j = { id, state: 'running', startedAt: new Date().toISOString(), finishedAt: null, message: '' };
  analyses.set(id, j);
  const child = spawn(process.execPath, [path.join(DELIVERY_DIR, 'scripts', 'analyze-pr.mjs'), '--repo', repo, '--pr', String(number)], { cwd: DELIVERY_DIR, env: NODE_ENV() });
  let out = '';
  const keep = (b) => { out += String(b); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('error', (e) => { j.state = 'failed'; j.finishedAt = new Date().toISOString(); j.message = `Could not start: ${e.message}`; });
  child.on('close', (code) => {
    j.finishedAt = new Date().toISOString();
    j.state = code === 0 ? 'done' : code === 3 ? 'queued' : 'failed';
    const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
    j.message = (code === 3 ? lines.find((l) => l.startsWith('CLI_UNAVAILABLE')) : lines[lines.length - 1]) || '';
  });
  res.status(202).json({ success: true, data: j });
});

router.get('/delivery/prs/analyze/status', (req, res) => res.json({ success: true, data: Object.fromEntries(analyses) }));

export default router;
