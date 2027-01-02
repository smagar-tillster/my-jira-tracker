// Repo updates rows: build lookup and title cleanup. All names are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { buildsByPr, cleanTitle, repoUpdates } = await import('../lib/repoupdates.mjs');

const line = (hash, parents, subject) => [hash, parents, '0', subject].join('\x1f');
const LOG = [line('ccccccccc', 'bbbbbbbbb', 'Merge pull request #3 from x'), line('bbbbbbbbb', 'aaaaaaaaa', 'Add thing (#2)'), line('aaaaaaaaa', '', 'Merge pull request #1 from x')].join('\n');
const TAGS = 'v1|2030-01-01|aaaaaaaaa|\nv2-JAVA25|2030-01-02|bbbbbbbbb|\nv2|2030-01-03|tagobject|bbbbbbbbb';

test('each PR gets the first tag that contains it, or null when none does yet', () => {
  const m = buildsByPr(LOG, TAGS);
  assert.equal(m.get(1).tag, 'v1');
  assert.deepEqual(m.get(2), { tag: 'v2', date: '2030-01-03', sha: 'bbbbbbb' });
  assert.equal(m.get(3), null);
});

test('titles lose ticket keys, tenant prefixes and commit types', () => {
  assert.equal(cleanTitle('NGK-1: BK-US - fix(cart): total is wrong'), 'Total is wrong');
});

test('merged PRs carry their build; open and draft PRs do not', async () => {
  const pr = (number, over) => ({ id: `demo#${number}`, repo: 'demo', number, url: 'u', title: 'NGK-1: change', mergedAt: '2030-01-02T00:00:00Z', keys: ['NGK-1'], tenants: ['ZZ-US'], ...over });
  const rows = await repoUpdates({ ledgerPrs: [pr(1), pr(3), pr(9)], openPrs: [pr(5, { isDraft: true, mergedAt: null, updatedAt: '2030-01-04T00:00:00Z' })], known: ['ZZ-US'], from: '2030-01-01', buildsFor: async () => buildsByPr(LOG, TAGS) });
  assert.deepEqual(rows.map((r) => [r.number, r.status, r.build?.tag || r.build]), [[5, 'Draft', undefined], [9, 'Merged', 'unknown'], [3, 'Merged', 'pending'], [1, 'Merged', 'v1']]);
});
