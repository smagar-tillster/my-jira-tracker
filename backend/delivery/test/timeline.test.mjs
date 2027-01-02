// The Timeline view's date rules (frontend/src/utils/timeline.ts). Run: node --test delivery/test/timeline.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const T = await import('../../../frontend/src/utils/timeline.ts');
const today = T.dayOf('2026-12-22');
const t = (dueDate, releaseDate, statusCategory = 'To Do', key = 'A-1') => ({ key, dueDate, releaseDate, statusCategory });

test('dates become whole days, and a week starts on Monday', () => {
  assert.equal(T.dayOf(''), null);
  assert.equal(T.dayOf('NA'), null);
  assert.equal(T.dayOf('2026.12.23') - today, 1);
  assert.equal(T.dayOf(null), null);
  assert.equal(T.dayOf('2026-12-23T10:00:00.000Z') - today, 1);
  assert.equal(T.dayLabel(T.mondayOf(today)), 'Dec 21');
  assert.equal(T.dayLabel(T.mondayOf(T.dayOf('2026-12-27'))), 'Dec 21');     // Sunday belongs to the week before
});

test('the axis is ten working days from the sprint start; weekends count as the Monday after', () => {
  const wed = T.dayOf('2026-12-16');
  assert.deepEqual(T.workingDays(wed).map(T.dayLabel), ['Dec 16', 'Dec 17', 'Dec 18', 'Dec 21', 'Dec 22', 'Dec 23', 'Dec 24', 'Dec 25', 'Dec 28', 'Dec 29']);
  assert.deepEqual(['2026-12-16', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-29', '2026-12-30', '2026-12-15'].map((d) => T.slotOf(T.dayOf(d), wed)), [0, 2, 3, 3, 3, 9, 10, -1]);
});

test('the sprint start is the latest one already reached', () => {
  const list = [{ sprintStartDate: '2026-12-02T10:00:00.000Z' }, { sprintStartDate: '2026-12-16T10:00:00.000Z' }, { sprintStartDate: '2026-12-30T10:00:00.000Z' }, { sprintStartDate: null }];
  assert.equal(T.dayLabel(T.sprintStartOf(list, today)), 'Dec 16');
  assert.equal(T.sprintStartOf([{}], today), null);
});

test('tenants with the most tickets come first, No Client last, and two tenants means both', () => {
  const list = [{ ...t(null, null, 'To Do', 'A-1'), c: ['B'] }, { ...t(null, null, 'To Do', 'A-2'), c: ['B', 'A'] }, { ...t(null, null, 'To Do', 'A-3'), c: ['C'] },
    { ...t(null, null, 'To Do', 'A-4'), c: [] }, { ...t(null, null, 'To Do', 'A-5'), c: [] }, { ...t(null, null, 'To Do', 'A-6'), c: [] }];
  assert.deepEqual(T.groupByTenant(list, (x) => x.c).map(([n, l]) => [n, l.length]), [['B', 2], ['A', 1], ['C', 1], ['No Client', 3]]);
});

test('inside a tenant: by UAT date, then due, then release, a missing date last', () => {
  const k = (key, plannedUatDate, dueDate, releaseDate) => ({ ...t(dueDate, releaseDate, 'To Do', key), plannedUatDate });
  const list = [k('A-1', null, '2027-01-01', null), k('A-2', '2027-02-01', null, null), k('A-3', '2027-01-01', '2027-03-01', null),
    k('A-4', '2027-01-01', '2027-02-01', null), k('A-5', null, null, '2027.01.01'), k('A-6', null, null, null)];
  assert.deepEqual(T.groupByTenant(list, () => ['A'])[0][1].map((x) => x.key), ['A-4', 'A-3', 'A-2', 'A-1', 'A-5', 'A-6']);
});

test('the missing-date filters narrow together', () => {
  const list = [{ ...t(null, 'NA', 'To Do', 'A-1'), plannedUatDate: null }, { ...t('2027-01-01', null, 'To Do', 'A-2') }, { ...t(null, '2027.01.01', 'To Do', 'A-3'), plannedUatDate: '2027-01-01' }];
  const keys = (fields) => T.missingDates(list, fields).map((x) => x.key);
  assert.deepEqual(keys([]), ['A-1', 'A-2', 'A-3']);
  assert.deepEqual(keys(['releaseDate']), ['A-1', 'A-2']);
  assert.deepEqual(keys(['releaseDate', 'dueDate']), ['A-1']);
});

test('the timeline follows Group By', () => {
  const t = { client: 'AA, BB', status: 'To Do', dueDate: '2027-01-05', releaseDate: 'NA', fixVersions: [] };
  assert.deepEqual(T.groupNames(t, 'client'), ['AA', 'BB']);
  assert.deepEqual(T.groupNames(t, 'status'), ['To Do']);
  assert.deepEqual(T.groupNames(t, null), ['All tickets']);
  assert.deepEqual(T.groupNames(t, 'dueDate'), ['Jan 5, 2027']);
  assert.deepEqual(T.groupNames(t, 'releaseDate'), ['No date']);
  assert.deepEqual(T.groupNames(t, 'fixVersions'), ['Unset']);
  assert.deepEqual(T.byDateName([['No date', 1], ['Jan 5, 2027', 2], ['Dec 1, 2026', 3]].map(([n, v]) => [n, [v]])).map(([n]) => n), ['Dec 1, 2026', 'Jan 5, 2027', 'No date']);
});

test('a timeline short desc is three telling words', () => {
  assert.equal(T.shortDesc('PENN-US: [BE] Support Agilisys Room Charge <UAT 3/16/27>'), 'BE · Agilisys Room Charge');
  assert.equal(T.shortDesc('KFC-MX: Implement Salesforce Loyalty in Kiosk UI'), 'Salesforce Loyalty Kiosk');
  assert.equal(T.shortDesc('BK-ES: Rewards screen redesign'), 'Rewards screen redesign');
  assert.equal(T.shortDesc('[UAT DUE 1/21]'), '[UAT DUE 1/21]');
});
