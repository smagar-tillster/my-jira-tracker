// The Repo updates tab: one compact row per PR (merged from the PR ledger, open from the last fetch), each merged one with the build
// (first tag) that carries its merge commit. Read-only git on the local clones, two calls per repo.
import { inferTenants } from './prledger.mjs';

const LEAD = [/^[\s:,|_-]+/, /^\[[^\]]*\]/, /^(feat|fix|chore|refactor|docs|perf|test|ci)\s*(\([^)]*\))?!?\s*[:,]/i, /^(feat|fix)\s*\([^)]*\)/i, /^[A-Z]{2,6}-[A-Za-z]{2}(\s*[,/&]\s*[A-Z]{2,6}-[A-Za-z]{2})*\s*[:,-]/, /^TI-XX\s*[:,-]?/i];
export const cleanTitle = (s) => {
  let t = String(s || '').replace(/NGK[-_]\d+/gi, '').trim(); let prev;
  do { prev = t; for (const re of LEAD) t = t.replace(re, '').trim(); } while (t !== prev);
  return t ? t[0].toUpperCase() + t.slice(1) : String(s || '');
};
const keysOf = (s) => [...new Set((String(s).match(/NGK[-_]\d+/gi) || []).map((k) => k.toUpperCase().replace('_', '-')))];

/**
 * PR number -> build, for one repo. `log` is `git log --all --format=%H%x1f%P%x1f%ct%x1f%s`, `tags` is
 * `git for-each-ref --sort=creatordate --format=%(refname:short)|%(creatordate:short)|%(objectname)|%(*objectname) refs/tags`.
 * A PR maps to null when its merge commit is there but no tag reaches it yet.
 */
export const buildsByPr = (log, tags) => {
  const parents = new Map(); const prCommit = new Map();
  for (const line of log.split('\n').filter(Boolean)) {
    const [hash, ps, , subject = ''] = line.split('\x1f');
    parents.set(hash, ps ? ps.split(' ') : []);
    const n = subject.match(/^Merge pull request #(\d+)/) || subject.match(/\(#(\d+)\)\s*$/);
    if (n) prCommit.set(Number(n[1]), hash); // newest first, so the oldest commit naming the PR is kept
  }
  const first = new Map(); // commit -> the earliest tag that contains it
  for (const line of tags.split('\n').filter(Boolean)) {
    const [tag, date, object, peeled] = line.split('|');
    if (/-JAVA\d+$/i.test(tag)) continue;
    const head = peeled || object;
    const stack = [head];
    while (stack.length) {
      const c = stack.pop();
      if (first.has(c) || !parents.has(c)) continue;
      first.set(c, { tag, date, sha: head.slice(0, 7) });
      stack.push(...parents.get(c));
    }
  }
  return new Map([...prCommit].map(([n, c]) => [n, first.get(c) || null]));
};

/**
 * Rows since `from`, newest first. `build` on a merged PR: {tag,date,sha}, 'pending' (merged, in no tag yet) or 'unknown'.
 * `buildsFor(repo)` returns the buildsByPr map for a repo, or null when there is no local clone.
 */
export const repoUpdates = async ({ ledgerPrs, dataPrs = [], openPrs = [], known, from, buildsFor }) => {
  const codes = (a) => [...new Set(a.flatMap((t) => String(t).split(/\s*[,/&]\s*/)).map((t) => t.toUpperCase()))].filter((t) => known.includes(t));
  const full = new Map(dataPrs.map((p) => [p.id, p]));
  const rows = new Map();
  for (const p of [...ledgerPrs, ...dataPrs]) {
    const id = `${p.repo}#${p.number}`;
    const date = String(p.mergedAt || '').slice(0, 10);
    if (date < from || rows.has(id)) continue;
    rows.set(id, { id, date, repo: p.repo, number: Number(p.number), url: p.url, status: 'Merged', title: cleanTitle(p.line1 || p.title), tickets: p.keys || keysOf(p.title),
      tenants: codes(p.tenants?.length ? p.tenants : inferTenants(p, known)), full: full.get(id) || null });
  }
  for (const p of openPrs) {
    const date = String(p.updatedAt || p.createdAt || '').slice(0, 10);
    rows.set(p.id, { id: p.id, date, repo: p.repo, number: Number(p.number), url: p.url, status: p.isDraft ? 'Draft' : 'Open', title: cleanTitle(p.title), tickets: p.keys || keysOf(p.title),
      tenants: codes(p.tenants?.length ? p.tenants : inferTenants({ title: p.title, tickets: [] }, known)), full: p });
  }
  const builds = new Map();
  for (const repo of new Set([...rows.values()].filter((r) => r.status === 'Merged').map((r) => r.repo))) builds.set(repo, await buildsFor(repo));
  for (const r of rows.values()) {
    if (r.status !== 'Merged') continue;
    const m = builds.get(r.repo);
    r.build = !m || !m.has(r.number) ? 'unknown' : m.get(r.number) || 'pending';
  }
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date) || a.repo.localeCompare(b.repo) || b.number - a.number);
};
