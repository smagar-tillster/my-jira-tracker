import { ReactNode, useEffect, useRef, useState } from 'react';

export const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** Checkbox dropdown in the Quick Analysis filter style; empty selection means "all". */
export function MultiSelect({ label, options, value, onChange, tone = 'purple' }: {
  label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; tone?: 'purple' | 'indigo';
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter(x => x !== o) : [...value, o]);
  const cls = tone === 'purple' ? 'bg-purple-100 text-purple-800 hover:bg-purple-200' : 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200';
  const shown = options.filter(o => o.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(o => !o)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium ${cls}`}>
        <svg aria-hidden viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor"><path d="M1.5 2h13a.5.5 0 0 1 .38.82L10 8.6V13.5a.5.5 0 0 1-.72.45l-2.5-1.25A.5.5 0 0 1 6.5 12.25V8.6L1.12 2.82A.5.5 0 0 1 1.5 2z" /></svg>
        <span>{label}: {value.length ? (value.length <= 2 ? value.join(', ') : `${value.length} selected`) : 'All'}</span>
        {value.length > 0 && (
          <span onClick={e => { e.stopPropagation(); onChange([]); }} title="Clear" className="ml-1 hover:opacity-70">✕</span>
        )}
      </button>
      {open && (
        <div className="absolute z-40 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg py-1 min-w-[200px] max-h-72 overflow-auto">
          {options.length > 8 && (
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search…"
              className="mx-2 mb-1 mt-1 px-2 py-1 border border-gray-300 rounded text-sm w-[calc(100%-1rem)]" />
          )}
          {shown.map(o => (
            <label key={o} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-gray-100">
              <input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} className="w-4 h-4" />
              <span className={value.includes(o) ? 'font-semibold text-purple-700' : 'text-gray-700'}>{o}</span>
            </label>
          ))}
          {shown.length === 0 && <div className="px-3 py-2 text-sm text-gray-400">No match</div>}
        </div>
      )}
    </div>
  );
}

/** One choice from a list, in the same style as MultiSelect. */
export function SingleSelect({ label, options, value, onChange }: { label?: string; options: string[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium bg-purple-100 text-purple-800 hover:bg-purple-200">
        <svg aria-hidden viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="currentColor"><path d="M1.5 2h13a.5.5 0 0 1 .38.82L10 8.6V13.5a.5.5 0 0 1-.72.45l-2.5-1.25A.5.5 0 0 1 6.5 12.25V8.6L1.12 2.82A.5.5 0 0 1 1.5 2z" /></svg>
        <span>{label ? `${label}: ` : ''}{value}</span>
      </button>
      {open && (
        <div className="absolute z-40 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg py-1 min-w-[150px]">
          {options.map(o => (
            <button key={o} onClick={() => { onChange(o); setOpen(false); }}
              className={`block w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 ${value === o ? 'font-semibold text-purple-700' : 'text-gray-700'}`}>{o}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Which groups are folded shut (all start open), with expand all and collapse all. */
export function useFolds(names: string[]) {
  const [shut, setShut] = useState<Set<string>>(new Set());
  const allOpen = names.every(n => !shut.has(n));
  return {
    isOpen: (n: string) => !shut.has(n),
    toggle: (n: string) => setShut(prev => { const next = new Set(prev); if (!next.delete(n)) next.add(n); return next; }),
    allOpen,
    toggleAll: () => setShut(allOpen ? new Set(names) : new Set()),
    reset: () => setShut(new Set()),
  };
}

export const ExpandAllButton = ({ allOpen, onClick }: { allOpen: boolean; onClick: () => void }) => (
  <button onClick={onClick} className="px-3 py-1 rounded-lg text-sm font-medium bg-white ring-1 ring-gray-300 text-gray-700 hover:bg-gray-100 whitespace-nowrap">
    {allOpen ? '▲ Collapse all' : '▼ Expand all'}
  </button>
);

export const FoldHeader = ({ name, count, open, onClick }: { name: string; count: number; open: boolean; onClick: () => void }) => (
  <h2 className="text-sm font-bold">
    <button onClick={onClick} aria-expanded={open} className="w-full text-left py-1 px-1 rounded hover:bg-gray-100">
      <span className="inline-block w-4 text-gray-500">{open ? '▾' : '▸'}</span>{name} <span className="font-normal text-gray-400">{count}</span>
    </button>
  </h2>
);

export function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-6 overflow-auto" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl my-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3 px-5 py-3 border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-t-lg">
          <div className="flex-1">
            <h3 className="text-base font-semibold">{title}</h3>
            {subtitle && <div className="text-xs text-blue-100 mt-0.5">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="text-blue-100 hover:text-white text-lg leading-none" title="Close (Esc)">✕</button>
        </div>
        <div className="p-5 space-y-4 text-sm text-gray-800">{children}</div>
      </div>
    </div>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div><h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">{title}</h4>{children}</div>
);

export function StatusDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
      <span className={`w-2 h-2 rounded-full ${ok ? 'bg-green-500' : 'bg-red-500'}`} />{label}
    </span>
  );
}

export const TicketLink = ({ k, url }: { k: string | null; url: string | null }) =>
  k && url ? <a href={url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline font-medium">{k}</a> : <span className="text-gray-400">—</span>;

/** Search box and a "Group by" switch for the delivery lists. `groups` are the ways to group, the first is the default. */
export function ListControls<G extends string>({ groups, groupBy, onGroupBy, query, onQuery, shown, total, unit, extra, allOpen, onToggleAll, placeholder }: {
  groups: { id: G; label: string; hint?: string }[]; groupBy: G; onGroupBy: (g: G) => void;
  query: string; onQuery: (q: string) => void; shown: number; total: number; unit: string; extra?: ReactNode;
  /** Whether every group is open, and the click handler: shows Expand all or Collapse all. */
  allOpen?: boolean; onToggleAll?: () => void;
  placeholder?: string;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap mb-2">
      <div className="relative">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">🔍</span>
        <input value={query} onChange={e => onQuery(e.target.value)} placeholder={placeholder || 'Search anything in the list…'} aria-label="Search"
          className="w-72 pl-8 pr-7 py-1.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-300" />
        {query && <button onClick={() => onQuery('')} title="Clear search" aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">✕</button>}
      </div>
      <div className="flex items-center gap-1.5 text-sm text-gray-600">
        Group by
        <div className="inline-flex rounded-lg overflow-clip ring-1 ring-gray-300 bg-white">
          {groups.map(g => (
            <button key={g.id} onClick={() => onGroupBy(g.id)} title={g.hint} aria-pressed={groupBy === g.id}
              className={`px-3 py-1 text-sm font-medium ${groupBy === g.id ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>{g.label}</button>
          ))}
        </div>
      </div>
      {onToggleAll && (
        <button onClick={onToggleAll} className="px-3 py-1 rounded-lg text-sm font-medium bg-white ring-1 ring-gray-300 text-gray-700 hover:bg-gray-100 whitespace-nowrap">
          {allOpen ? '▲ Collapse all' : '▼ Expand all'}
        </button>
      )}
      {extra}
      {query.trim() && <span className="text-sm text-gray-500">{shown} of {total} {unit}{total === 1 ? '' : 's'} match</span>}
    </div>
  );
}
