// Tenant pages, S3 side: scanning the local copy, what changed between two scans, facts read from prod files,
// UAT vs prod drift, credentials staying out, and the refresh job with a stand-in for the AWS CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mytracker-s3-'));
const mirror = path.join(tmp, 'mirror');
process.env.DATA_DIR = tmp;
process.env.NGK_DATA_DIR = tmp;
process.env.S3_MIRROR_DIR = mirror;
const { initDb, getDb } = await import('../../src/db/database.js');
initDb();
const s3 = await import('../../src/services/tenants/s3.js');
const sync = await import('../../src/services/tenants/s3sync.js');
const svc = await import('../../src/services/tenants/service.js');

const put = (rel, body) => { const f = path.join(mirror, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); };
const deploy = (...mods) => ({ software: mods.map(([module, version]) => ({ module, version, displayName: module.toUpperCase() })) });
const clear = () => { getDb().exec('DELETE FROM s3_files; DELETE FROM s3_deploy; DELETE FROM tenant_changes; DELETE FROM tenant_facts; DELETE FROM tenants'); fs.rmSync(mirror, { recursive: true, force: true }); };

test('first scan is a baseline; the next scan reports deploy.json changes module by module', () => {
  clear();
  put('CFA-UK/prod/deploy.json', deploy(['kiosk', '1.0'], ['menu', '2.0'], ['old', '1.0']));
  put('CFA-UK/prod/menu/X/menu.properties', 'version_label=9.90\n');
  assert.equal(s3.recordChanges(s3.scanMirror(mirror)).baseline, true);
  assert.equal(s3.changesFor('CFA-UK').length, 0);

  put('CFA-UK/prod/deploy.json', deploy(['kiosk', '1.1'], ['menu', '2.0'], ['new', '3.0']));
  const r = s3.recordChanges(s3.scanMirror(mirror));
  assert.equal(r.baseline, false);
  const c = s3.changesFor('CFA-UK');
  assert.equal(c.length, 1);
  assert.match(c[0].summary, /deploy\.json: 3 module changes/);
  assert.deepEqual(c[0].detail.lines.sort(), ['KIOSK: 1.0 → 1.1', 'NEW added at 3.0', 'OLD removed (was 1.0)']);
  assert.equal(s3.recordChanges(s3.scanMirror(mirror)).changes, 0);   // nothing new on the next scan
});

test('added, changed and removed files are noted; only prod and uat folders are tracked', () => {
  clear();
  put('T1/prod/menu/menu_item.csv', 'a');
  put('T1/dev/ignored.csv', 'a');
  s3.recordChanges(s3.scanMirror(mirror));
  put('T1/prod/menu/menu_item.csv', 'abc');
  put('T1/uat/docs/new.csv', 'x');
  put('T1/dev/ignored.csv', 'changed');
  const kinds = (() => { s3.recordChanges(s3.scanMirror(mirror)); return s3.changesFor('T1').map((c) => `${c.kind}:${c.env}`).sort(); })();
  assert.deepEqual(kinds, ['added:uat', 'changed:prod']);
  fs.rmSync(path.join(mirror, 'T1/prod/menu/menu_item.csv'));
  s3.recordChanges(s3.scanMirror(mirror));
  assert.ok(s3.changesFor('T1').some((c) => c.kind === 'removed' && /menu_item\.csv removed/.test(c.summary)));
});

test('credential files and secrets never enter the scan', () => {
  clear();
  put('kiosk-configuration/tenant/T1/tenant-config/prod/tenant-config.json', {});
  put('kiosk-configuration/tenant/T1/tenant-config/prod/credentials.json', { password: 'not-real' });
  put('T1/prod/secret-thing.json', {});
  const paths = s3.scanMirror(mirror).map((f) => f.path);
  assert.deepEqual(paths, ['kiosk-configuration/tenant/T1/tenant-config/prod/tenant-config.json']);
});

test('facts: POS, payment, kiosk models, menu source and version come from the prod files', () => {
  clear();
  put('kiosk-configuration/tenant/T1/tenant-config/prod/tenant-config.json', { T1: { overrides: { pos: [{ options: ['microsSimphonySTS2'] }], payment: [{ options: ['freedompay', 'worldPayIPC'] }], kioskModel: [{ options: ['Acante', 'KMS'] }] } } });
  put('T1/prod/menu/MICROS-SIMPHONY-STS2/menu.properties', 'version_id=abc\nversion_label=9.90\n');
  s3.storeFacts(mirror, ['T1']);
  assert.deepEqual(s3.factsFor('T1'), { pos: 'microsSimphonySTS2', payment: 'freedompay, worldPayIPC', kioskModel: 'Acante, KMS', menuSource: 'MICROS-SIMPHONY-STS2', menuVersion: '9.90' });
});

test('drift: UAT and prod on different module versions is a warning only while onboarding or in UAT', () => {
  clear();
  put('T1/uat/deploy.json', deploy(['kiosk', '2.0']));
  put('T1/prod/deploy.json', deploy(['kiosk', '1.0']));
  svc.create({ id: 'T1', status: 'Onboarding' });
  assert.ok(svc.detail('T1').warnings.some((w) => w.kind === 's3-drift' && /KIOSK: 1\.0 → 2\.0/.test(w.text)));
  svc.update('T1', { status: 'In Prod' });
  assert.ok(!svc.detail('T1').warnings.some((w) => w.kind === 's3-drift'));
});

test('refresh job: syncs each tenant folder except the heavy ones, skips credentials, then records changes', async () => {
  clear(); sync.resetJob();
  const calls = [];
  const runAws = async (args) => {
    calls.push(args);
    if (args[1] === 'ls') return '                           PRE CFA-UK/\n                           PRE POS-Backups/\n                           PRE kiosk-configuration/\n';
    put(`${path.basename(args[2])}/prod/deploy.json`, deploy(['kiosk', '1.0']));
    return '';
  };
  sync.startRefresh({ runAws, mirrorDir: mirror });
  for (let i = 0; i < 50 && sync.status().state === 'running'; i += 1) await new Promise((r) => setTimeout(r, 20));
  const st = sync.status();
  assert.equal(st.state, 'done');
  assert.equal(st.baseline, true);
  const synced = calls.filter((a) => a[1] === 'sync').map((a) => a[2]);
  assert.deepEqual(synced.sort(), ['s3://bk-kiosk-deploy/CFA-UK', 's3://bk-kiosk-deploy/kiosk-configuration']);
  const args = calls.find((a) => a[1] === 'sync');
  assert.ok(args.includes('--delete') && args.includes('*credential*'));
  assert.ok(args.indexOf('*credential*') > args.lastIndexOf('--include'));   // excludes after includes, so they win
});

test('refresh job: an AWS failure for every folder is reported as an error, not silently ignored', async () => {
  clear(); sync.resetJob();
  const runAws = async (args) => { if (args[1] === 'ls') return '  PRE CFA-UK/\n'; throw new Error('token expired'); };
  sync.startRefresh({ runAws, mirrorDir: mirror });
  for (let i = 0; i < 50 && sync.status().state === 'running'; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.equal(sync.status().state, 'error');
  assert.match(sync.status().error, /token expired/);
});

test('retryIo: tries again on a disk I/O error, gives up on others', async () => {
  let n = 0;
  assert.equal(await sync.retryIo(() => { n += 1; if (n < 3) throw new Error('disk I/O error'); return 'ok'; }, 4, 1), 'ok');
  assert.equal(n, 3);
  await assert.rejects(() => sync.retryIo(() => { throw new Error('syntax'); }, 4, 1), /syntax/);
});
