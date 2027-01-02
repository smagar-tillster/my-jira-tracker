// What the Pay Attention tab lists: tickets that are Off track or At risk. Plain functions so they can be tested with node directly.
import { healthOf, type Health } from './health.ts';
import { bucketOf, epicOf } from './statusBuckets.ts';

export interface AttentionSource {
  key: string; status: string; statusCategory?: string | null; issueType: string; client?: string | null;
  components?: string[]; parentSummary?: string | null; dueDate?: string | null; releaseDate?: string | null; updated?: string | null;
}
export type AttentionLevel = 'off' | 'risk';
export type AttentionRow<T> = T & { level: AttentionLevel; why: Health['why']; rank: number };
export type AttentionGroupBy = 'client' | 'status' | 'epic';

/** The types chosen to start with. Jira calls the product support one "Product Assistance Request"; both names are accepted. */
export const DEFAULT_TYPES = ['story', 'feature change request', 'product assistance request', 'product support request'];
export const isDefaultType = (type: string): boolean => DEFAULT_TYPES.includes(String(type).trim().toLowerCase());

/** The Off track and At risk tickets, worst first. */
export const attentionRows = <T extends AttentionSource>(issues: readonly T[], today: number): AttentionRow<T>[] =>
  issues.flatMap((i) => {
    const h = healthOf(i, bucketOf(i), today);
    return h.level === 'off' || h.level === 'risk' ? [{ ...i, level: h.level, why: h.why, rank: h.rank }] : [];
  }).sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));

/** An empty list of types or components means all of them. */
export const filterRows = <T extends AttentionSource>(rows: readonly T[], types: readonly string[], components: readonly string[]): T[] =>
  rows.filter((r) => (!types.length || types.includes(r.issueType)) && (!components.length || (r.components ?? []).some((c) => components.includes(c))));

/** Groups with the most off track first, then the most tickets. A ticket for several clients is under each of them. */
export const groupRows = <T extends AttentionSource & { level: AttentionLevel }>(rows: readonly T[], by: AttentionGroupBy): { name: string; rows: T[]; off: number; risk: number }[] => {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const clients = String(r.client ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    for (const name of by === 'status' ? [r.status] : by === 'epic' ? [epicOf(r)] : clients.length ? clients : ['No client']) map.set(name, [...(map.get(name) ?? []), r]);
  }
  return [...map].map(([name, list]) => ({ name, rows: list, off: list.filter((r) => r.level === 'off').length, risk: list.filter((r) => r.level === 'risk').length }))
    .sort((a, b) => b.off - a.off || b.rows.length - a.rows.length || a.name.localeCompare(b.name));
};

export type AttentionColumn = 'mark' | 'key' | 'health' | 'status' | 'client' | 'assignee' | 'dueDate' | 'releaseDate';
export interface AttentionSort { column: AttentionColumn; dir: 'asc' | 'desc' }

/** A new list in the column's order. Rows with nothing in the column go last either way; ties stay worst first. */
export const sortRows = <T extends AttentionSource & { rank: number; assignee?: string | null }>(rows: readonly T[], sort: AttentionSort, markOf: (key: string) => number = () => 0): T[] => {
  const value = (r: T): string | number => {
    if (sort.column === 'mark') return markOf(r.key) || '';
    if (sort.column === 'health') return r.rank;
    const v = String(r[sort.column] ?? '');
    return v === 'NA' ? '' : sort.column === 'releaseDate' ? v.replace(/\./g, '-') : v;   // release dates use dots
  };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === '' || y === '') return Number(x === '') - Number(y === '') || a.rank - b.rank;
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) || a.rank - b.rank;
  });
};
