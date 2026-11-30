import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveSources, hasReports, prettyLabel } from '../../src/services/reportSources.js';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rs-'));
const put = (dir, f) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), '<html></html>'); };

test('prettyLabel', () => {
  assert.equal(prettyLabel('sprint-grooming'), 'Sprint Grooming');
  assert.equal(prettyLabel('uiTester'), 'Ui Tester');
});

test('hasReports finds nested html, ignores other files and dotfolders', async () => {
  const d = mk();
  fs.writeFileSync(path.join(d, 'a.json'), '{}');
  put(d, '.hidden/x.html');
  assert.equal(await hasReports(d), false);
  put(d, '2026/11/r.html');
  assert.equal(await hasReports(d), true);
  const m = mk();
  fs.writeFileSync(path.join(m, 'g.md'), '# hi');
  assert.equal(await hasReports(m), true);
});

test('built-in source moves to the reports folder once it has reports, else keeps the legacy folder', async () => {
  const root = mk(); const legacy = mk();
  fs.mkdirSync(path.join(root, 'defects'));
  const builtIn = { defects: { label: 'Defects', folder: 'defects', dir: legacy } };
  let r = await resolveSources({ reportsRoot: root, builtIn });
  assert.equal(r.defects.dir, legacy);
  put(root, 'defects/d.html');
  r = await resolveSources({ reportsRoot: root, builtIn });
  assert.equal(r.defects.dir, path.join(root, 'defects'));
  assert.equal(r.defects.dynamic, false);
});

test('other subfolders become dynamic sources; claimed, unsafe and missing roots are skipped', async () => {
  const root = mk();
  for (const n of ['defects', 'sprint-grooming', 'reviews', '.hidden', 'bad name']) fs.mkdirSync(path.join(root, n));
  fs.writeFileSync(path.join(root, 'loose.html'), 'x');
  const builtIn = { defects: { label: 'Defects', folder: 'defects', dir: '/nowhere' } };
  const r = await resolveSources({ reportsRoot: root, builtIn });
  assert.deepEqual(Object.keys(r).sort(), ['defects', 'reviews', 'sprint-grooming']);
  assert.equal(r['sprint-grooming'].label, 'Sprint Grooming');
  assert.equal(r.reviews.dynamic, true);
  const none = await resolveSources({ reportsRoot: path.join(root, 'missing'), builtIn });
  assert.deepEqual(Object.keys(none), ['defects']);
});
