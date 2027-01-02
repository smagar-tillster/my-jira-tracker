import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  quickApi, jiraApi, jiraIcon, QuickReport, QuickStatus, QuickTicket, QuickNewTicket, QuickTeamWork, QuickTeamMember,
} from '../services/api';
import { BUCKET_PILL, shortStatus } from '../utils/statusBuckets';
import { BTN, stateClass } from '../utils/taskFilters';
import GroupByMenu from './tasks/GroupByMenu';
import SearchInput from './tasks/SearchInput';
import { useOpenDropdown } from './tasks/useOpenDropdown';
import StartWorkButton from './StartWorkButton';
import { filterRows } from './delivery/search';
import PayAttention, { defaultTypesIn } from './quick/PayAttention';
import { attentionRows, filterRows as filterAttention } from '../utils/payAttention';
import { mergeIssueSources } from '../services/dataProcessor';
import { todayDay } from '../utils/timeline';
import { JiraIssue } from '../types';
import { GroupOrder, cleanTenants, groupByTenant } from './delivery/tenantGrouping';

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayTime = (iso: string) => {
  const d = new Date(iso);
  const same = d.toDateString() === new Date().toDateString();
  return same ? timeOf(iso) : `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${timeOf(iso)}`;
};
const clock = (iso: string) => {
  const d = new Date(iso);
  const t = timeOf(iso).replace(' ', '').toLowerCase();
  return d.toDateString() === new Date().toDateString() ? t : `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${t}`;
};
const shortTime = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? timeOf(iso) : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${timeOf(iso)}`;
};
const hour = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;

const TicketLink = ({ t }: { t: Pick<QuickTicket, 'key' | 'url'> }) => (
  <a href={t.url} target="_blank" rel="noopener noreferrer" title={`Open ${t.key} in Jira`} className="text-[14px] font-medium text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap">{t.key}</a>
);
const StatusPill = ({ t }: { t: Pick<QuickTicket, 'status' | 'bucket'> }) => (
  <span className={`px-2 py-0.5 rounded-full text-[13px] leading-5 font-medium whitespace-nowrap ${BUCKET_PILL[t.bucket]}`}>{shortStatus(t.status)}</span>
);

/** The ticket type as Jira draws it: Jira's own icon, with the type's name as the tooltip. No icon, or one that does not load, gives a plain letter tile. */
const TypeIcon = ({ type, icon }: { type: string; icon?: string | null }) => {
  const [failed, setFailed] = useState(false);
  return (
    <span className="inline-flex w-5 justify-center align-text-bottom shrink-0" title={type}>
      {icon && !failed
        ? <img src={jiraIcon(icon)} alt={type} width={16} height={16} className="w-4 h-4" onError={() => setFailed(true)} />
        : <span aria-label={type} className="inline-flex w-4 h-4 items-center justify-center rounded bg-gray-200 text-[10px] font-semibold text-gray-600">{String(type || '?').charAt(0).toUpperCase()}</span>}
    </span>
  );
};

const Empty = ({ children }: { children: React.ReactNode }) => <div className="p-8 text-center text-sm text-gray-400">{children}</div>;

// ---------------------------------------------------------------- one grouped, searchable list (the same look as the Release & PRs lists)
/** One way to group a list. A spec without `tenantsOf` is "None": the rows are shown as one flat table. */
interface GroupSpec<T> { id: string; label: string; hint?: string; tenantsOf?: (item: T) => string[]; order?: GroupOrder<T>; fallback?: string }

/** Largest group first (ties A to Z). Every grouping on these pages sorts like this. */
const mostFirst = <T,>(): GroupOrder<T> => (a, b) => b.items.length - a.items.length || a.tenant.localeCompare(b.tenant, 'en', { sensitivity: 'base' });

const CountPill = ({ n, label }: { n: number; label: string }) => (
  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 ring-1 ring-gray-200 whitespace-nowrap">{n} {label}{n === 1 ? '' : 's'}</span>
);

function QuickList<T>({ items, unit, groups, summary, textOf, placeholder, extra, table, empty }: {
  items: T[]; unit: string; groups: GroupSpec<T>[];
  summary: (items: T[], group: string) => React.ReactNode;
  textOf: (item: T) => string; placeholder: string; extra?: React.ReactNode; empty: string;
  /** One table for the whole list, so there is one header: `rows` draws it, with a line above each group. */
  table: (sections: { name: string; rows: T[]; head: React.ReactNode }[]) => React.ReactNode;
}) {
  const menu = useOpenDropdown();
  const [groupBy, setGroupBy] = useState(groups[0].id);
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const spec = groups.find(g => g.id === groupBy) || groups[0];
  const shown = useMemo(() => filterRows(items, query, textOf), [items, query, textOf]);
  const tenantsOf = spec.tenantsOf;
  // The group order is worked out when a Group by is picked (or the tab is opened) and then held: marking tickets read, a new run or a search
  // never moves a group while you are looking at it. Switching away and back sorts again. A group that appears later goes to the end.
  const seenBy = useRef(spec.id);
  const frozen = useRef<{ names: string[] } | null>(null);
  if (seenBy.current !== spec.id) { seenBy.current = spec.id; frozen.current = null; }
  if (tenantsOf && (!frozen.current || (frozen.current.names.length === 0 && items.length > 0))) {
    frozen.current = { names: groupByTenant(items, tenantsOf, spec.order, spec.fallback).groups.map(g => g.tenant) };
  }
  const names = tenantsOf ? frozen.current?.names : undefined;
  const heldOrder = useMemo<GroupOrder<T> | undefined>(() => {
    if (!names) return spec.order;
    const rank = new Map(names.map((n, i) => [n.toLowerCase(), i] as const));
    return (a, b) => (rank.get(a.tenant.toLowerCase()) ?? names.length) - (rank.get(b.tenant.toLowerCase()) ?? names.length)
      || b.items.length - a.items.length || a.tenant.localeCompare(b.tenant, 'en', { sensitivity: 'base' });
  }, [names, spec.order]);
  const groupCount = tenantsOf ? new Set(shown.flatMap(i => cleanTenants(tenantsOf(i), spec.fallback))).size : 0;
  const groupList = tenantsOf ? groupByTenant(shown, tenantsOf, heldOrder, spec.fallback).groups : [];
  const allClosed = groupList.length > 0 && groupList.every(g => closed.has(g.tenant));
  const toggle = (name: string) => setClosed(p => { const x = new Set(p); if (x.has(name)) x.delete(name); else x.add(name); return x; });
  const sections = !tenantsOf ? [{ name: '', rows: shown, head: null as React.ReactNode }] : groupList.map(g => {
    const open = !!query.trim() || !closed.has(g.tenant);   // a search opens every group
    return {
      name: g.tenant, rows: open ? g.items : [],
      head: (
        <button onClick={() => toggle(g.tenant)} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-100">
          <span className={`text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
          <span className="font-semibold text-gray-900">{g.tenant}</span>
          <span className="text-xs text-gray-500">{summary(g.items, g.tenant)}</span>
        </button>
      ),
    };
  });
  return (
    <>
      <div className="mb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="w-72"><SearchInput value={query} onChange={setQuery} placeholder={placeholder} /></div>
          <GroupByMenu columns={groups.filter(g => g.id !== 'none').map(g => ({ key: g.id, label: g.label }))} value={spec.id === 'none' ? null : spec.id}
            open={menu.open === 'groupby'} onToggle={() => menu.toggle('groupby')} onChoose={id => { setGroupBy(id ?? 'none'); setClosed(new Set()); menu.close(); }} />
          {tenantsOf && <button onClick={() => setClosed(allClosed ? new Set() : new Set(groupList.map(g => g.tenant)))} className={`${BTN} ${stateClass(false)}`}>{allClosed ? '▼ Expand all' : '▲ Collapse all'}</button>}
          {extra}
          <CountPill n={shown.length} label={unit} />{tenantsOf && <CountPill n={groupCount} label={spec.label.toLowerCase()} />}
          {query.trim() && <span className="text-sm text-gray-500">{shown.length} of {items.length} {unit}{items.length === 1 ? '' : 's'} match</span>}
        </div>
      </div>
      {items.length === 0 ? <Empty>{empty}</Empty> : shown.length === 0 ? <Empty>Nothing matches &ldquo;{query.trim()}&rdquo;.</Empty> : (
        <div className="rounded-xl ring-1 ring-gray-200 bg-white overflow-clip">{table(sections)}</div>
      )}
    </>
  );
}

const TABLE = 'w-full table-fixed text-[14px] leading-[22px] [overflow-wrap:anywhere]';
const THEAD = 'text-left text-[14.4px] font-semibold text-white';   // the Tasks list's header
const TH = 'sticky -top-4 z-20 bg-gray-800 px-2 py-[7px] border-r border-gray-700 last:border-r-0';
const ROW = 'border-t border-gray-100 hover:bg-gray-50';

// ---------------------------------------------------------------- 1. new tickets
const newTextOf = (t: QuickNewTicket) => [t.key, t.summary, t.assignee, t.status, ...t.clients].join(' ');
const NEW_GROUPS: GroupSpec<QuickNewTicket>[] = [
  { id: 'none', label: 'None', hint: 'One list, no groups' },
  { id: 'client', label: 'Client', hint: 'One group per client (a ticket for several clients appears under each)', tenantsOf: t => t.clients, order: mostFirst<QuickNewTicket>() },
  { id: 'assignee', label: 'Assignee', hint: 'One group per person', tenantsOf: t => [t.assignee || 'Unassigned'], order: mostFirst<QuickNewTicket>(), fallback: 'Unassigned' },
];

export type QuickFlag = 'important' | 'myDay';
export type QuickFlags = Record<QuickFlag, Record<string, boolean>>;

/** The same two marks as the Tasks list: ⭐ Imp and ☀️ My Day (the follow-up list). Marking here shows there, and the other way round. */
const FlagButtons = ({ k, flags, onFlag }: { k: string; flags: QuickFlags; onFlag: (flag: QuickFlag, key: string) => void }) => {
  const imp = !!flags.important[k]; const day = !!flags.myDay[k];
  const cls = (on: boolean) => `w-6 text-center text-[15.1px] leading-none cursor-pointer hover:scale-110 transition-all ${on ? 'opacity-100 grayscale-0' : 'opacity-30 grayscale hover:opacity-60'}`;
  return (
    <div className="flex gap-2 items-center">
      <button onClick={() => onFlag('important', k)} className={cls(imp)} title={imp ? 'Remove Imp' : 'Mark Imp'} aria-pressed={imp}>⭐</button>
      <button onClick={() => onFlag('myDay', k)} className={cls(day)} title={day ? 'Remove from My Day (follow up)' : 'Add to My Day (follow up)'} aria-pressed={day}>☀️</button>
    </div>
  );
};

/** One line: the type icon, the key and the whole summary, which scrolls sideways. Start work floats over the right end while the row is hovered, as on the Tasks list. */
const TicketLine = ({ t, onScroll }: { t: QuickTicket; onScroll: (e: React.UIEvent<HTMLDivElement>) => void }) => (
  <>
    <div data-ticket-cell onScroll={onScroll} className="overflow-x-auto overscroll-x-contain [scrollbar-width:none] px-2 py-1">
      <div className="flex w-max items-center gap-1.5 whitespace-nowrap [overflow-wrap:normal]" style={{ minWidth: 'var(--ticket-w)' }}>
        <TypeIcon type={t.type} icon={t.typeIcon} /><TicketLink t={t} />
        <span className="text-gray-700">{t.summary}</span>
      </div>
    </div>
    <div className="absolute right-2 top-1/2 -translate-y-1/2 z-10 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      <StartWorkButton ticketKey={t.key} floating />
    </div>
  </>
);

/** Keeps every ticket cell under `root` at the same sideways position, like a single scrolling column. */
const useTicketColumnScroll = () => {
  const root = useRef<HTMLDivElement>(null);
  const x = useRef(0);
  const cells = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-ticket-cell]') ?? []);
  const follow = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const next = e.currentTarget.scrollLeft;
    if (next === x.current) return;
    x.current = next;
    for (const c of cells()) if (c !== e.currentTarget) c.scrollLeft = next;
  }, []);
  useEffect(() => {
    // every cell is made as wide as the longest line, so all of them can go as far as that one
    const fit = () => {
      root.current?.style.setProperty('--ticket-w', '0px');
      const widest = Math.max(0, ...cells().map((c) => (c.firstElementChild as HTMLElement).offsetWidth));
      root.current?.style.setProperty('--ticket-w', `${widest}px`);
      for (const c of cells()) c.scrollLeft = x.current;   // a group just opened starts where the others are
    };
    fit();
    const seen = new MutationObserver(fit);   // rows come and go with search, grouping and Show read
    if (root.current) seen.observe(root.current, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, []);
  return { root, follow };
};

const NewTickets = ({ all, showRead, onToggleRead, onRead, flags, onFlag }: {
  all: QuickNewTicket[]; showRead: boolean; onToggleRead: () => void; onRead: (key: string, read: boolean) => void; flags: QuickFlags; onFlag: (flag: QuickFlag, key: string) => void;
}) => {
  const { root, follow } = useTicketColumnScroll();
  const readCount = all.filter(t => t.read).length;
  const items = showRead ? all : all.filter(t => !t.read);
  return (
    <div ref={root}>
    <QuickList items={items} unit="ticket" groups={NEW_GROUPS} textOf={newTextOf} placeholder="Search tickets..."
      empty={'Nothing new since you last read. New tickets added to the sprint show up here.'}
      extra={<>
        {readCount > 0 && <button onClick={onToggleRead} className={`${BTN} ${stateClass(showRead)}`}>{showRead ? 'Hide' : 'Show'} read ({readCount})</button>}
      </>}
      summary={(rows) => { const unread = rows.filter(t => !t.read).length; const fe = rows.filter(t => t.fe).length; return `${rows.length} ticket${rows.length === 1 ? '' : 's'} · ${unread} unread${fe ? ` · ${fe} FE` : ''}`; }}
      table={(sections) => (
        <table className={TABLE}>
          <thead className={THEAD}><tr>
            <th className={`${TH} w-[64px]`}>Mark</th><th className={TH}>Ticket</th><th className={`${TH} w-[118px]`}>Client</th>
            <th className={`${TH} w-[134px]`}>Status</th><th className={`${TH} w-[116px]`}>Assignee</th><th className={`${TH} w-[68px]`}>Added</th>
          </tr></thead>
          {sections.map(g => (
            <tbody key={g.name}>
              {g.head && <tr className="border-t border-gray-200 bg-gray-50"><td colSpan={6} className="p-0">{g.head}</td></tr>}
              {g.rows.map(t => (
              <tr key={t.key} className={`group ${ROW} ${t.read ? 'opacity-60' : ''}`}>
                <td className="px-2 py-1"><FlagButtons k={t.key} flags={flags} onFlag={onFlag} /></td>
                <td className="relative p-0 border-r border-indigo-200"><TicketLine t={t} onScroll={follow} /></td>
                <td className="px-2 py-1 truncate text-gray-700" title={t.clients.join(', ')}>{t.clients.join(', ') || '—'}{t.fe && <span className="ml-1 px-1.5 rounded-full text-[10.8px] font-medium bg-purple-100 text-purple-800">FE</span>}</td>
                <td className="relative px-2 py-1 truncate" title={t.status}>
                  <StatusPill t={t} />
                  <button onClick={() => onRead(t.key, !t.read)} aria-pressed={t.read}
                    title={t.read ? 'Read. Click to mark unread' : 'Mark as read: it is skipped from the next run on'}
                    className={`absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full ring-1 flex items-center justify-center text-xs shadow transition-opacity ${t.read ? 'bg-green-100 ring-green-300 text-green-700' : 'bg-white ring-gray-300 text-gray-500 hover:bg-blue-50 hover:text-blue-700 opacity-0 group-hover:opacity-100 focus:opacity-100'}`}>
                    {t.read ? '✓' : '👁'}
                  </button>
                </td>
                <td className="px-2 py-1 truncate text-gray-700" title={t.assignee}>{t.assignee || <span className="text-gray-400">Unassigned</span>}</td>
                <td className="px-2 py-1 truncate text-gray-700" title={dayTime(t.firstSeenAt)}>{new Date(t.firstSeenAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
              </tr>
              ))}
            </tbody>
          ))}
        </table>
      )} />
    </div>
  );
};

// ---------------------------------------------------------------- FE team allocation
const WorkLink = ({ w }: { w: QuickTeamWork }) => (
  <span className="inline-flex items-center gap-1.5 min-w-0">
    <a href={w.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-700 hover:underline shrink-0">{w.key}</a>
    <span className="text-sm text-gray-600 truncate" title={w.summary}>{w.summary}</span>
  </span>
);

// The last answer is kept in the page, so opening the panel again shows it at once while it is checked again in the background (the backend also keeps the sprint for 2 minutes).
let lastTeam: { team: QuickTeamMember[]; fetchedAt: string } | null = null;

/** The team panel shows the last answer at once and reads again when it opens (and when you come back to the page). `reload(true)` forces a new read from Jira. */
const useLiveTeam = (open: boolean) => {
  const [data, setData] = useState(lastTeam);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  const reload = useCallback((fresh = false) => {
    setBusy(true);
    return quickApi.team(fresh).then(t => { lastTeam = t; if (aliveRef.current) { setData(t); setError(null); } })
      .catch(e => { if (aliveRef.current) setError(e instanceof Error ? e.message : 'Could not read the sprint'); })
      .finally(() => { if (aliveRef.current) setBusy(false); });
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    aliveRef.current = true;
    reload();
    const onFocus = () => { reload(); };
    window.addEventListener('focus', onFocus);
    return () => { aliveRef.current = false; window.removeEventListener('focus', onFocus); };
  }, [open, reload]);
  return { team: data?.team ?? null, fetchedAt: data?.fetchedAt ?? null, error, busy, reload };
};

const initials = (name: string) => name.split(/[\s,]+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join('');

/** Who has which aligned tickets (in progress, not blocked), most aligned first, one collapsible card per person. The FE team is the one set with the FE Team filter on the Tasks list. */
const TeamModal = ({ onClose }: { onClose: () => void }) => {
  const { team, fetchedAt, error, busy, reload } = useLiveTeam(true);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (n: string) => setOpen(p => { const x = new Set(p); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const total = team?.reduce((n, m) => n + m.aligned, 0) ?? 0;
  const max = Math.max(1, ...(team?.map(m => m.aligned) ?? [1]));
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-start justify-center px-6 pt-20 pb-6 overflow-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-gray-900">FE team allocation</h3>
            <p className="text-sm text-gray-500 mt-0.5">{team ? `${team.length} people with sprint work · ${total} aligned tickets${fetchedAt ? ` · read ${timeOf(fetchedAt)}` : ''}` : 'Reading the sprint…'}{busy && team ? ' · updating…' : ''}</p>
          </div>
          <button onClick={() => { reload(true); }} disabled={busy} title="Read the sprint from Jira again" className="px-3 py-1.5 rounded-lg text-sm text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50 disabled:opacity-50">↻ Refresh</button>
          {team && team.length > 0 && (
            <button onClick={() => setOpen(open.size ? new Set() : new Set(team.map(m => m.name)))} className="px-3 py-1.5 rounded-lg text-sm text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50">{open.size ? 'Collapse all' : 'Expand all'}</button>
          )}
          <button onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100" title="Close (Esc)">✕</button>
        </div>
        <div className="px-6 py-5 bg-gray-50/60 space-y-3 max-h-[70vh] overflow-auto">
          {error ? <p className="text-sm text-red-700">❌ {error}</p> : !team ? null
            : team.length === 0 ? <p className="text-sm text-gray-500">Nobody on the FE team has a ticket in this sprint. Mark people with the FE Team filter on the Tasks list.</p>
            : team.map(m => {
              const isOpen = open.has(m.name);
              return (
                <section key={m.name} className="bg-white rounded-xl ring-1 ring-gray-200 shadow-sm">
                  <button onClick={() => toggle(m.name)} aria-expanded={isOpen} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                    <span className="w-9 h-9 shrink-0 rounded-full bg-indigo-100 text-indigo-700 text-sm font-semibold flex items-center justify-center">{initials(m.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold text-gray-900 truncate">{m.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 text-xs font-semibold" title="Aligned tickets: in progress and not blocked">{m.aligned} aligned</span>
                      </span>
                      <span className="mt-1.5 block h-1.5 rounded-full bg-gray-100"><span className="block h-1.5 rounded-full bg-orange-400" style={{ width: `${Math.round((m.aligned / max) * 100)}%` }} /></span>
                      {m.clients.length > 0 && <span className="mt-1.5 flex flex-wrap gap-1">{m.clients.map(c => <span key={c.name} className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-700">{c.name} {c.n}</span>)}</span>}
                    </span>
                    <span className={`text-gray-400 transition-transform ${isOpen ? 'rotate-90' : ''}`}>▸</span>
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-3 pt-1 border-t border-gray-100">
                      {m.aligned === 0 ? <p className="text-sm text-gray-400 py-1">Nothing aligned: free for new work.</p>
                        : <ul className="divide-y divide-gray-100">{m.work.map(w => <li key={w.key} className="flex items-center gap-3 py-1.5 min-w-0"><WorkLink w={w} /><span className="ml-auto text-xs text-gray-400 shrink-0">{w.status}</span></li>)}</ul>}
                    </div>
                  )}
                </section>
              );
            })}
        </div>
        <p className="px-6 py-3 text-xs text-gray-500 border-t border-gray-100">Read from the sprint just now, with the same rule as the Tasks list (FE Team filter). Aligned = in progress and not blocked.</p>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- the page
/** Notes about a failed model call (sign-in expired, no size or grouping written) say nothing the person can act on here, so they are not shown. */
const isUsefulNote = (n: string) => !/Failed to authenticate|OAuth|model could not be used|could not be written/i.test(n);
/** The note about FE team members with no sprint ticket, said briefly. Any other note is shown as it is. */
const tidyNote = (n: string) => {
  const m = n.match(/^(\d+) FE [Tt]eam members? (?:have|has) no ticket in this sprint and (?:are|is) not offered work \((.+)\)\.?$/);
  return m ? `${m[1]} FE team member${m[1] === '1' ? '' : 's'} with no sprint ticket (not offered work): ${m[2]}` : n;
};

export type QuickTab = 'new' | 'attention';

export interface QuickViewProps {
  report: QuickReport | null; status: QuickStatus | null; error: string | null; loading: boolean;
  tab: QuickTab; onTab: (t: QuickTab) => void;
  showRead: boolean; showTeam: boolean;
  flags: QuickFlags; onFlag: (flag: QuickFlag, key: string) => void;
  issues: JiraIssue[]; issuesLoading: boolean;
  onToggleRead: () => void; onToggleTeam: () => void; onRun: () => void; onSetRead: (key: string, read: boolean) => void;
}

/** What the page looks like for a given report and state. No data loading here, so it can be rendered on its own. */
export const QuickAnalysisView: React.FC<QuickViewProps> = ({ report, status, error, loading, tab, onTab, showRead, showTeam, flags, onFlag, issues, issuesLoading, onToggleRead, onToggleTeam, onRun, onSetRead }) => {
  const sched = status?.schedule;
  const unread = report?.newTickets.filter(t => !t.read) ?? [];
  const read = report?.newTickets.filter(t => t.read) ?? [];
  const notes = (report?.notes ?? []).filter(isUsefulNote).map(tidyNote);
  const tabs: { id: QuickTab; label: string; count?: number }[] = [
    { id: 'new', label: '🆕 New Tickets', count: report ? unread.length : undefined },
    { id: 'attention', label: '🎯 Pay Attention', count: issues.length ? filterAttention(attentionRows(issues, todayDay()), defaultTypesIn(issues), []).length : undefined },
  ];

  return (
    <div className="h-full flex flex-col bg-gray-50 overflow-hidden">
      <div className="bg-white border-b border-gray-200 px-4 py-1.5 flex items-center gap-2">
        {tabs.map(t => (
          <button key={t.id} onClick={() => onTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 px-3 py-0.5 text-[13px] font-medium rounded-full border transition-colors ${tab === t.id ? 'bg-blue-600 border-blue-600 text-white shadow-sm' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-100 hover:border-gray-400'}`}>
            {t.label}{t.count !== undefined && <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${tab === t.id ? 'bg-white/25 text-white' : 'bg-gray-200 text-gray-700'}`}>{t.count}</span>}
          </button>
        ))}
        <div className="ml-auto flex flex-row-reverse items-center gap-3 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <button onClick={onToggleTeam} title="Who has which aligned tickets, most aligned first"
              className="px-2.5 py-0.5 rounded-lg text-[13px] font-medium bg-white ring-1 ring-gray-300 text-gray-700 hover:bg-gray-100">👥 FE team</button>
            <button onClick={onRun} disabled={!!status?.running}
              className="px-2.5 py-0.5 rounded-lg text-[13px] font-medium bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed">
              {status?.running ? '⏳ Running…' : '🔄 Run now'}
            </button>
          </div>
          <span className="text-[11px] leading-tight text-gray-500" title={status?.nextRunAt ? `Next run about ${shortTime(status.nextRunAt)}. Set in backend/delivery/config.json, quickAnalysis` : undefined}>
            {status?.running ? '⏳ Running now…'
              : status?.lastRunAt ? `Last run ${clock(status.lastRunAt)}${status.lastDurationMs ? ` (${Math.round(status.lastDurationMs / 1000)}s)` : ''}` : 'Not run yet'}
            {status?.disabled ? ' · automatic runs are off' : sched ? ` · ${sched.weekdaysOnly ? 'M-F ' : ''}${hour(sched.startHour)}-${hour(sched.endHour)} · ${sched.intervalMinutes}m` : ''}
          </span>
        </div>
      </div>

      {(error || status?.lastStatus === 'failed') && (
        <div className="px-4 py-2 text-sm bg-red-50 text-red-800 border-b border-red-200">
          ❌ {error || `The last run failed: ${status?.lastError || 'unknown error'}`}{report ? ' The report below is from the last good run.' : ''}
        </div>
      )}
      {notes.length > 0 && (
        <ul className="text-[15px] font-semibold text-gray-800 bg-white border-b border-gray-200 px-4 py-2.5 list-disc pl-9 space-y-1">{notes.map(n => <li key={n}>{n}</li>)}</ul>
      )}

      <div className="flex-1 overflow-auto p-4">
        {tab === 'new' && loading && !report && <p className="text-sm text-gray-500">Loading…</p>}
        {tab === 'new' && !loading && !report && !error && (
          <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-500">
            <div className="text-3xl mb-2">🔍</div>
            No report yet. It builds by itself during working hours, or press <b>Run now</b> to build the first one.
          </div>
        )}
        {report && tab === 'new' && <NewTickets all={[...unread, ...read]} showRead={showRead} onToggleRead={onToggleRead} onRead={onSetRead} flags={flags} onFlag={onFlag} />}
        {tab === 'attention' && <PayAttention issues={issues} loading={issuesLoading} markOf={k => (flags.important[k] ? 2 : 0) + (flags.myDay[k] ? 1 : 0)} flagButtons={k => <FlagButtons k={k} flags={flags} onFlag={onFlag} />} />}
      </div>
      {showTeam && <TeamModal onClose={onToggleTeam} />}
    </div>
  );
};

/** Quick Analysis: loads the report, follows a run in progress, and handles Run now and the read marks. */
const QuickAnalysis: React.FC<{ active?: boolean; sprintIssues: JiraIssue[]; myIssues: JiraIssue[]; issuesLoading: boolean }> = ({ active = true, sprintIssues, myIssues, issuesLoading }) => {
  const issues = useMemo(() => mergeIssueSources(sprintIssues, myIssues), [sprintIssues, myIssues]);
  const [report, setReport] = useState<QuickReport | null>(null);
  const [status, setStatus] = useState<QuickStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showRead, setShowRead] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const [tab, setTab] = useState<QuickTab>('new');
  const [flags, setFlags] = useState<QuickFlags>({ important: {}, myDay: {} });
  const seen = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await quickApi.report();
      setReport(r.report); setStatus(r.status); seen.current = r.report?.generatedAt ?? null; setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the report'); }
    finally { setLoading(false); }
  }, []);

  const markViewed = useCallback(() => {
    quickApi.viewed().then(s => { setStatus(s); window.dispatchEvent(new Event('quick-changed')); }).catch(() => { /* the bell just keeps its count */ });
  }, []);

  useEffect(() => { load(); }, [load]);

  // the Imp and My Day marks are the Tasks list's own, so they are read from the same place
  useEffect(() => {
    let alive = true;
    const loadFlags = () => Promise.all([jiraApi.getAllImportantFlags(), jiraApi.getAllMyDayFlags()])
      .then(([important, myDay]) => { if (alive) setFlags({ important, myDay }); }).catch(() => { /* the icons just show unmarked */ });
    loadFlags();
    window.addEventListener('focus', loadFlags); // marks changed on the Tasks page show up when you come back
    return () => { alive = false; window.removeEventListener('focus', loadFlags); };
  }, []);

  const toggleFlag = async (flag: QuickFlag, key: string) => {
    const next = !flags[flag][key];
    setFlags(f => ({ ...f, [flag]: { ...f[flag], [key]: next } }));
    try { await (flag === 'important' ? jiraApi.setIssueImportant(key, next) : jiraApi.setIssueMyDay(key, next)); }
    catch { setFlags(f => ({ ...f, [flag]: { ...f[flag], [key]: !next } })); } // not saved: put the icon back
  };

  // opening the page clears the bell
  useEffect(() => { if (active) markViewed(); }, [active, markViewed]);

  // follow the run: quickly while one is going, slowly otherwise; reload the report when a newer one is ready
  const running = status?.running;
  useEffect(() => {
    const tick = async () => {
      try {
        const s = await quickApi.status();
        setStatus(s);
        if (s.generatedAt && s.generatedAt !== seen.current) { await load(); if (active) markViewed(); }
      } catch { /* the backend may be restarting; try again on the next tick */ }
    };
    const t = window.setInterval(tick, running ? 3000 : 60000);
    return () => window.clearInterval(t);
  }, [running, active, load, markViewed]);

  const runNow = async () => {
    try { setStatus(await quickApi.run()); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start a run'); }
  };

  const setRead = async (key: string, read: boolean) => {
    setReport(r => r && ({
      ...r,
      newTickets: r.newTickets.map(t => (t.key === key ? { ...t, read } : t)),
      counts: { ...r.counts, newUnread: r.counts.newUnread + (read ? -1 : 1) },
    }));
    try { await quickApi.markRead(key, read); window.dispatchEvent(new Event('quick-changed')); } catch { /* reloaded below */ }
    load();
  };

  return (
    <QuickAnalysisView report={report} status={status} error={error} loading={loading} tab={tab} onTab={setTab} showRead={showRead} showTeam={showTeam} flags={flags} onFlag={toggleFlag} issues={issues} issuesLoading={issuesLoading}
      onToggleRead={() => setShowRead(s => !s)} onToggleTeam={() => setShowTeam(s => !s)} onRun={runNow} onSetRead={setRead} />
  );
};

export default QuickAnalysis;
