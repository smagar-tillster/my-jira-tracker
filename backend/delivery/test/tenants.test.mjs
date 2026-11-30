// Tenant pages: what may be saved, the checklist starting from the default list and being editable, warnings, the automatic log, and the routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mytracker-tenants-'));
process.env.DATA_DIR = tmp;
process.env.NGK_DATA_DIR = tmp;
const { initDb, getDb } = await import('../../src/db/database.js');
initDb();
const svc = await import('../../src/services/tenants/service.js');
const { DEFAULT_CHECKLIST } = await import('../../src/services/tenants/template.js');
const { createTenantsRouter } = await import('../../src/routes/tenants.js');

const reset = () => getDb().exec('DELETE FROM tenants');
const itemsOf = (id) => svc.detail(id).checklist.flatMap((g) => g.items);
const throwsInput = (fn, re) => assert.throws(fn, (e) => e instanceof svc.InputError && re.test(e.message));

test('a new Onboarding tenant gets its own copy of the default checklist and an automatic log entry', () => {
  reset();
  svc.create({ id: 'SAMPLE-PA', brand: 'Sample Brand Panama' });
  const d = svc.detail('SAMPLE-PA');
  assert.deepEqual(d.checklist.map((g) => g.title), DEFAULT_CHECKLIST.map((g) => g.title));
  assert.equal(d.progress.total, DEFAULT_CHECKLIST.flatMap((g) => g.items).length);
  assert.equal(d.log[0].kind, 'auto');
  assert.match(d.log[0].text, /Tenant added/);
});

test('a tenant that is not onboarding has no checklist until it becomes Onboarding', () => {
  reset();
  svc.create({ id: 'LIVE-1', status: 'In Prod' });
  assert.equal(svc.detail('LIVE-1').checklist.length, 0);
  svc.update('LIVE-1', { status: 'Onboarding' });
  assert.ok(svc.detail('LIVE-1').checklist.length > 0);
  assert.ok(svc.detail('LIVE-1').log.some((l) => /Status changed from In Prod to Onboarding/.test(l.text)));
});

test('ids, statuses, dates and text are checked', () => {
  reset();
  throwsInput(() => svc.create({ id: 'bad id' }), /id is/);
  throwsInput(() => svc.create({ id: 'A1', status: 'Nope' }), /status is one of/);
  throwsInput(() => svc.create({ id: 'A1', uatDate: '12/10/2026' }), /uatDate must be a date/);
  svc.create({ id: 'A1' });
  throwsInput(() => svc.create({ id: 'A1' }), /already exists/);
  throwsInput(() => svc.update('A1', { brand: 'x'.repeat(121) }), /at most 120/);
  throwsInput(() => svc.update('NOPE', { brand: 'x' }), /No tenant/);
  svc.update('A1', { brand: ' Sample ', pos: 'Sample POS', prodDate: '2026-12-10', kioskModel: null });
  const t = svc.detail('A1').tenant;
  assert.equal(t.brand, 'Sample');
  assert.equal(t.pos, 'Sample POS');
  assert.equal(t.prodDate, '2026-12-10');
});

test('checklist items can be ticked, renamed, marked not applicable (left out of the total), added, removed and reset', () => {
  reset();
  svc.create({ id: 'A1' });
  const total = svc.detail('A1').progress.total;
  const [first, second] = itemsOf('A1');
  svc.updateItem('A1', first.id, { done: true });
  svc.updateItem('A1', second.id, { na: true, title: 'Renamed' });
  let p = svc.detail('A1').progress;
  assert.deepEqual([p.done, p.total, p.notApplicable], [1, total - 1, 1]);
  assert.equal(itemsOf('A1').find((i) => i.id === second.id).title, 'Renamed');
  const gid = svc.detail('A1').checklist[0].id;
  const added = svc.addItem('A1', gid, { title: 'Bilingual receipts' });
  assert.equal(itemsOf('A1').find((i) => i.id === added).added, true);
  svc.deleteItem('A1', added);
  assert.equal(svc.detail('A1').progress.total, total - 1);
  svc.resetChecklist('A1');
  p = svc.detail('A1').progress;
  assert.deepEqual([p.done, p.total, p.notApplicable], [0, total, 0]);
  assert.match(svc.detail('A1').log[0].text, /Checklist reset/);
});

test('groups can be added, renamed, ordered and removed, and only for their own tenant', () => {
  reset();
  svc.create({ id: 'A1' });
  svc.create({ id: 'B1' });
  const gid = svc.addGroup('A1', { title: 'Extra' });
  svc.renameGroup('A1', gid, { title: 'Extra 2' });
  const ids = svc.detail('A1').checklist.map((g) => g.id);
  svc.orderGroups('A1', { ids: [...ids].reverse() });
  assert.equal(svc.detail('A1').checklist[0].title, 'Extra 2');
  throwsInput(() => svc.orderGroups('A1', { ids: ids.slice(1) }), /every group/);
  throwsInput(() => svc.renameGroup('B1', gid, { title: 'x' }), /No such group/);
  throwsInput(() => svc.deleteGroup('B1', gid), /No such group/);
  svc.deleteGroup('A1', gid);
  assert.ok(!svc.detail('A1').checklist.some((g) => g.id === gid));
});

test('links need a web address, and a note can be deleted but an automatic entry cannot', () => {
  reset();
  svc.create({ id: 'A1' });
  throwsInput(() => svc.addLink('A1', { label: 'x', url: 'javascript:alert(1)' }), /http or https/);
  throwsInput(() => svc.addLink('A1', { label: 'x', url: 'not a url' }), /full web address/);
  const l = svc.addLink('A1', { label: 'Epic', url: 'https://example.com/e' });
  svc.updateLink('A1', l, { label: 'Epic 2' });
  assert.equal(svc.detail('A1').links[0].label, 'Epic 2');
  svc.deleteLink('A1', l);
  assert.equal(svc.detail('A1').links.length, 0);
  const n = svc.addNote('A1', { text: 'Call with client' });
  throwsInput(() => svc.addNote('A1', { text: '  ' }), /text is needed/);
  const auto = svc.detail('A1').log.find((e) => e.kind === 'auto');
  throwsInput(() => svc.deleteNote('A1', auto.id), /cannot be deleted/);
  svc.deleteNote('A1', n);
  assert.ok(!svc.detail('A1').log.some((e) => e.id === n));
});

test('warnings: passed dates only while onboarding, and overdue checklist items that are not done or not applicable', () => {
  reset();
  svc.create({ id: 'A1', uatDate: '2026-11-20', prodDate: '2026-12-10' });
  const [a, b] = itemsOf('A1');
  svc.updateItem('A1', a.id, { due: '2026-11-18' });
  svc.updateItem('A1', b.id, { due: '2026-11-18', done: true });
  const w = svc.detail('A1', '2026-11-25').warnings.map((x) => x.text);
  assert.equal(w.length, 2);
  assert.ok(w[0].startsWith('UAT date was 2026-11-20'));
  assert.ok(w[1].includes(`${a.title} was due 2026-11-18`));
  assert.equal(svc.detail('A1', '2026-11-10').warnings.length, 0);
  svc.update('A1', { status: 'In Prod' });
  assert.equal(svc.detail('A1', '2026-12-31').warnings.length, 0);
});

test('the list shows progress and the number of warnings', () => {
  reset();
  svc.create({ id: 'A1', uatDate: '2020-01-01' });
  const row = svc.list('2026-11-25')[0];
  assert.equal(row.id, 'A1');
  assert.equal(row.warnings, 1);
  assert.equal(row.checklist.done, 0);
});

// ---------------------------------------------------------------- routes
const withServer = async (fn) => {
  const app = express();
  app.use(express.json());
  app.use('/api', createTenantsRouter());
  const server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
  const call = (method, p, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: `/api${p}`, method, headers: { 'content-type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d || 'null') }));
    });
    req.on('error', reject); if (body) req.write(JSON.stringify(body)); req.end();
  });
  try { await fn(call); } finally { server.close(); }
};
import express from 'express';

test('extra summary fields: add to a group, fill in, rename, delete, and stay with their own tenant', () => {
  reset();
  svc.create({ id: 'SAMPLE-PA' });
  svc.create({ id: 'SAMPLE-CO' });
  const fid = svc.addField('SAMPLE-PA', { label: ' Region ', group: 'Program' });
  svc.updateField('SAMPLE-PA', fid, { value: 'LATAM' });
  assert.deepEqual(svc.detail('SAMPLE-PA').fields, [{ id: fid, group: 'Program', label: 'Region', value: 'LATAM' }]);
  svc.updateField('SAMPLE-PA', fid, { label: 'Market' });
  assert.equal(svc.detail('SAMPLE-PA').fields[0].value, 'LATAM');
  assert.equal(svc.detail('SAMPLE-CO').fields.length, 0);
  throwsInput(() => svc.updateField('SAMPLE-CO', fid, { value: 'x' }), /No such field/);
  throwsInput(() => svc.addField('SAMPLE-PA', { label: '' }), /label is needed/);
  throwsInput(() => svc.addField('SAMPLE-PA', { label: 'X', group: 'Nope' }), /group is one of/);
  svc.deleteField('SAMPLE-PA', fid);
  assert.equal(svc.detail('SAMPLE-PA').fields.length, 0);
});

test('routes: create, read, edit and the 400 for bad input', async () => {
  reset();
  await withServer(async (call) => {
    assert.equal((await call('POST', '/tenants', { id: 'bad id' })).status, 400);
    const made = await call('POST', '/tenants', { id: 'SAMPLE-PA', brand: 'Sample' });
    assert.equal(made.status, 201);
    const got = await call('GET', '/tenants/SAMPLE-PA');
    assert.equal(got.body.data.tenant.brand, 'Sample');
    const patched = await call('PATCH', '/tenants/SAMPLE-PA', { pos: 'Sample POS' });
    assert.equal(patched.body.data.tenant.pos, 'Sample POS');
    assert.equal((await call('PATCH', '/tenants/NOPE', { pos: 'x' })).status, 400);
    const itemId = got.body.data.checklist[0].items[0].id;
    assert.equal((await call('PATCH', `/tenants/SAMPLE-PA/checklist/items/${itemId}`, { done: true })).status, 200);
    assert.equal((await call('GET', '/tenants')).body.data[0].checklist.done, 1);
  });
});
