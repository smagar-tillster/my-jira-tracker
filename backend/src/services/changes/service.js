// The Changes tab: what changed in the kiosk repos (by build) and in the S3 bucket (software, menu, assets, content, config), over a date range,
// tied to the release tickets. Refresh = git fetch on the repos, then the S3 sync; one run at a time, polled; the app shows a notice when it ends.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as s3sync from '../tenants/s3sync.js';
import { changesBetween } from '../tenants/s3.js';
import fsStat from 'fs';
import { repoBuilds, fetchAll, listRepos, localDay, repoStamp, KIOSK_ROOT } from './repos.js';

export const fetchRepos = (root = KIOSK_ROOT) => fetchAll(root);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = () => (process.env.NGK_DATA_DIR ? path.resolve(process.env.NGK_DATA_DIR) : path.resolve(HERE, '../../../data/delivery'));
const loadDelivery = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR(), '.cache', 'data', 'delivery.json'), 'utf8')); } catch { return null; } };

export const CATEGORIES = ['software', 'menu', 'assets', 'content', 'promos', 'loyalty', 'config'];
const AUTH = /ExpiredToken|token (has )?expired|Unable to locate credentials|InvalidAccessKeyId|SignatureDoesNotMatch|SSO|credentials/i;

const clean = (subject, key) => subject.replace(new RegExp(`^${key}\\s*[:-]?\\s*`), '').replace(/^[A-Za-z]{2,6}-[A-Za-z]{2,6}(?:-[A-Za-z]+)?\s*[:-]\s*/, '').trim();
/** Fix, feature, improvement or other: from the words of the ticket title and its commits. */
export const typeOf = (text) => {
  const t = text.toLowerCase();
  if (/\b(fix|fixed|fixes|bug|issue|overlap|missing|broken|crash|error|wrong|incorrect|collaps|regression|revert)/.test(t)) return 'Fix';
  if (/\b(add|added|new|support|implement|introduc|enable|create)/.test(t)) return 'Feature';
  if (/\b(update|updated|redesign|improv|refactor|change|chang|remove|removed|rename|upgrade|bump|style)/.test(t)) return 'Improvement';
  return 'Other';
};
const slimRelease = (r) => ({ key: r.key, url: r.url, title: r.title, date: r.date, env: r.env, status: r.status, released: r.released, tenants: r.tenants });
const addDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDay(d.toISOString()); };

export const yesterday = () => addDays(localDay(new Date().toISOString()), -1);

/** Repo builds (tags) in the range with their tickets, summary and the releases that carry them. */
export const reposPart = async ({ from, to, tenants = [] }) => {
  const delivery = loadDelivery();
  const releases = delivery?.releases || [];
  const known = delivery?.tenants || [];
  const byTicket = new Map();
  for (const r of releases) for (const t of r.tickets || []) { const k = typeof t === 'string' ? t : t.key; if (k) (byTicket.get(k) || byTicket.set(k, []).get(k)).push(r); }

  const titles = new Map();   // ticket key -> Jira title, from the release tickets and the merged PRs
  for (const r of releases) for (const t of r.tickets || []) if (t.key && t.summary) titles.set(t.key, t.summary);
  for (const p of delivery?.prs || []) for (const t of p.tickets || []) if (t.key && t.summary) titles.set(t.key, t.summary);

  let repos = await repoBuilds({ from, to, tenants: known });
  repos = repos.map((b) => {
    const releasesOf = (k) => [...new Map((byTicket.get(k) || []).map((r) => [r.key, slimRelease(r)])).values()];
    const tickets = b.keys.map((k) => {
      const cs = b.commits.filter((c) => c.keys.includes(k));
      const own = cs.map((c) => clean(c.subject, k)).filter(Boolean);
      const title = titles.get(k) || own[0] || k;
      const changes = [...new Set(own)];
      const what = changes.length && changes.length <= 2 ? changes.join('; ') : clean(title, k);   // few commits say it better than a vague ticket title
      return { key: k, url: `https://tillster.atlassian.net/browse/${k}`, title, what, changes: changes.slice(0, 8), moreChanges: Math.max(0, changes.length - 8), type: typeOf(title) !== 'Other' ? typeOf(title) : typeOf(own.join(' ')), tenants: [...new Set(cs.flatMap((c) => c.tenants))],
        commits: cs.map((c) => ({ sha: c.sha, subject: c.subject, author: c.author })), releases: releasesOf(k) };
    });
    const other = b.commits.filter((c) => !c.keys.length).map((c) => ({ sha: c.sha, subject: c.subject, author: c.author }));
    const counts = tickets.reduce((m, t) => ({ ...m, [t.type]: (m[t.type] || 0) + 1 }), {});
    const tenantList = [...new Set(tickets.flatMap((t) => t.tenants))];
    const parts = ['Fix', 'Feature', 'Improvement', 'Other'].filter((k) => counts[k]).map((k) => `${counts[k]} ${({ Fix: counts[k] === 1 ? 'fix' : 'fixes', Feature: counts[k] === 1 ? 'feature' : 'features', Improvement: counts[k] === 1 ? 'improvement' : 'improvements', Other: 'other' })[k]}`);
    const headline = b.buildOnly ? 'Build only: no code changes since the previous build.'
      : `${tickets.length} ticket${tickets.length === 1 ? '' : 's'}${other.length ? ` and ${other.length} other commit${other.length === 1 ? '' : 's'}` : ''}${parts.length ? ` (${parts.join(', ')})` : ''}${tenantList.length ? `, touching ${tenantList.slice(0, 6).join(', ')}${tenantList.length > 6 ? ` and ${tenantList.length - 6} more` : ''}` : ''}.`;
    const highlights = tickets.slice(0, 4).map((t) => `${t.tenants.length ? `${t.tenants.slice(0, 2).join(', ')}: ` : ''}${t.what}`);
    return { ...b, tickets, other, summary: { headline, highlights, more: Math.max(0, tickets.length - 4), counts }, releases: [...new Map(b.keys.flatMap((k) => releasesOf(k)).map((r) => [r.key, r])).values()] };
  });
  if (tenants.length) repos = repos.filter((b) => !b.tenants.length || b.tenants.some((t) => tenants.includes(t)));
  return { repos, releases, known };
};

export const report = async ({ from, to, envs = [], tenants = [] }) => {
  const delivery = loadDelivery();
  const releases = delivery?.releases || [];
  const known = delivery?.tenants || [];
  const rows = changesBetween({ from, to, envs, tenants });
  const near = (t, env) => releases.filter((r) => r.tenants.includes(t) && r.date >= addDays(from, -1) && r.date <= addDays(to, 1) && (!env || r.envFlags.some((e) => e === env.toUpperCase() || (env === 'uat' && e === 'UAT/LAB'))));
  const byT = new Map();
  for (const r of rows) {
    const t = byT.get(r.tenant) || byT.set(r.tenant, { tenant: r.tenant, envs: new Set(), count: 0, groups: {} }).get(r.tenant);
    t.envs.add(r.env.toUpperCase()); t.count += 1;
    const g = (t.groups[r.category] ||= []);
    g.push({ id: r.id, env: r.env.toUpperCase(), day: r.day, at: r.at, kind: r.kind, summary: r.summary, path: r.path, lines: r.detail?.lines || [] });
  }
  const s3 = [...byT.values()].map((t) => ({ ...t, envs: [...t.envs].sort(), releases: [...new Map(near(t.tenant).map((r) => [r.key, slimRelease(r)])).values()] }))
    .sort((a, b) => a.tenant.localeCompare(b.tenant));
  return { from, to, s3, categories: CATEGORIES, tenants: known, envs: ['UAT', 'PROD'] };
};

const eachDay = (from, to) => { const out = []; for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d); return out; };

/** Merged PRs in the range (from the PR ledger the daily report keeps), each with the Jira titles, the commits that carry them and the build (tag) they shipped in. */
export const prsInRange = ({ from, to, builds = [] }) => {
  const delivery = loadDelivery();
  const titles = new Map();
  for (const r of delivery?.releases || []) for (const t of r.tickets || []) if (t.key && t.summary) titles.set(t.key, t.summary);
  for (const p of delivery?.prs || []) for (const t of p.tickets || []) if (t.key && t.summary) titles.set(t.key, t.summary);
  const rows = (delivery?.prs || []).filter((p) => p.day && p.day >= from && p.day <= to && !p.open);
  const prs = rows.map((p) => {
    const keys = p.keys || [];
    const mine = builds.filter((b) => b.repo === p.repo && b.keys.some((k) => keys.includes(k)));
    const files = p.files || [];
    return {
      id: p.id, repo: p.repo, number: Number(p.number), url: p.url, title: p.title, day: p.day, mergedAt: p.mergedAt, tenants: p.tenants || [], risk: p.risk || null,
      description: p.line2 || '', meaning: p.meaning || '', analysis: p.analysis ? { summary: p.analysis.summary || '', how: (p.analysis.how || []).slice(0, 4), dependencies: (p.analysis.dependencies || []).slice(0, 3) } : null,
      files: { count: files.length, add: files.reduce((n, f) => n + (f.add || 0), 0), del: files.reduce((n, f) => n + (f.del || 0), 0), top: files.slice().sort((a, b) => (b.add + b.del) - (a.add + a.del)).slice(0, 6).map((f) => f.name) },
      tickets: keys.map((k) => ({ key: k, url: `https://tillster.atlassian.net/browse/${k}`, title: titles.get(k) || '' })),
      commits: [...new Set(mine.flatMap((b) => b.commits.filter((c) => c.keys.some((k) => keys.includes(k))).map((c) => c.subject)))].slice(0, 8),
      builds: [...new Set(mine.map((b) => b.tag))],
    };
  }).sort((a, b) => a.repo.localeCompare(b.repo) || (b.mergedAt || '').localeCompare(a.mergedAt || ''));
  const have = new Set((delivery?.prs || []).map((p) => p.day));
  const missingDays = eachDay(from, to).filter((d) => !have.has(d) && ![0, 6].includes(new Date(`${d}T12:00:00`).getDay()));
  return { prs, missingDays };
};

/** For the PR section's "Repo updates": the merged PRs in the range (what changed), and the builds (tags) they and other work shipped in. */
// Kept per date range until something changes: a repo's tags (fetch or local), or the PR data file. Opening the window again costs a few file stats, not 30 git calls.
const repoCache = new Map();
const dataStamp = () => { try { return Math.round(fsStat.statSync(path.join(DATA_DIR(), '.cache', 'data', 'delivery.json')).mtimeMs); } catch { return 0; } };
export const clearRepoCache = () => repoCache.clear();

export const reposReport = async ({ from, to, tenants = [] }) => {
  const key = `${from}|${to}|${tenants.join(',')}`;
  const stamp = `${repoStamp()}#${dataStamp()}`;
  const hit = repoCache.get(key);
  if (hit && hit.stamp === stamp) return hit.value;   // a promise, so two calls at once share one run
  const value = (async () => {
    const { repos } = await reposPart({ from, to, tenants });
    const { prs, missingDays } = prsInRange({ from, to, builds: repos });
    return { from, to, repos, prs, missingDays, repoCount: listRepos().length, loadedAt: new Date().toISOString() };
  })();
  repoCache.set(key, { stamp, value });
  value.catch(() => repoCache.delete(key));
  return value;
};

// ---------------------------------------------------------------- refresh job
let job = { state: 'idle' };
export const status = () => ({ ...job, s3: s3sync.status() });
export const resetJob = () => { job = { state: 'idle' }; };

/** Starts the S3 sync, then the scan of what changed. `deps` are for tests. */
export const startRefresh = ({ s3 = s3sync } = {}) => {
  if (job.state === 'running') return status();
  job = { state: 'running', phase: 's3', startedAt: new Date().toISOString() };
  const mine = job;
  (async () => {
    try {
      s3.startRefresh({});
      for (;;) { await new Promise((r) => setTimeout(r, 400)); if (s3.status().state !== 'running') break; }
      const st = s3.status();
      if (st.state === 'error') {
        const auth = AUTH.test(st.error || '');
        Object.assign(mine, { state: 'error', authError: auth, error: auth ? 'AWS login expired or missing: log in to AWS again, then press Refresh.' : st.error, detail: st.error });
      } else {
        Object.assign(mine, { state: 'done', baseline: st.baseline, changes: st.changes, s3Errors: st.errors || [] });
      }
    } catch (e) { Object.assign(mine, { state: 'error', error: e.message }); }
    mine.finishedAt = new Date().toISOString();
  })();
  return status();
};
