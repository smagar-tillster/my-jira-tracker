// The Releases tab data: grouping, versions, off-track tickets and the S3 check. All names and versions are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { releaseReport } = await import('../lib/releasereport.mjs');
const { swVersions } = await import('../lib/releases.mjs');

const rec = (over) => ({ key: 'NGK-1', tenant: 'ZZ-US', tenants: ['ZZ-US'], date: '2030-03-08', what: 'Demo release', titleComponents: '', components: ['SW'], versions: [], tickets: [], env: 'PROD', status: 'Released', done: true, notes: '', ...over });

test('SW Version fields become versions, and Unknown is ignored', () => {
  assert.deepEqual(swVersions({ customfield_16067: '1.2.0-1', customfield_16065: 'Unknown', customfield_16064: null }), { kiosk: '1.2.0-1' });
});

test('a released ticket whose version is not in deploy.json is reported as missing on S3', () => {
  const mirror = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-'));
  fs.mkdirSync(path.join(mirror, 'ZZ-US', 'prod'), { recursive: true });
  fs.writeFileSync(path.join(mirror, 'ZZ-US', 'prod', 'deploy.json'), JSON.stringify({ software: [{ module: 'kiosk', version: '1.1.0' }] }));
  const [e] = releaseReport({ ledger: { releases: { 'NGK-1': rec({ sw: { kiosk: '1.2.0' } }) } }, today: '2030-03-08', mirror });
  assert.deepEqual(e.s3Missing, [{ env: 'Prod', name: 'Kiosk app', want: '1.2.0', have: '1.1.0', ticket: 'NGK-1' }]);
  assert.equal(e.groups.Software[0].version, '1.2.0');
  assert.equal(e.released, true);
});

test('an open release due by the next working day lists the tickets that have not passed QA', () => {
  const tickets = [{ key: 'NGK-2', summary: 'Not ready', status: 'In Progress' }, { key: 'NGK-3', summary: 'Ready', status: 'Passed QA' }];
  const ledger = { releases: { 'NGK-1': rec({ done: false, status: 'Open', date: '2030-03-08', tickets }) } };
  const [e] = releaseReport({ ledger, today: '2030-03-08', mirror: '/nonexistent' });
  assert.equal(e.offTrack, 1);
  assert.deepEqual(e.items.map((i) => [i.key, i.offTrack]), [['NGK-2', 'In Progress'], ['NGK-3', '']]);
  assert.deepEqual(e.s3Missing, []);
});

test('only the Components field lists components; other sources just give them versions', () => {
  const versions = [{ name: 'FE', value: '1.2.0' }, { name: 'mobilem8-web-service', value: '26.1' }, { name: 'DS', value: '7.1' }, { name: 'Menu', value: '3.1' }];
  const one = (components) => releaseReport({ ledger: { releases: { 'NGK-1': rec({ components, versions, sw: { deviceservice: '7.2' } }) } }, today: '2030-03-08', mirror: '/nonexistent' })[0].groups;
  assert.deepEqual(one(['FE', 'Kiosk Web Service']).Software.map((c) => [c.name, c.version]), [['Kiosk app', '1.2.0'], ['Web service', '26.1']]);
  assert.deepEqual(one(['FE']).Menu, []);
  assert.deepEqual(one(['SW']).Software.map((c) => c.name), ['Kiosk app', 'Web service', 'Device']);
  assert.deepEqual(one([]), { Software: [], Menu: [], Content: [], Configs: [] });
});
