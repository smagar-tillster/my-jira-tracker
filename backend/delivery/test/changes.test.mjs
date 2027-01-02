// Repo updates: builds from tags and the summary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mytracker-chg-'));
process.env.DATA_DIR = tmp; process.env.NGK_DATA_DIR = tmp; process.env.KIOSK_REPOS_DIR = path.join(tmp, 'kiosk');
const { initDb, getDb } = await import('../../src/db/database.js');
initDb();
const repos = await import('../../src/services/changes/repos.js');
const svc = await import('../../src/services/changes/service.js');

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }, encoding: 'utf8' });

test('repo builds: one entry per tag in range with the commits since the previous tag, release-plugin commits hidden', async () => {
  const dir = path.join(repos.KIOSK_ROOT, 'demo-repo'); fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q'); git(dir, 'config', 'commit.gpgsign', 'false');
  const commit = (m) => { fs.writeFileSync(path.join(dir, 'f.txt'), m); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', m); };
  commit('first'); git(dir, 'tag', 'v1.0');
  commit('NGK-1: BK-US - Fixed the thing'); commit('[maven-release-plugin] prepare release v1.1'); git(dir, 'tag', 'v1.1'); git(dir, 'tag', 'v1.1-JAVA25');
  const day = repos.localDay(new Date().toISOString());
  const out = await repos.repoBuilds({ from: day, to: day, tenants: ['BK-US'] });
  const b = out.find((x) => x.tag === 'v1.1');
  assert.ok(b); assert.equal(b.prev, 'v1.0'); assert.equal(b.commitCount, 1);
  assert.deepEqual(b.keys, ['NGK-1']); assert.deepEqual(b.tenants, ['BK-US']);
  assert.ok(!out.some((x) => x.tag === 'v1.1-JAVA25'));
  assert.equal((await repos.repoBuilds({ from: '2020-01-01', to: '2020-01-02' })).length, 0);
});

test('repo summary: PR based; the answer is checked (unknown repos, PRs, tickets and tenants dropped), kept by hash, and not asked twice', async () => {
  const ai = await import('../../src/services/changes/repoSummary.js');
  const day = repos.localDay(new Date().toISOString());
  fs.mkdirSync(path.join(tmp, '.cache', 'data'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.cache', 'data', 'delivery.json'), JSON.stringify({ tenants: ['BK-US'], releases: [], prs: [
    { id: 'demo-repo#7', repo: 'demo-repo', number: '7', url: 'https://example.test/7', title: 'NGK-1: Fix the thing', day, mergedAt: `${day}T10:00:00Z`, keys: ['NGK-1'], tickets: [{ key: 'NGK-1', summary: 'The thing is broken' }],
      tenants: ['BK-US'], risk: 'low', line2: 'Fixes the thing in the cart', meaning: 'Fix the thing', author: 'Some Person', files: [{ name: 'src/cart.js', add: 5, del: 2 }], analysis: null }] }));
  let calls = 0; let sent = '';
  const claude = async ({ input }) => {
    calls += 1; sent = input;
    return { ok: true, text: JSON.stringify({ overview: 'Fixes.', repos: [
      { repo: 'demo-repo', summary: 'One fix.', risks: '', changes: [{ what: 'Fixed the cart', prs: [7, 99], tickets: ['NGK-1', 'NGK-999'], tenants: ['BK-US', 'NOPE'] }] },
      { repo: 'not-a-repo', summary: 'invented', changes: [] }] }) };
  };
  const r = await ai.generateSummary({ from: day, to: day, claude });
  assert.equal(r.ok, true); assert.equal(r.cached, false);
  assert.deepEqual(r.repos.map((x) => x.repo), ['demo-repo']);
  assert.deepEqual(r.repos[0].changes[0].prs, [7]);
  assert.deepEqual(r.repos[0].changes[0].tickets, ['NGK-1']);
  assert.deepEqual(r.repos[0].changes[0].tenants, ['BK-US']);
  assert.ok(/Fixes the thing in the cart/.test(sent) && /src\/cart\.js/.test(sent));   // the PR is what is sent
  assert.ok(!/Some Person|author/i.test(sent));
  const again = await ai.generateSummary({ from: day, to: day, claude });
  assert.equal(again.cached, true); assert.equal(calls, 1);
  assert.equal((await ai.generateSummary({ from: '2020-01-01', to: '2020-01-01', claude })).ok, false);
  const rep = await svc.reposReport({ from: day, to: day });
  assert.equal(rep.prs.length, 1); assert.equal(rep.prs[0].files.count, 1); assert.deepEqual(rep.prs[0].builds, ['v1.1']);
});

test('repo report is kept until a repo or the PR data changes', async () => {
  const day = repos.localDay(new Date().toISOString());
  svc.clearRepoCache();
  const a = await svc.reposReport({ from: day, to: day });
  const b = await svc.reposReport({ from: day, to: day });
  assert.equal(a.loadedAt, b.loadedAt);                                            // second call: same run, no git work
  const dir = path.join(repos.KIOSK_ROOT, 'demo-repo');
  git(dir, 'tag', 'v1.2');                                                         // a new tag changes the stamp
  const c = await svc.reposReport({ from: day, to: day });
  assert.notEqual(c.loadedAt, a.loadedAt);
});
