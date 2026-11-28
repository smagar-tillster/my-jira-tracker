// Which report the user has already looked at, per report folder (the report's modified time). Browser storage only.
const KEY = 'mytracker.reports.seen.v1';

const read = (): Record<string, string> | null => {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
};

/** Reports newer than what the user has seen. With nothing stored yet, everything that exists now counts as seen. */
export function unseenReports<T extends { id: string; modifiedAt: string }>(latest: T[]): T[] {
  const seen = read();
  if (!seen) {
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(latest.map(l => [l.id, l.modifiedAt])))); } catch { /* not remembered */ }
    return [];
  }
  return latest.filter(l => !seen[l.id] || l.modifiedAt > seen[l.id]);
}

export function markReportSeen(id: string, modifiedAt: string): void {
  const seen = read() || {};
  if (seen[id] && seen[id] >= modifiedAt) return;
  seen[id] = modifiedAt;
  try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch { /* not remembered */ }
  window.dispatchEvent(new Event('reports-seen'));
}

export const REPORTS_TAB_KEY = 'mytracker.reports.tab';
