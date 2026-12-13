import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { changesApi, ChangesReport, ChangesStatus, S3TenantChanges } from '../../services/api';
import { Fold, ReleaseChips } from './RepoBuilds';
import { MultiSelect, dayLabel } from './shared';

const CAT_META: Record<string, { label: string; icon: string }> = {
  software: { label: 'Software', icon: '📦' }, menu: { label: 'Menu', icon: '🍔' }, assets: { label: 'Assets', icon: '🖼️' },
  content: { label: 'Content', icon: '📝' }, promos: { label: 'Promos', icon: '🏷️' }, loyalty: { label: 'Loyalty', icon: '🎁' }, config: { label: 'Config', icon: '⚙️' },
};
const TYPE_OPTIONS = [
  { key: 'software', label: 'Software (deploy)' }, { key: 'assets', label: 'Assets' }, { key: 'menu', label: 'Menu' }, { key: 'config', label: 'Config' },
  { key: 'content', label: 'Content' }, { key: 'promos', label: 'Promos' }, { key: 'loyalty', label: 'Loyalty' },
];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const match = (q: string, ...parts: (string | undefined | null)[]) => !q || parts.some(p => (p || '').toLowerCase().includes(q));

export default function ChangesTab({ knownTenants }: { knownTenants: string[] }) {
  const [from, setFrom] = useState(daysAgo(1));
  const [to, setTo] = useState(daysAgo(1));
  const [tenants, setTenants] = useState<string[]>([]);
  const [envs, setEnvs] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [quick, setQuick] = useState('yesterday');
  const [q, setQ] = useState('');
  const [data, setData] = useState<ChangesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<ChangesStatus | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<number | null>(null);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await changesApi.report({ from, to, tenants, envs })); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the changes'); }
    finally { setLoading(false); }
  }, [from, to, tenants, envs]);
  useEffect(() => { load(); }, [load]);

  const finish = useCallback((s: ChangesStatus) => {
    const text = s.state === 'error' ? (s.error || 'Refresh failed')
      : s.baseline ? 'Changes refreshed. The first S3 scan is stored; S3 changes will show from the next refresh.'
      : `Changes refreshed: ${s.changes ?? 0} S3 change${s.changes === 1 ? '' : 's'} found.`;
    const ok = s.state === 'done';
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 8000);
    window.dispatchEvent(new CustomEvent('changes-done', { detail: { ok, text } }));
    load();
  }, [load]);

  const poll = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = window.setInterval(async () => {
      try {
        const s = await changesApi.status();
        setJob(s);
        if (s.state !== 'running') {
          window.clearInterval(timer.current!); timer.current = null;
          if (wasRunning.current) { wasRunning.current = false; finish(s); }
        }
      } catch { /* the backend may be restarting; keep trying */ }
    }, 1500);
  }, [finish]);
  useEffect(() => () => { if (timer.current !== null) window.clearInterval(timer.current); }, []);
  useEffect(() => { changesApi.status().then(s => { setJob(s); if (s.state === 'running') { wasRunning.current = true; poll(); } }).catch(() => {}); }, [poll]);

  const refresh = async () => {
    try { const s = await changesApi.refresh(); setJob(s); wasRunning.current = true; poll(); }
    catch (e) { setJob({ state: 'error', error: e instanceof Error ? e.message : 'Could not start the refresh' }); }
  };

  const toggle = (k: string) => setOpen(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const ql = q.trim().toLowerCase();

  const typeKeys = useMemo(() => TYPE_OPTIONS.filter(t => types.includes(t.label)).map(t => t.key), [types]);
  const s3Tenants = useMemo(() => (data?.s3 || [])
    .map(t => {
      if (!typeKeys.length) return t;
      const groups = Object.fromEntries(Object.entries(t.groups).filter(([k]) => typeKeys.includes(k)));
      return { ...t, groups, count: Object.values(groups).reduce((n, g) => n + g.length, 0) };
    })
    .filter(t => t.count > 0 && match(ql, t.tenant, ...Object.values(t.groups).flat().flatMap(i => [i.summary, i.path, ...i.lines]), ...t.releases.map(r => r.key))), [data, ql, typeKeys]);

  const allKeys = useMemo(() => s3Tenants.map(t => `t:${t.tenant}`), [s3Tenants]);
  const allOpen = allKeys.length > 0 && allKeys.every(k => open.has(k));
  const running = job?.state === 'running';
  const phase = running ? (job?.s3?.phase === 'scanning' ? 'Scanning changes…' : `Syncing S3${job?.s3?.total ? ` ${job.s3.done}/${job.s3.total}` : '…'}`) : '';
  const pickQuick = (v: string) => { setQuick(v); if (v === 'yesterday') { setFrom(daysAgo(1)); setTo(daysAgo(1)); } else if (v === 'today') { setFrom(daysAgo(0)); setTo(daysAgo(0)); } else if (v === 'week') { setFrom(daysAgo(7)); setTo(daysAgo(1)); } };

  const tenantOptions = (data?.tenants?.length ? data.tenants : knownTenants);
  const s3Count = s3Tenants.reduce((n, t) => n + t.count, 0);

  return (
    <div className="h-full flex flex-col">
      <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-1 text-sm text-gray-600">From
          <input type="date" value={from} onChange={e => { setQuick('custom'); setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} className="px-2 py-1 border border-gray-300 rounded-lg text-sm" /></label>
        <label className="flex items-center gap-1 text-sm text-gray-600">To
          <input type="date" value={to} min={from} onChange={e => { setQuick('custom'); setTo(e.target.value); }} className="px-2 py-1 border border-gray-300 rounded-lg text-sm" /></label>
        <div className="relative">
          <select aria-label="Quick dates" value={quick} onChange={e => pickQuick(e.target.value)} className="appearance-none pl-3 pr-8 py-1.5 border border-gray-300 rounded-lg text-sm bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-300">
            <option value="yesterday">Yesterday</option><option value="today">Today</option><option value="week">Last 7 days</option>
            {quick === 'custom' && <option value="custom">Custom dates</option>}
          </select>
          <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-gray-500">▼</span>
        </div>
        <MultiSelect label="Tenant" options={tenantOptions} value={tenants} onChange={setTenants} />
        <MultiSelect label="Env" options={['UAT', 'PROD']} value={envs} onChange={setEnvs} tone="indigo" />
        <MultiSelect label="Type" options={TYPE_OPTIONS.map(t => t.label)} value={types} onChange={setTypes} />
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">🔍</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search tenant, file, change…" aria-label="Search"
            className="w-72 pl-8 pr-7 py-1.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-300" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">✕</button>}
        </div>
        {allKeys.length > 0 && <button onClick={() => setOpen(allOpen ? new Set() : new Set(allKeys))} className="px-3 py-1 rounded-lg text-sm font-medium bg-white ring-1 ring-gray-300 text-gray-700 hover:bg-gray-100 whitespace-nowrap">{allOpen ? '▲ Collapse all' : '▼ Expand all'}</button>}
        <div className="ml-auto flex items-center gap-3">
          {running && <span className="text-sm text-gray-600">⏳ {phase}</span>}
          <button onClick={refresh} disabled={running} title="Syncs the S3 bucket, then records what changed. Can take a few minutes; you get a notice when it is done."
            className="px-3 py-1.5 bg-blue-500 text-white rounded-lg text-sm hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed">↻ Refresh</button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-4">
        {job?.state === 'error' && (
          <div className="px-3 py-2 text-sm bg-red-50 text-red-800 border border-red-200 rounded">
            <b>{job.authError ? 'AWS login problem. ' : 'Refresh failed. '}</b>{job.error}
            {job.authError && <div className="text-xs mt-1 text-red-700">S3 was not synced, so the changes below come from the last good sync.</div>}
          </div>
        )}
        {job?.state === 'done' && (job.s3Errors?.length || 0) > 0 && (
          <details className="px-3 py-2 text-sm bg-amber-50 text-amber-900 border border-amber-200 rounded">
            <summary className="cursor-pointer">Refreshed, but {job.s3Errors?.length} folder(s) could not be updated</summary>
            <ul className="mt-1 text-xs list-disc pl-5">{(job.s3Errors || []).map(e => <li key={e}>{e}</li>)}</ul>
          </details>
        )}
        {error && <div className="px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200 rounded">❌ {error}</div>}

        <div className="text-sm text-gray-500">
          {dayLabel(data?.from || from)}{(data ? data.from !== data.to : from !== to) ? ` – ${dayLabel(data?.to || to)}` : ''} · {s3Count} S3 change{s3Count === 1 ? '' : 's'} in {s3Tenants.length} tenant{s3Tenants.length === 1 ? '' : 's'}
        </div>

        <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">S3 updates (UAT and PROD) by tenant</h3>
            {loading && !data ? <p className="text-sm text-gray-500">Loading…</p>
              : s3Tenants.length === 0 ? <p className="text-sm text-gray-500">No S3 changes in these dates. Changes are found by Refresh; the first refresh only stores a starting point.</p>
              : <div className="space-y-2">{s3Tenants.map((t: S3TenantChanges) => (
                <Fold key={t.tenant} open={open.has(`t:${t.tenant}`)} onToggle={() => toggle(`t:${t.tenant}`)} title={t.tenant}
                  right={<span className="flex items-center gap-1.5">{t.envs.map(e => <span key={e} className={`text-xs px-2 py-0.5 rounded-full font-medium ${e === 'PROD' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{e}</span>)}<span className="text-xs text-gray-500">{t.count} change{t.count === 1 ? '' : 's'}</span></span>}>
                  <div className="space-y-1.5">
                    {(data?.categories || []).filter(c => t.groups[c]?.length).map(c => {
                      const k = `t:${t.tenant}:${c}`; const items = t.groups[c]; const meta = CAT_META[c] || { label: c, icon: '•' };
                      return (
                        <Fold key={c} tone="slate" open={open.has(k)} onToggle={() => toggle(k)} title={<>{meta.icon} {meta.label}</>} right={<span className="text-xs text-gray-500">{items.length}</span>}>
                          <ul className="space-y-1">
                            {items.map(i => (
                              <li key={i.id} className="text-sm text-gray-800">
                                <span className={`text-[11px] px-1.5 py-0.5 rounded mr-1.5 ${i.env === 'PROD' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{i.env}</span>
                                <span className="text-xs text-gray-400 mr-1.5">{dayLabel(i.day)}</span>
                                <span title={i.path}>{i.summary}</span>
                                {i.lines.length > 0 && <ul className="ml-6 mt-0.5 list-disc text-xs text-gray-700">{i.lines.map(l => <li key={l}>{l}</li>)}</ul>}
                              </li>
                            ))}
                          </ul>
                        </Fold>
                      );
                    })}
                  </div>
                  <ReleaseChips releases={t.releases} />
                </Fold>
              ))}</div>}
        </section>
      </div>

      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 pl-4 pr-2 py-1.5 rounded-full shadow-lg text-sm font-medium text-white" style={{ background: toast.ok ? '#16a34a' : '#dc2626' }}>
          <span>{toast.ok ? '✓' : '⚠'} {toast.text}</span>
          <button onClick={() => setToast(null)} aria-label="Dismiss" className="px-2 text-white/80 hover:text-white">✕</button>
        </div>
      )}
    </div>
  );
}
