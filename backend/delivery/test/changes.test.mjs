// Changes tab: repo builds from tags, S3 change categories and date filtering, and the refresh job's error handling.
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
const s3 = await import('../../src/services/tenants/s3.js');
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

test('categories: deploy.json is software, folders map to menu, assets, content, promos, loyalty; kiosk-configuration is config', () => {
  const c = (scope, env, p) => s3.categoryOf({ scope, env, path: p });
  assert.equal(c('deploy', 'prod', 'BK-US/prod/deploy.json'), 'software');
  assert.equal(c('deploy', 'uat', 'BK-US/uat/menu/NCR/menu.properties'), 'menu');
  assert.equal(c('deploy', 'uat', 'BK-US/uat/media/layout/config.json'), 'assets');
  assert.equal(c('deploy', 'uat', 'BK-US/uat/docs/translations/en-us.json'), 'content');
  assert.equal(c('deploy', 'prod', 'BK-US/prod/promos/x.json'), 'promos');
  assert.equal(c('config', 'prod', 'kiosk-configuration/tenant/BK-US/tenant-config/prod/config.json'), 'config');
});

test('S3 changes in a date range: uat and prod only, dated by when the file changed, filtered by env and tenant', () => {
  const db = getDb(); db.prepare('DELETE FROM tenant_changes').run();
  const ins = db.prepare('INSERT INTO tenant_changes (tenant, at, scope, env, kind, path, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  ins.run('BK-US', '2026-12-10T18:00:00Z', 'deploy', 'prod', 'changed', 'BK-US/prod/deploy.json', 'deploy.json: 1 module change', JSON.stringify({ lines: ['KIOSK: 1.0 → 1.1'] }));
  ins.run('BK-US', '2026-12-10T18:00:00Z', 'config', 'dev', 'changed', 'kiosk-configuration/tenant/BK-US/tenant-config/dev/config.json', 'dev change', null);
  ins.run('PLK-US', '2026-12-10T19:00:00Z', 'deploy', 'uat', 'changed', 'PLK-US/uat/menu/NCR/menu.properties', 'menu.properties changed', null);
  ins.run('PLK-US', '2026-11-01T19:00:00Z', 'deploy', 'uat', 'changed', 'PLK-US/uat/docs/a.json', 'old', null);
  const all = s3.changesBetween({ from: '2026-12-09', to: '2026-12-11' });
  assert.equal(all.length, 2);                                                // dev and out-of-range rows left out
  assert.deepEqual(all.map((r) => r.category).sort(), ['menu', 'software']);
  assert.equal(s3.changesBetween({ from: '2026-12-09', to: '2026-12-11', envs: ['UAT'] }).length, 1);
  assert.equal(s3.changesBetween({ from: '2026-12-09', to: '2026-12-11', tenants: ['BK-US'] })[0].detail.lines[0], 'KIOSK: 1.0 → 1.1');
});

test('refresh job: an expired AWS login is flagged as such', async () => {
  svc.resetJob();
  const s3stub = { startRefresh: () => {}, status: () => ({ state: 'error', error: 'An error occurred (ExpiredToken) when calling the ListObjectsV2 operation: The provided token has expired.' }) };
  svc.startRefresh({ s3: s3stub });
  for (let i = 0; i < 40 && svc.status().state === 'running'; i += 1) await new Promise((r) => setTimeout(r, 50));
  const st = svc.status();
  assert.equal(st.state, 'error'); assert.equal(st.authError, true); assert.match(st.error, /AWS login/);
  svc.resetJob();
  svc.startRefresh({ s3: { startRefresh: () => {}, status: () => ({ state: 'done', baseline: false, changes: 3 }) } });
  for (let i = 0; i < 40 && svc.status().state === 'running'; i += 1) await new Promise((r) => setTimeout(r, 50));
  assert.equal(svc.status().state, 'done'); assert.equal(svc.status().changes, 3);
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
