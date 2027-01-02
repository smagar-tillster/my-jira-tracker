// The Pay Attention tab's list (frontend/src/utils/payAttention.ts). Run: node --test delivery/test/payattention.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const P = await import('../../../frontend/src/utils/payAttention.ts');
const today = Date.parse('2027-01-04T00:00:00Z') / 86400000;
const t = (key, extra) => ({ key, status: 'In Development', statusCategory: 'In Progress', issueType: 'Story', client: 'AA', components: ['FE'], updated: '2027-01-04', dueDate: '2027-03-01', ...extra });
const list = [t('A', {}), t('B', { dueDate: '2027-01-01', client: 'AA, BB' }), t('C', { status: 'Blocked' }), t('D', { dueDate: null }), t('E', { dueDate: '2027-01-01', issueType: 'Defect', components: [] })];

test('only off track and at risk, worst first', () => {
  assert.deepEqual(P.attentionRows(list, today).map((r) => [r.key, r.level]), [['B', 'off'], ['E', 'off'], ['C', 'risk']]);
});

test('type and component filters; empty means all', () => {
  const rows = P.attentionRows(list, today);
  assert.equal(P.filterRows(rows, [], []).length, 3);
  assert.deepEqual(P.filterRows(rows, ['Story'], ['FE']).map((r) => r.key), ['B', 'C']);
  assert.ok(P.isDefaultType('Product Assistance Request') && P.isDefaultType('Feature Change Request') && !P.isDefaultType('Defect'));
});

test('grouping by client or status, most off track first', () => {
  const rows = P.attentionRows(list, today);
  assert.deepEqual(P.groupRows(rows, 'client').map((g) => [g.name, g.off, g.risk]), [['AA', 2, 1], ['BB', 1, 0]]);
  assert.deepEqual(P.groupRows(rows, 'status').map((g) => g.name), ['In Development', 'Blocked']);
});

test('sorting by a column: blanks last both ways', () => {
  const rows = P.attentionRows(list, today);
  const by = (column, dir) => P.sortRows(rows, { column, dir }, (k) => (k === 'C' ? 1 : 0)).map((r) => r.key);
  assert.deepEqual(by('key', 'desc'), ['E', 'C', 'B']);
  assert.deepEqual(by('health', 'asc'), ['B', 'E', 'C']);
  assert.deepEqual(by('client', 'desc'), ['B', 'E', 'C']);
  assert.equal(by('mark', 'desc')[0], 'C');
  assert.equal(by('releaseDate', 'asc').length, 3);
});

test('grouping by epic: the parent summary, none for a sub-task', () => {
  const rows = P.attentionRows([t('B', { dueDate: '2027-01-01', parentSummary: 'Loyalty' }), t('E', { dueDate: '2027-01-01', parentSummary: 'A story', issueType: 'Sub-task' })], today);
  assert.deepEqual(P.groupRows(rows, 'epic').map((g) => g.name).sort(), ['Loyalty', 'No Epic']);
});
