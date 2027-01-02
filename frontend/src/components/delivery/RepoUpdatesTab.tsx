import { useCallback, useEffect, useMemo, useState } from 'react';
import { deliveryApi, RepoUpdate } from '../../services/api';
import { ExpandAllButton, FoldHeader, Modal, MultiSelect, SingleSelect, useFolds } from './shared';
import { useRefresh } from './RefreshContext';
import PrTable from './PrTable';
import RepoUpdatesModal from './RepoUpdatesModal';

const PERIODS: [string, number][] = [['Today', 0], ['Last week', 7], ['2 weeks', 14], ['1 month', 31], ['2 months', 62]];
const STATUS_CLS = { Merged: 'bg-purple-100 text-purple-800', Open: 'bg-green-100 text-green-800', Draft: 'bg-gray-100 text-gray-600' };
const NO_CLIENT = 'No client set';

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const daysBack = (today: string, n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** Repo updates: one compact line per PR, grouped by repo or client, with the build each merged one shipped in. */
export default function RepoUpdatesTab({ refreshKey }: { refreshKey: number }) {
  const refresh = useRefresh();
  const [data, setData] = useState<{ today: string; fetchedAt: string; rows: RepoUpdate[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState('Last week');
  const [tenants, setTenants] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const [groupBy, setGroupBy] = useState('Repo');
  const [query, setQuery] = useState('');
  const [details, setDetails] = useState<RepoUpdate | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const load = useCallback(() => {
    deliveryApi.repoUpdates()
      .then(d => { setData(d); setError(null); })
      .catch(e => setError(e?.response?.data?.error || e?.message || 'Could not load the repo updates'));
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const from = data ? daysBack(data.today, PERIODS.find(p => p[0] === period)![1]) : '';
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows || []).filter(r => r.date >= from
      && (!tenants.length || r.tenants.some(t => tenants.includes(t)))
      && (!status.length || status.includes(r.status))
      && (!q || `${r.id} ${r.title} ${r.tickets} ${r.tenants} ${typeof r.build === 'object' ? r.build.tag : ''}`.toLowerCase().includes(q)));
  }, [data, from, tenants, status, query]);

  const groups = useMemo(() => {
    const by = new Map<string, RepoUpdate[]>();
    rows.forEach(r => {
      const names = groupBy === 'Repo' ? [r.repo] : r.tenants.filter(t => !tenants.length || tenants.includes(t));
      (names.length ? names : [NO_CLIENT]).forEach(g => by.set(g, [...(by.get(g) || []), r]));
    });
    return [...by.entries()].sort((a, b) => Number(a[0] === NO_CLIENT) - Number(b[0] === NO_CLIENT) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [rows, groupBy, tenants]);

  const folds = useFolds(groups.map(([g]) => g));
  const count = (s: string) => rows.filter(r => r.status === s).length;
  const filtered = period !== 'Last week' || tenants.length > 0 || status.length > 0 || !!query;

  return (
    <div className="h-full flex flex-col">
      <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-2 flex-wrap">
        <SingleSelect options={PERIODS.map(p => p[0])} value={period} onChange={setPeriod} />
        <MultiSelect label="Tenant" options={[...new Set((data?.rows || []).flatMap(r => r.tenants))].sort()} value={tenants} onChange={setTenants} />
        <MultiSelect label="Status" options={['Open', 'Draft', 'Merged']} value={status} onChange={setStatus} />
        <SingleSelect label="Group by" options={['Repo', 'Client']} value={groupBy} onChange={v => { setGroupBy(v); folds.reset(); }} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search" className="w-48 px-3 py-1.5 border border-gray-300 rounded-lg text-sm" />
        {filtered && <button onClick={() => { setPeriod('Last week'); setTenants([]); setStatus([]); setQuery(''); }} className="px-3 py-1.5 rounded-lg text-sm bg-gray-100 hover:bg-gray-200 text-gray-700">Clear</button>}
        <div className="ml-auto flex items-center gap-2">
          {refresh && <button onClick={refresh.fetchPrs} disabled={refresh.running} className="px-3 py-1.5 rounded-lg text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-50">↻ Fetch PRs</button>}
          <button onClick={() => setSummaryOpen(true)} disabled={!data} className="px-3 py-1.5 rounded-lg text-sm bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">✨ Summary</button>
        </div>
      </div>
      <div className="flex-1 overflow-auto p-4">
        <div className="max-w-5xl">
          {error && <div className="mb-3 px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200 rounded">❌ {error}</div>}
          {!data && !error && <p className="text-sm text-gray-500">Loading…</p>}
          {data && (
            <>
              <div className="flex items-center gap-2 flex-wrap text-sm font-semibold mb-3" aria-live="polite">
                {rows.length ? `${rows.length} PRs · ${new Set(rows.map(r => r.repo)).size} repos · ${count('Merged')} merged · ${count('Open')} open · ${count('Draft')} draft · ${rows.filter(r => r.build === 'pending').length} merged not in a build` : 'No PRs for these filters'}
                {rows.length > 0 && <span className="ml-auto"><ExpandAllButton allOpen={folds.allOpen} onClick={folds.toggleAll} /></span>}
              </div>
              {groups.map(([group, list]) => (
                <section key={group} className="mb-4">
                  <FoldHeader name={group} count={list.length} open={folds.isOpen(group)} onClick={() => folds.toggle(group)} />
                  {folds.isOpen(group) && list.map(r => (
                    <div key={r.id} className="grid grid-cols-[52px_66px_minmax(0,1fr)] gap-2 py-1.5 border-t border-gray-200 text-sm">
                      <span className="text-gray-500">{day(r.date)}</span>
                      <span><span className={`text-[11px] font-semibold px-2 rounded-full ${STATUS_CLS[r.status]}`}>{r.status}</span></span>
                      <div className="min-w-0">
                        {r.title}
                        <span className="text-gray-500">
                          {' · '}<a href={r.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{groupBy === 'Repo' ? `#${r.number}` : r.id}</a>
                          {r.tickets.map(k => <span key={k}> · <a href={`https://tillster.atlassian.net/browse/${k}`} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{k}</a></span>)}
                          {groupBy === 'Repo' && r.tenants.length > 0 && ` · ${r.tenants.join(', ')}`}
                        </span>
                        {r.full && <button onClick={() => setDetails(r)} className="ml-2 text-xs text-blue-600 hover:underline">{r.status === 'Merged' ? 'Details' : 'Details & review'}</button>}
                        {r.build && (
                          <div className="mt-0.5">
                            {typeof r.build === 'object'
                              ? <span className="inline-block text-[11px] font-semibold px-1.5 rounded-md bg-blue-100 text-blue-800 border border-blue-300">Build <b>{r.build.tag}</b> · <code>{r.build.sha}</code> · {day(r.build.date)}</span>
                              : <span className={`inline-block text-[11px] px-1.5 rounded-md bg-gray-100 ${r.build === 'pending' ? 'text-amber-700' : 'text-gray-500'}`}>{r.build === 'pending' ? 'Not in a build yet' : 'Build unknown'}</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
      {details?.full && (
        <Modal title={details.id} subtitle={details.title} onClose={() => setDetails(null)}>
          <PrTable rows={[details.full]} open={details.status !== 'Merged'} empty="" onChanged={load} />
        </Modal>
      )}
      {summaryOpen && data && <RepoUpdatesModal from={from} to={data.today} onClose={() => setSummaryOpen(false)} />}
    </div>
  );
}
