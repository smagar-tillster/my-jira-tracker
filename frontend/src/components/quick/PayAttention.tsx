import React, { Fragment, useMemo, useState } from 'react';
import { jiraIcon } from '../../services/api';
import { JiraIssue } from '../../types';
import { BUCKET_PILL, bucketOf, shortStatus } from '../../utils/statusBuckets';
import { parseLocalDate } from '../../utils/dateUtils';
import { todayDay } from '../../utils/timeline';
import { AttentionColumn, AttentionGroupBy, AttentionLevel, AttentionSort, attentionRows, filterRows, groupRows, isDefaultType, sortRows } from '../../utils/payAttention';
import { BTN, stateClass } from '../../utils/taskFilters';
import { DropdownFilter } from '../tasks/DropdownFilter';
import GroupByMenu from '../tasks/GroupByMenu';
import SearchInput from '../tasks/SearchInput';
import { useOpenDropdown } from '../tasks/useOpenDropdown';

const PILL: Record<AttentionLevel, string> = { off: 'bg-red-100 text-red-800', risk: 'bg-orange-100 text-orange-800' };
const LABEL: Record<AttentionLevel, string> = { off: 'Off track', risk: 'At risk' };
const day = (s?: string | null) => {
  const d = s && s !== 'NA' ? parseLocalDate(s) : null;
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—';
};

const GROUP_BY: { key: AttentionGroupBy; label: string }[] = [{ key: 'client', label: 'Client' }, { key: 'status', label: 'Status' }, { key: 'epic', label: 'Epic' }];

const countBy = (names: string[]): [string, number][] => {
  const m = new Map<string, number>();
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
};

/** Every ticket type in the data that is chosen to start with. */
export const defaultTypesIn = (issues: JiraIssue[]): string[] => [...new Set(issues.map((i) => i.issueType).filter(isDefaultType))];

/** The Off track and At risk tickets of the sprint and mine, grouped by client or status. */
const PayAttention: React.FC<{ issues: JiraIssue[]; loading: boolean; flagButtons: (key: string) => React.ReactNode; markOf: (key: string) => number }> = ({ issues, loading, flagButtons, markOf }) => {
  const [sort, setSort] = useState<AttentionSort>({ column: 'health', dir: 'asc' });   // worst first
  const [groupBy, setGroupBy] = useState<AttentionGroupBy | 'none'>('none');
  const [query, setQuery] = useState('');
  const menu = useOpenDropdown();
  const [typeSearch, setTypeSearch] = useState('');
  const [componentSearch, setComponentSearch] = useState('');
  const [typeChoice, setTypes] = useState<string[] | null>(null);   // null: the default types, whatever the data has
  const [components, setComponents] = useState<string[]>([]);
  const [level, setLevel] = useState<AttentionLevel | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const types = typeChoice ?? defaultTypesIn(issues);
  const all = useMemo(() => attentionRows(issues, todayDay()), [issues]);
  const filtered = filterRows(all, types, components);
  const typeCounts = countBy(all.map((r) => r.issueType));
  const componentCounts = countBy(all.flatMap((r) => r.components ?? []));
  const text = query.trim().toLowerCase();
  const found = text ? filtered.filter((r) => [r.key, r.summary, r.assignee, r.status, r.client].join(' ').toLowerCase().includes(text)) : filtered;
  const shown = sortRows(level ? found.filter((r) => r.level === level) : found, sort, markOf);
  const groups = groupBy === 'none' ? [{ name: '', rows: shown, off: 0, risk: 0 }] : groupRows(shown, groupBy);
  const allClosed = groupBy !== 'none' && groups.length > 0 && groups.every((g) => closed.has(g.name));
  const toggle = (name: string) => setClosed((p) => { const x = new Set(p); if (x.has(name)) x.delete(name); else x.add(name); return x; });

  // first click: A to Z, soonest or worst first (marked first for Mark); again: the other way
  const th = (column: AttentionColumn, label: string, width?: string) => {
    const on = sort.column === column;
    const first = column === 'mark' ? 'desc' : 'asc';
    return (
      <th className={`sticky -top-4 z-20 bg-gray-800 px-2 py-[7px] border-r border-gray-700 last:border-r-0 ${width ?? ''}`} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button onClick={() => setSort({ column, dir: on ? (sort.dir === 'asc' ? 'desc' : 'asc') : first })} className="font-semibold whitespace-nowrap hover:underline">
          {label}<span aria-hidden="true" className={on ? 'ml-0.5' : 'ml-0.5 text-gray-400'}>{on ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
        </button>
      </th>
    );
  };

  if (loading && issues.length === 0) return <p className="text-sm text-gray-500">Reading the tickets…</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="w-72"><SearchInput value={query} onChange={setQuery} placeholder="Search tickets..." /></div>
        <DropdownFilter label="Type" dropKey="type" search={typeSearch} setSearch={setTypeSearch} options={typeCounts.map(([n]) => n)}
          openDropdown={menu.open} onOpen={menu.toggle} countFn={(v) => typeCounts.find(([n]) => n === v)?.[1] ?? 0}
          isSelected={(_, v) => types.includes(v)} onToggle={(_, v) => setTypes(types.includes(v) ? types.filter((t) => t !== v) : [...types, v])} />
        <DropdownFilter label="Component" dropKey="component" search={componentSearch} setSearch={setComponentSearch} options={componentCounts.map(([n]) => n)}
          openDropdown={menu.open} onOpen={menu.toggle} countFn={(v) => componentCounts.find(([n]) => n === v)?.[1] ?? 0}
          isSelected={(_, v) => components.includes(v)} onToggle={(_, v) => setComponents(components.includes(v) ? components.filter((c) => c !== v) : [...components, v])} />
        <GroupByMenu columns={GROUP_BY} value={groupBy === 'none' ? null : groupBy} open={menu.open === 'groupby'} onToggle={() => menu.toggle('groupby')}
          onChoose={(g) => { setGroupBy(g ?? 'none'); setClosed(new Set()); menu.close(); }} />
        {groupBy !== 'none' && (
          <button onClick={() => setClosed(allClosed ? new Set() : new Set(groups.map((g) => g.name)))} className={`${BTN} ${stateClass(false)}`}>{allClosed ? '▼ Expand all' : '▲ Collapse all'}</button>
        )}
        {(['off', 'risk'] as const).map((l) => (
          <button key={l} onClick={() => setLevel(level === l ? null : l)} aria-pressed={level === l}
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${PILL[l]} ${level === l ? 'ring-2 ring-blue-600' : 'ring-1 ring-black/5'}`}>
            {found.filter((r) => r.level === l).length} {LABEL[l].toLowerCase()}
          </button>
        ))}
      </div>

      {shown.length === 0 ? <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-500">Nothing off track or at risk for these filters.</div> : (
        <div className="bg-white rounded-xl ring-1 ring-gray-200 overflow-clip">
          <table className="w-full table-fixed text-[14px] leading-[22px]">
            <thead className="text-left text-[14.4px] font-semibold text-white"><tr>
              {th('mark', 'Mark', 'w-[68px]')}{th('key', 'Ticket')}{th('health', 'Health', 'w-[96px]')}
              {groupBy !== 'status' && th('status', 'Status', 'w-[122px]')}{groupBy !== 'client' && th('client', 'Client', 'w-[96px]')}
              {th('assignee', 'Assignee', 'w-[118px]')}{th('dueDate', 'Due', 'w-[66px]')}{th('releaseDate', 'Release', 'w-[80px]')}
            </tr></thead>
            {groups.map((g) => {
              const open = groupBy === 'none' || !closed.has(g.name);
              return (
                <Fragment key={g.name}>
                  <tbody>
                    {groupBy !== 'none' && (
                      <tr className="border-t border-gray-200 bg-gray-50"><td colSpan={7} className="p-0">
                        <button onClick={() => toggle(g.name)} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-100">
                          <span className={`text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
                          <span className="font-semibold text-gray-900">{g.name}</span>
                          {g.off > 0 && <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${PILL.off}`}>{g.off} off track</span>}
                          {g.risk > 0 && <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${PILL.risk}`}>{g.risk} at risk</span>}
                        </button>
                      </td></tr>
                    )}
                    {open && g.rows.map((r) => (
                    <tr key={r.key} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-2 py-1">{flagButtons(r.key)}</td>
                      <td className="px-2 py-1 truncate" title={`${r.issueType}: ${r.summary}`}>
                        {r.issueTypeIcon && <img src={jiraIcon(r.issueTypeIcon)} alt={r.issueType} className="inline w-4 h-4 mr-1.5 align-text-bottom" />}
                        <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-600 hover:text-blue-800 hover:underline mr-2">{r.key}</a><span className="text-gray-700">{r.summary}</span>
                      </td>
                      <td className="px-2 py-1"><span title={r.why} className={`px-2 py-0.5 rounded-full text-[12.5px] font-medium whitespace-nowrap ${PILL[r.level]}`}>{LABEL[r.level]}</span></td>
                      {groupBy !== 'status' && <td className="px-2 py-1 truncate"><span title={r.status} className={`px-2 py-0.5 rounded-full text-[13px] leading-5 font-medium whitespace-nowrap ${BUCKET_PILL[bucketOf(r)]}`}>{shortStatus(r.status)}</span></td>}
                      {groupBy !== 'client' && <td className="px-2 py-1 truncate text-gray-700" title={r.client ?? ''}>{r.client || '—'}</td>}
                      <td className="px-2 py-1 truncate text-gray-700" title={r.assignee}>{r.assignee || 'Unassigned'}</td>
                      <td className="px-2 py-1 text-gray-700">{day(r.dueDate)}</td>
                      <td className="px-2 py-1 text-gray-700">{day(r.releaseDate)}</td>
                    </tr>
                  ))}
                  </tbody>
                </Fragment>
              );
            })}
          </table>
        </div>
      )}
    </div>
  );
};

export default PayAttention;
