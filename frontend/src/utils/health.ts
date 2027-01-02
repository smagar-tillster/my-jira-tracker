// Is a ticket going to make its date (due or release, whichever comes first)? Plain functions with no imports so they can be tested with node directly.
export type HealthLevel = 'off' | 'risk' | 'ok' | 'none';
export interface Health { level: HealthLevel; label: string; why: string; /** Sorts worst first, then by due date. */ rank: number }
export interface HealthTicket { dueDate?: string | null; releaseDate?: string | null; updated?: string | null; status?: string | null; statusCategory?: string | null }

/** Passed QA and everything after it. Ready for QA and In QA are not here: such a ticket can still miss its date. */
const PASSED = new Set(['passed qa', 'in uat', 'ready for uat', 'ready for release', 'ready to release', 'released', 'deployed', 'done', 'closed', 'resolved']);
const nextWorkingDay = (day: number): number => { let d = day + 1; while ((d + 4) % 7 === 0 || (d + 4) % 7 === 6) d += 1; return d; };

const LABEL: Record<HealthLevel, string> = { off: 'Off track', risk: 'At risk', ok: 'On track', none: 'No date' };
const ORDER: Record<HealthLevel, number> = { off: 0, risk: 1, ok: 2, none: 3 };

const dayOf = (date: string | null | undefined): number | null => {
  const m = /^(\d{4})[-.](\d{2})[-.](\d{2})/.exec(date || '');   // release dates use dots, and 'NA' is no date
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null;
};
/** Weekdays after `from` up to and including `to` (day 0, 1970-01-01, was a Thursday). Holidays are not known. */
export const workingDaysBetween = (from: number, to: number): number => {
  let n = 0;
  for (let d = from + 1; d <= to && n < 100; d += 1) if ((d + 4) % 7 !== 0 && (d + 4) % 7 !== 6) n += 1;
  return n;
};

/** `bucket` is the List view's status bucket: 'done' is Ready for QA and later. `today` counts days from 1970-01-01. */
export const healthOf = (t: HealthTicket, bucket: 'blocked' | 'aligned' | 'done', today: number): Health => {
  const dates = [dayOf(t.dueDate), dayOf(t.releaseDate)].filter((d): d is number => d !== null);
  const due = dates.length ? Math.min(...dates) : null;   // the earlier of the two is the one at stake
  const make = (level: HealthLevel, why: string): Health => ({ level, label: LABEL[level], why, rank: ORDER[level] * 100000 + (due ?? 99999) });
  if (PASSED.has(String(t.status ?? '').trim().toLowerCase()) || String(t.statusCategory).toLowerCase() === 'done') return make('ok', 'Passed QA or later');
  if (due === null) return make('none', 'No due or release date, so it cannot be judged');
  if (due < today) return make('off', 'Past its due or release date and not passed QA');
  if (due <= nextWorkingDay(today)) return make('off', 'Due today or the next working day and not passed QA');
  if (bucket === 'done') return make('ok', 'Ready for QA or in QA, with time left');
  if (bucket === 'blocked') return make('risk', 'Blocked or waiting');
  const left = workingDaysBetween(today, due);
  if (left <= 3) return make('risk', 'Due within 3 working days and not ready for QA');
  if (left <= 5 && String(t.statusCategory).toLowerCase() === 'to do') return make('risk', 'Due within 5 working days and not started');
  const updated = dayOf(t.updated);
  if (updated !== null && workingDaysBetween(updated, today) >= 5) return make('risk', 'No update for 5 working days');
  return make('ok', 'Enough time left');
};
