// The List view's Health column rules (frontend/src/utils/health.ts). Run: node --test delivery/test/health.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const H = await import('../../../frontend/src/utils/health.ts');
const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000;
const today = day('2027-01-04');   // a Monday
const of = (dueDate, bucket = 'aligned', extra = {}) => H.healthOf({ dueDate, updated: '2027-01-04', statusCategory: 'In Progress', ...extra }, bucket, today);

test('working days skip weekends', () => {
  assert.equal(H.workingDaysBetween(day('2027-01-01'), day('2027-01-04')), 1);
  assert.equal(H.workingDaysBetween(today, day('2027-01-11')), 5);
});

test('off track, at risk, on track and no date', () => {
  assert.equal(of('2027-01-01').level, 'off');
  assert.equal(of('2027-01-01', 'done', { status: 'Passed QA' }).level, 'ok');
  assert.equal(of('2027-01-01', 'done', { status: 'Ready for QA' }).level, 'off');         // not passed yet
  assert.equal(of('2027-01-05').level, 'off');                                             // due tomorrow
  assert.equal(of('2027-01-06', 'done', { status: 'In QA' }).level, 'ok');
  assert.equal(H.healthOf({ dueDate: '2027-01-11' }, 'aligned', day('2027-01-08')).level, 'off');   // Friday: Monday is tomorrow
  assert.equal(of(null).level, 'none');
  assert.equal(of('2027-02-01', 'blocked').level, 'risk');
  assert.equal(of('2027-01-07').level, 'risk');                                              // 3 working days
  assert.equal(of('2027-01-08').level, 'ok');                                                // 4, and started
  assert.equal(of('2027-01-11', 'aligned', { statusCategory: 'To Do' }).level, 'risk');      // 5, not started
  assert.equal(of('2027-02-01', 'aligned', { updated: '2026-12-28' }).level, 'risk');        // quiet for a week
  assert.equal(of('2027-02-01').level, 'ok');
});

test('the release date counts too, and the earlier date wins', () => {
  assert.equal(of(null, 'aligned', { releaseDate: '2027.01.01' }).level, 'off');
  assert.equal(of(null, 'aligned', { releaseDate: '2027.01.07' }).level, 'risk');
  assert.equal(of('2027-02-01', 'aligned', { releaseDate: '2027.01.05' }).level, 'off');
  assert.equal(of(null, 'aligned', { releaseDate: 'NA' }).level, 'none');
});

test('the rank sorts worst first, then by due date', () => {
  const list = [of(null), of('2027-02-01'), of('2027-01-05'), of('2027-01-01'), of('2026-12-30')];
  assert.deepEqual([...list].sort((a, b) => a.rank - b.rank), [list[4], list[3], list[2], list[1], list[0]]);
});
