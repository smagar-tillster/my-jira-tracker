import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deliveryApi, ReleaseEntry, S3SyncState } from '../../services/api';
import { ExpandAllButton, FoldHeader, MultiSelect, SingleSelect, useFolds } from './shared';
import { useRefresh } from './RefreshContext';

const PERIODS: [string, number][] = [['Today', 0], ['Last week', 7], ['2 weeks', 14], ['1 month', 31], ['2 months', 62]];
const GROUP_CLS = { Software: 'bg-blue-100 text-blue-800', Menu: 'bg-green-100 text-green-800', Content: 'bg-purple-100 text-purple-800', Configs: 'bg-amber-100 text-amber-800' } as const;
const ENV_CLS: Record<string, string> = { UAT: 'bg-amber-100 text-amber-800', Prod: 'bg-green-100 text-green-800' };
const GROUPS = Object.keys(GROUP_CLS) as (keyof typeof GROUP_CLS)[];

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const daysBack = (today: string, n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const Ticket = ({ k }: { k: string }) => <a href={`https://tillster.atlassian.net/browse/${k}`} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{k}</a>;
const Pill = ({ cls, children }: { cls: string; children: React.ReactNode }) => <span className={`inline-block text-[11px] font-semibold px-2 rounded-full whitespace-nowrap ${cls}`}>{children}</span>;

/** What the released tickets in view expect on S3 but is not in the local copy. Refresh syncs from the bucket first. */
function S3Sync({ rows, onSynced }: { rows: ReleaseEntry[]; onSynced: () => void }) {
  const [sync, setSync] = useState<S3SyncState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const wasRunning = useRef(false);
  const load = useCallback(async () => {
    try { setSync(await deliveryApi.s3SyncStatus()); } catch { /* next tick */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (sync?.state !== 'running') { if (wasRunning.current) { wasRunning.current = false; onSynced(); } return; }
    wasRunning.current = true;
    const t = window.setTimeout(load, 2000);
    return () => window.clearTimeout(t);
  }, [sync, load, onSynced]);

  const refresh = async () => {
    setFailed(null);
    try { setSync(await deliveryApi.s3Sync()); }
    catch (e: any) { setFailed(e?.response?.data?.error || e?.message || 'Could not start the sync'); }
  };

  const error = failed || sync?.error || (sync && !sync.mirrorExists ? 'There is no local copy of the bucket yet. Press Refresh.' : null);
  const missing = useMemo(() => {
    const seen = new Map<string, ReleaseEntry['s3Missing'][number] & { tenant: string; date: string }>();
    rows.forEach(r => r.s3Missing.forEach(m => { const k = `${r.tenant}|${m.env}|${m.name}`; if (!seen.has(k)) seen.set(k, { ...m, tenant: r.tenant, date: r.date }); }));
    return [...seen.values()];
  }, [rows]);
  const tenants = [...new Set(missing.map(m => m.tenant))];
  const unchecked = rows.filter(r => r.s3Unchecked).length;
  const running = sync?.state === 'running';

  return (
    <details className="bg-white border border-gray-200 rounded-lg mb-4">
      <summary className="flex items-center gap-2 px-3 py-2 cursor-pointer text-sm">
        <b>S3 Sync</b>
        {error ? <Pill cls="bg-red-100 text-red-700">Sync failed</Pill>
          : running ? <span className="text-gray-500">Syncing… {sync.total ? `${sync.done} of ${sync.total} folders` : ''}</span>
          : missing.length ? <Pill cls="bg-red-100 text-red-700">Missing - {missing.length}</Pill>
          : <Pill cls="bg-green-100 text-green-800">All found</Pill>}
        <button onClick={e => { e.preventDefault(); refresh(); }} disabled={running} className="ml-auto px-3 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-50">↻ Refresh</button>
      </summary>
      <div className="px-3 pb-3 text-sm">
        {error ? <div className="px-3 py-2 bg-red-50 text-red-700 border border-red-200 rounded">S3 sync failed: {error}</div> : (
          <>
            <div className="text-xs text-gray-500">
              {sync?.finishedAt ? `Synced ${new Date(sync.finishedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Checked against the local copy; press Refresh to sync first'}
              {' · released tickets in the list below'}{unchecked ? ` · ${unchecked} could not be fully checked` : ''}
            </div>
            {tenants.map(t => (
              <div key={t} className="border-t border-gray-100 mt-2 pt-1.5">
                <b>{t}</b>
                {missing.filter(m => m.tenant === t).map(m => (
                  <div key={`${m.env}${m.name}`} className="mt-1">
                    <Pill cls={ENV_CLS[m.env]}>{m.env}</Pill> {m.name} {m.want ? <>expected <b>{m.want}</b>, S3 has {m.have}</> : <>no change since {day(m.last!)}</>}
                    <span className="text-gray-500"> · {day(m.date)} · <Ticket k={m.ticket} /></span>
                  </div>
                ))}
              </div>
            ))}
            {!missing.length && <div className="mt-1">Everything expected was found.</div>}
          </>
        )}
      </div>
    </details>
  );
}

const NONE = { tenants: [] as string[], envs: [] as string[], types: [] as string[], components: [] as string[], status: [] as string[] };

/** Releases: one compact entry per release, grouped by tenant. */
export default function ReleasesTab({ refreshKey }: { refreshKey: number }) {
  const refresh = useRefresh();
  const [data, setData] = useState<{ today: string; rows: ReleaseEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState('Last week');
  const [f, setF] = useState(NONE);
  const [query, setQuery] = useState('');
  const set = (k: keyof typeof NONE) => (v: string[]) => setF(p => ({ ...p, [k]: v }));

  const load = useCallback(() => {
    deliveryApi.releaseReport()
      .then(d => { setData(d); setError(null); })
      .catch(e => setError(e?.response?.data?.error || e?.message || 'Could not load releases'));
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const all = data?.rows || [];
  const names = useMemo(() => [...new Map(all.flatMap(r => GROUPS.flatMap(g => r.groups[g])).map(c => [c.name.toLowerCase(), c.name])).values()].sort((a, b) => a.localeCompare(b)), [all]);
  const rows = useMemo(() => {
    if (!data) return [];
    const from = daysBack(data.today, PERIODS.find(p => p[0] === period)![1]);
    const q = query.trim().toLowerCase();
    const any = (chosen: string[], has: (v: string) => boolean) => !chosen.length || chosen.some(has);
    return data.rows.filter(r => r.date >= from
      && any(f.tenants, v => r.tenant === v) && any(f.envs, v => r.envs.includes(v))
      && any(f.types, v => r.groups[v as keyof typeof GROUP_CLS].length > 0)
      && any(f.components, v => GROUPS.some(g => r.groups[g].some(c => c.name.toLowerCase() === v.toLowerCase())))
      && any(f.status, v => r.released === (v === 'Released'))
      && (!q || JSON.stringify(r).toLowerCase().includes(q)));
  }, [data, period, f, query]);

  const byTenant = useMemo(() => {
    const by = new Map<string, ReleaseEntry[]>();
    rows.forEach(r => by.set(r.tenant, [...(by.get(r.tenant) || []), r]));
    return [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [rows]);

  const folds = useFolds(byTenant.map(([t]) => t));
  const filtered = period !== 'Last week' || !!query || Object.values(f).some(v => v.length);
  const offTrack = rows.reduce((n, r) => n + r.offTrack, 0);

  return (
    <div className="h-full flex flex-col">
      <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-2 flex-wrap">
        <SingleSelect options={PERIODS.map(p => p[0])} value={period} onChange={setPeriod} />
        <MultiSelect label="Tenant" options={[...new Set(all.map(r => r.tenant))].sort()} value={f.tenants} onChange={set('tenants')} />
        <MultiSelect label="Env" options={['UAT', 'Prod']} value={f.envs} onChange={set('envs')} tone="indigo" />
        <MultiSelect label="Type" options={GROUPS} value={f.types} onChange={set('types')} />
        <MultiSelect label="Component" options={names} value={f.components} onChange={set('components')} />
        <MultiSelect label="Status" options={['Open', 'Released']} value={f.status} onChange={set('status')} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search" className="w-48 px-3 py-1.5 border border-gray-300 rounded-lg text-sm" />
        {filtered && <button onClick={() => { setPeriod('Last week'); setF(NONE); setQuery(''); }} className="px-3 py-1.5 rounded-lg text-sm bg-gray-100 hover:bg-gray-200 text-gray-700">Clear</button>}
        {refresh && <button onClick={refresh.refreshReleases} disabled={refresh.running} title="Re-reads the release tickets from Jira, including their SW Version fields" className="ml-auto px-3 py-1.5 rounded-lg text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-50">↻ Refresh releases</button>}
      </div>
      <div className="flex-1 overflow-auto p-4">
        <div className="max-w-5xl">
          {error && <div className="mb-3 px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200 rounded">❌ {error}</div>}
          {!data && !error && <p className="text-sm text-gray-500">Loading…</p>}
          {data && (
            <>
              <div className="flex items-center gap-2 flex-wrap text-sm font-semibold mb-3" aria-live="polite">
                {rows.length ? `${rows.length} releases · ${byTenant.length} tenants · ${rows.filter(r => r.released).length} released · ${rows.filter(r => r.versionMissing).length} software without a version` : 'No releases for these filters'}
                {offTrack > 0 && <Pill cls="bg-red-100 text-red-700">Off track - {offTrack}</Pill>}
                {rows.length > 0 && <span className="ml-auto"><ExpandAllButton allOpen={folds.allOpen} onClick={folds.toggleAll} /></span>}
              </div>
              <S3Sync rows={rows} onSynced={load} />
              {byTenant.map(([tenant, list]) => (
                <section key={tenant} className="mb-4">
                  <FoldHeader name={tenant} count={list.length} open={folds.isOpen(tenant)} onClick={() => folds.toggle(tenant)} />
                  {folds.isOpen(tenant) && list.map(r => (
                    <div key={`${r.date}${r.what}`} className="grid grid-cols-[52px_66px_minmax(0,1fr)] gap-2 py-1.5 border-t border-gray-200 text-sm">
                      <span className="text-gray-500">{day(r.date)}</span>
                      <span className={r.released ? 'text-green-700' : 'text-amber-700'}>{r.released ? 'Released' : 'Open'}</span>
                      <div className="min-w-0">
                        <div>{r.what} {r.envs.map(e => <span key={e}><Pill cls={ENV_CLS[e]}>{e}</Pill> </span>)}{r.offTrack > 0 && <Pill cls="bg-red-100 text-red-700">Off track - {r.offTrack}</Pill>}</div>
                        {GROUPS.filter(g => r.groups[g].length).map(g => (
                          <div key={g} className="grid grid-cols-[72px_minmax(0,1fr)] gap-1.5 mt-1">
                            <span className={`self-start text-center text-[11px] font-semibold rounded-md ${GROUP_CLS[g]}`}>{g}</span>
                            <div className="flex flex-wrap gap-1">
                              {r.groups[g].map(c => <span key={c.name} title={c.source || 'Release ticket component'} className="text-[11px] px-1.5 rounded-md bg-gray-100">{c.name}{c.version && <b> {c.version}</b>}</span>)}
                              {g === 'Software' && r.versionMissing && <span className="text-[11px] px-1.5 rounded-md bg-gray-100 text-amber-700">Version missing</span>}
                            </div>
                          </div>
                        ))}
                        <details>
                          <summary className="cursor-pointer text-gray-500 text-xs mt-0.5">{r.items.length ? `${r.items.length + r.more} ticket${r.items.length + r.more === 1 ? '' : 's'}` : 'Details'}</summary>
                          <div className="text-gray-500 text-xs">{r.releaseTickets.map(t => <span key={t.key} className="mr-2"><Ticket k={t.key} /> {t.status}</span>)}</div>
                          <ul className="list-disc pl-5 my-1">
                            {r.items.map(i => <li key={i.key}>{i.offTrack && <><Pill cls="bg-red-100 text-red-700">Off track</Pill> </>}<Ticket k={i.key} /> {i.summary}{i.offTrack && <span className="text-gray-500"> · {i.offTrack}</span>}</li>)}
                            {r.more > 0 && <li>+{r.more} more</li>}
                          </ul>
                        </details>
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
