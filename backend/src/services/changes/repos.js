// What changed in each kiosk repo, by build: every tag in the date range is a build, shown with the commits since the previous build.
// Read-only git on the local clones; `fetchAll` brings tags and branches up to date first (Refresh only).
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const KIOSK_ROOT = process.env.KIOSK_REPOS_DIR || path.join(os.homedir(), 'Documents/git/kiosk');
const MAX_COMMITS = 60;

const git = (repo, args, timeout = 30000) => new Promise((resolve, reject) => {
  execFile('git', ['-C', repo, ...args], { timeout, maxBuffer: 20 * 1024 * 1024 }, (err, out, errOut) => {
    if (err) reject(new Error((errOut || err.message).trim().split('\n')[0].slice(0, 200))); else resolve(out);
  });
});

export const listRepos = (root = KIOSK_ROOT) => {
  try { return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, '.git'))).map((d) => d.name).sort(); } catch { return []; }
};

/** Fetches tags and branches of every repo (4 at a time). A repo that fails is reported, the rest carry on. */
export const fetchAll = async (root = KIOSK_ROOT, run = git) => {
  const queue = listRepos(root); const errors = [];
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const r = queue.shift();
      try { await run(path.join(root, r), ['fetch', '--tags', '--quiet', '--prune'], 90000); } catch (e) { errors.push(`${r}: ${e.message}`); }
    }
  }));
  return errors;
};

export const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isNoise = (subject) => /^\[maven-release-plugin\]/i.test(subject);

/** Ticket keys and known tenants named in a commit subject. */
export const parseSubject = (subject, tenants = []) => {
  const keys = [...new Set(subject.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || [])].filter((k) => !tenants.includes(k));
  const upper = subject.toUpperCase();
  const found = tenants.filter((t) => upper.split(/[^A-Z0-9-]+/).includes(t.toUpperCase()));
  return { keys, tenants: found };
};

/** Builds (tags) created between two local days, newest first, each with its commits since the previous build. */
export const repoBuilds = async ({ from, to, root = KIOSK_ROOT, tenants = [], run = git }) => {
  const out = [];
  for (const repo of listRepos(root)) {
    const dir = path.join(root, repo);
    let refs = '';
    try { refs = await run(dir, ['for-each-ref', '--sort=-creatordate', '--format=%(refname:short)|%(creatordate:iso-strict)', 'refs/tags']); } catch { continue; }
    const tags = refs.split('\n').filter(Boolean).map((l) => { const i = l.lastIndexOf('|'); return { tag: l.slice(0, i), at: l.slice(i + 1) }; })
      .filter((t) => !/-JAVA\d+$/i.test(t.tag) && t.at && localDay(t.at) >= from && localDay(t.at) <= to);
    for (const t of tags) {
      let prev = null; let commits = []; let note = null;
      try { prev = (await run(dir, ['describe', '--tags', '--abbrev=0', '--exclude=*JAVA*', `${t.tag}^`])).trim() || null; } catch { prev = null; }
      try {
        const raw = await run(dir, ['log', '--no-merges', '--format=%h%x1f%cI%x1f%an%x1f%s', prev ? `${prev}..${t.tag}` : `-${MAX_COMMITS}`, ...(prev ? [] : [t.tag])]);
        commits = raw.split('\n').filter(Boolean).map((l) => { const [sha, at, author, subject] = l.split('\x1f'); return { sha, at, author, subject, ...parseSubject(subject, tenants) }; });
      } catch (e) { note = `could not read commits: ${e.message}`; }
      const total = commits.length;
      const real = commits.filter((c) => !isNoise(c.subject));
      const keys = [...new Set(real.flatMap((c) => c.keys))];
      out.push({ repo, tag: t.tag, prev, at: t.at, day: localDay(t.at), commits: real.slice(0, MAX_COMMITS), commitCount: real.length, buildOnly: total > 0 && real.length === 0, truncated: real.length > MAX_COMMITS, tenants: [...new Set(real.flatMap((c) => c.tenants))], keys, note });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
};

/** A cheap stamp of "did anything change": the modified times of each repo's tag and ref files (no git calls). A fetch or a local tag changes it. */
export const repoStamp = (root = KIOSK_ROOT) => listRepos(root).map((r) => {
  const t = (f) => { try { return Math.round(fs.statSync(path.join(root, r, '.git', f)).mtimeMs); } catch { return 0; } };
  return `${r}:${t('packed-refs')}:${t('refs/tags')}:${t('FETCH_HEAD')}`;
}).join('|');
