import { BuildTicket, ChangeRelease, RepoBuild } from '../../services/api';
import { dayLabel } from './shared';

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export const ReleaseChips = ({ releases }: { releases: ChangeRelease[] }) => releases.length === 0 ? null : (
  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
    <span className="text-xs text-gray-500">Releases:</span>
    {releases.map(r => (
      <a key={r.key} href={r.url} target="_blank" rel="noreferrer" title={r.title}
        className={`text-xs px-2 py-0.5 rounded-full ring-1 ${r.released ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-gray-50 text-gray-700 ring-gray-300'} hover:underline`}>
        {r.key} · {dayLabel(r.date)}{r.env ? ` · ${r.env}` : ''}{r.released ? ' ✓' : ''}
      </a>
    ))}
  </div>
);

export function Fold({ title, right, open, onToggle, children, tone = 'white' }: { title: React.ReactNode; right?: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; tone?: 'white' | 'slate' }) {
  return (
    <div className={`rounded-lg border border-gray-200 ${tone === 'slate' ? 'bg-slate-50' : 'bg-white'} overflow-hidden`}>
      <button onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50">
        <span className="text-xs text-gray-400 w-3">{open ? '▼' : '▶'}</span>
        <span className="flex-1 min-w-0 text-sm font-semibold text-gray-800">{title}</span>
        {right}
      </button>
      {open && <div className="px-3 pb-3 pt-1 border-t border-gray-100">{children}</div>}
    </div>
  );
}

const TYPE_TONE: Record<string, string> = { Fix: 'bg-rose-50 text-rose-700 ring-rose-200', Feature: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Improvement: 'bg-sky-50 text-sky-700 ring-sky-200', Other: 'bg-gray-50 text-gray-600 ring-gray-200' };

function TicketRow({ t, open, onToggle }: { t: BuildTicket; open: boolean; onToggle: () => void }) {
  return (
    <div className="rounded-md border border-gray-200 bg-white">
      <button onClick={onToggle} aria-expanded={open} className="w-full flex items-start gap-2 px-2.5 py-1.5 text-left hover:bg-gray-50">
        <span className="text-[10px] text-gray-400 mt-1 w-3">{open ? '▼' : '▶'}</span>
        <span className={`shrink-0 text-[11px] px-1.5 py-0.5 rounded ring-1 mt-0.5 ${TYPE_TONE[t.type]}`}>{t.type}</span>
        <span className="flex-1 min-w-0 text-sm text-gray-800">
          {t.tenants.map(x => <span key={x} className="mr-1.5 text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">{x}</span>)}
          {t.what}
        </span>
        <a href={t.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="shrink-0 text-xs text-blue-600 hover:underline font-medium mt-0.5">{t.key}</a>
      </button>
      {open && (
        <div className="px-3 pb-2 pt-1 border-t border-gray-100 text-sm">
          {t.title && t.title !== t.what && <p className="text-xs text-gray-500 mb-1">Ticket: {t.title}</p>}
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">What changed</p>
          <ul className="mt-0.5 space-y-0.5 text-gray-800">
            {t.changes.map(c => <li key={c} className="flex gap-2"><span className="text-gray-400">•</span><span>{c}</span></li>)}
            {t.moreChanges > 0 && <li className="text-xs text-gray-500">…and {t.moreChanges} more commit{t.moreChanges === 1 ? '' : 's'}</li>}
          </ul>
          <ReleaseChips releases={t.releases} />
        </div>
      )}
    </div>
  );
}

export function BuildCard({ b, open, onToggle }: { b: RepoBuild; open: Set<string>; onToggle: (k: string) => void }) {
  const key = `build:${b.repo}:${b.tag}`;
  return (
    <div className="py-2.5 border-b border-gray-100 last:border-b-0">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-mono text-sm font-semibold text-indigo-700">{b.tag}</span>
        <span className="text-xs text-gray-500">{dayLabel(b.day)} {clock(b.at)}</span>
        {b.prev && <span className="text-xs text-gray-400" title="Compared with the previous build">since {b.prev}</span>}
        <span className="ml-auto text-xs text-gray-500">{b.buildOnly ? 'build only' : `${b.commitCount} commit${b.commitCount === 1 ? '' : 's'}`}</span>
      </div>
      <p className="text-sm text-gray-900 mt-1">{b.summary.headline}</p>
      {b.summary.highlights.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-sm text-gray-700">
          {b.summary.highlights.map(h => <li key={h} className="flex gap-2"><span className="text-gray-400">•</span><span>{h}</span></li>)}
          {b.summary.more > 0 && <li className="text-xs text-gray-500">…and {b.summary.more} more ticket{b.summary.more === 1 ? '' : 's'}</li>}
        </ul>
      )}
      {b.note && <p className="text-xs text-amber-700 mt-1">{b.note}</p>}
      <ReleaseChips releases={b.releases} />
      {(b.tickets.length > 0 || b.other.length > 0) && (
        <div className="mt-2">
          <button onClick={() => onToggle(key)} aria-expanded={open.has(key)} className="text-xs font-medium text-blue-700 hover:underline">
            {open.has(key) ? '▼' : '▶'} Tickets ({b.tickets.length}){b.other.length ? ` + ${b.other.length} other` : ''}
          </button>
          {open.has(key) && (
            <div className="mt-1.5 space-y-1.5">
              {b.tickets.map(t => <TicketRow key={t.key} t={t} open={open.has(`${key}:${t.key}`)} onToggle={() => onToggle(`${key}:${t.key}`)} />)}
              {b.other.length > 0 && (
                <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Other commits (no ticket)</p>
                  <ul className="text-sm text-gray-800">{b.other.map(c => <li key={c.sha} className="flex gap-2"><span className="text-gray-400">•</span><span>{c.subject}</span></li>)}</ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
