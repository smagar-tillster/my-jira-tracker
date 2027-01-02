/** The Timeline view's date rules. Days are whole numbers counted from 1970-01-01, so there are no time zone or daylight saving surprises. */
export const dayOf = (date: string | null | undefined): number | null => {
  const m = /^(\d{4})[-.](\d{2})[-.](\d{2})/.exec(date || '');   // due dates use dashes, release dates (from the fix version) use dots; 'NA' is none
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null;
};
export const todayDay = (now = new Date()): number => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
export const dayLabel = (day: number): string => new Date(day * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** The Monday of the week the day is in (day 0 was a Thursday). */
export const mondayOf = (day: number): number => day - ((day + 3) % 7);

export interface TimelineTicket { dueDate?: string | null; releaseDate?: string | null; plannedUatDate?: string | null }
export type Tone = 'done' | 'overdue' | 'planned';

/** The axis is two working weeks. */
export const SLOTS = 10;
/** Number of a day among working days (Monday 1970-01-05 is 0); a weekend day counts as the Monday after it. */
const workIndex = (day: number): number => { const week = Math.floor((day - 4) / 7); return week * 5 + Math.min(day - 4 - week * 7, 5); };
/** The column of a day on an axis that begins at `start`: 0 to 9 are on the axis, below 0 and 10 and up are off it. */
export const slotOf = (day: number, start: number): number => workIndex(day) - workIndex(start);
/** The ten dates of the axis: the first ten weekdays from `start`. */
export const workingDays = (start: number): number[] => {
  const days: number[] = [];
  for (let d = start; days.length < SLOTS; d += 1) if ((d - 4) % 7 < 5) days.push(d);
  return days;
};

/** The current sprint's first day: the latest sprint start, among these tickets, that has been reached. Null when none has. */
export const sprintStartOf = (tickets: readonly { sprintStartDate?: string | null }[], today: number): number | null => {
  const started = tickets.map((t) => dayOf(t.sprintStartDate)).filter((d): d is number => d !== null && d <= today);
  return started.length ? started.reduce((a, b) => Math.max(a, b)) : null;
};

export type DateField = 'plannedUatDate' | 'dueDate' | 'releaseDate';
/** The order of tickets inside a tenant: by planned UAT date, then due date, then release date. */
export const DATE_ORDER: DateField[] = ['plannedUatDate', 'dueDate', 'releaseDate'];

/** The tickets that lack every one of the named dates; with none named, all of them. */
export const missingDates = <T extends TimelineTicket>(tickets: readonly T[], fields: readonly DateField[]): T[] =>
  tickets.filter((t) => fields.every((f) => dayOf(t[f]) === null));

/** One group per tenant, the most tickets first and "No Client" last. A ticket with two tenants is in both. Inside a group: by DATE_ORDER, a missing date last. */
export const groupByTenant = <T extends TimelineTicket & { key: string }>(tickets: readonly T[], tenantsOf: (t: T) => string[]): [string, T[]][] => {
  const groups = new Map<string, T[]>();
  for (const t of tickets) {
    const names = tenantsOf(t);
    for (const name of names.length ? names : ['No Client']) groups.set(name, [...(groups.get(name) ?? []), t]);
  }
  const at = (t: T, f: DateField) => dayOf(t[f]) ?? Number.MAX_SAFE_INTEGER;
  const byDates = (a: T, b: T) => DATE_ORDER.reduce((r, f) => r || at(a, f) - at(b, f), 0) || a.key.localeCompare(b.key);
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => Number(a === 'No Client' || a === 'No Epic') - Number(b === 'No Client' || b === 'No Epic') || y.length - x.length || a.localeCompare(b))
    .map(([name, list]) => [name, [...list].sort(byDates)]);
};

const DATE_COLUMNS = ['dueDate', 'releaseDate', 'plannedUatDate'];
/** The groups a ticket is in when the timeline is grouped by `column` (null: one group for all). A ticket with two clients is in both. */
export const groupNames = (ticket: object, column: string | null): string[] => {
  if (!column) return ['All tickets'];
  const value = (ticket as Record<string, unknown>)[column];
  if (DATE_COLUMNS.includes(column)) {
    const day = dayOf(value as string);
    return [day === null ? 'No date' : new Date(day * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })];
  }
  const names = (Array.isArray(value) ? value : column === 'client' ? String(value ?? '').split(',') : [value]).map((v) => String(v ?? '').trim()).filter(Boolean);
  return names.length ? [...new Set(names)] : [column === 'client' ? 'No Client' : 'Unset'];
};
/** Date groups read in date order, "No date" last. */
export const byDateName = <T>(groups: [string, T[]][]): [string, T[]][] => [...groups].sort(([a], [b]) => (Date.parse(a) || Infinity) - (Date.parse(b) || Infinity) || 0);
export const isDateColumn = (column: string | null): boolean => !!column && DATE_COLUMNS.includes(column);

const FILLER = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'to', 'in', 'on', 'of', 'with', 'from', 'by', 'at', 'as', 'is', 'be', 'new', 'add', 'support', 'implement', 'update']);
/** A summary cut to three words for the timeline: without the client prefix, bracketed notes and filler words. A [BE] or [FE] tag stays in front. */
export const shortDesc = (summary: string): string => {
  const side = /\[(BE|FE)\]/i.exec(summary)?.[1].toUpperCase();
  const words = summary
    .replace(/\[[^\]]*\]|<[^>]*>|\([^)]*\)/g, ' ')
    .replace(/^(\s*[A-Z0-9]+(-[A-Z0-9]+)+\s*[:|–-])+/, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w && !FILLER.has(w.toLowerCase()))
    .slice(0, 3)
    .join(' ');
  return words ? (side ? `${side} · ${words}` : words) : summary;
};
