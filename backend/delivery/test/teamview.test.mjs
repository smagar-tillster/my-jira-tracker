// Quick Analysis, Who has what: only aligned tickets, per FE team member, with sizes where known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamView } from '../../src/services/quick/rules.js';

const T = (key, assignee, status, client = '') => ({ key, assignee, status, client, url: `https://x/browse/${key}`, summary: `s ${key}` });
const sprint = [
  T('A-1', 'Ana', 'In Development', 'BK-ES'), T('A-2', 'Ana', 'To Do', 'BK-ES, PLK-ES'), T('A-3', 'Ana', 'Blocked', 'BK-ES'),
  T('A-4', 'Ana', 'Ready for QA', 'BK-ES'), T('A-5', 'Ana', 'Released', 'BK-ES'), T('B-1', 'Ben', 'Code Review', 'TH-ES'), T('C-1', 'Cy', 'To Do'),
];

test('counts and lists only the aligned tickets of FE team members who have a ticket in the sprint', () => {
  const v = teamView(sprint, ['Ben', 'Ana', 'Zed'], (i) => (i.key === 'A-1' ? 'L' : null));
  assert.deepEqual(v.map((m) => m.name), ['Ana', 'Ben']);               // sorted; Zed has nothing in the sprint; Cy is not on the team
  const ana = v[0];
  assert.equal(ana.aligned, 2);                                          // blocked, Ready for QA and Released are not outstanding
  assert.deepEqual(ana.work.map((w) => w.key), ['A-1', 'A-2']);
  assert.equal(ana.work[0].size, 'L');
  assert.equal(ana.work[1].size, null);
  assert.deepEqual(ana.clients, [{ name: 'BK-ES', n: 2 }, { name: 'PLK-ES', n: 1 }]);
});
