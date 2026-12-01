import { useCallback, useEffect, useState } from 'react';
import { tenantsApi, TenantListRow, TenantRefreshStatus } from '../../services/api';
import TenantDetail from './TenantDetail';

/** Tenants: pick a tenant on the left, see its page on the right. */
export default function TenantsApp() {
  const [rows, setRows] = useState<TenantListRow[] | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ id: '', brand: '' });
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'All' | 'Onboarding' | 'Live'>('All');
  const [tick, setTick] = useState(0);
  const [spin, setSpin] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const list = await tenantsApi.list(); setRows(list); setError(null); setId(prev => prev ?? list[0]?.id ?? null); }
    catch (e: any) { setError(e?.response?.status === 404 ? 'The backend does not have the tenant routes yet. Restart the backend.' : e?.response?.data?.error || e?.message || 'Could not load tenants'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  /** Syncs the local S3 copy with the AWS CLI (your credentials), scans it for changes, then reloads. */
  const refresh = async () => {
    if (spin) return;
    setSpin(true); setError(null);
    try {
      let st: TenantRefreshStatus = await tenantsApi.startRefresh(true);
      while (st.state === 'running') {
        setProgress(st.phase === 'syncing' ? `Syncing S3 ${st.done ?? 0}/${st.total || '…'}` : 'Scanning changes…');
        await new Promise(r => setTimeout(r, 1500));
        st = await tenantsApi.refreshStatus();
      }
      if (st.state === 'error') setError(`S3 refresh failed: ${st.error}. If your AWS session expired, run aws sso login and try again.`);
      else setProgress(st.baseline ? `First scan done (${st.files} files). Changes show from the next refresh.` : `${st.changes ?? 0} change${st.changes === 1 ? '' : 's'} found`);
    } catch (e: any) { setError(e?.response?.status === 404 ? 'The backend does not have the refresh route yet. Restart the backend.' : e?.response?.data?.error || e?.message || 'Refresh failed'); }
    await load(); setTick(t => t + 1); setSpin(false);
    setTimeout(() => setProgress(null), 8000);
  };
  const shown = rows?.filter(r => (filter === 'All' || (filter === 'Onboarding' ? r.status === 'Onboarding' : r.status === 'In Prod')) && (() => { const n = q.trim().toLowerCase(); return !n || r.id.toLowerCase().includes(n) || (r.brand || '').toLowerCase().includes(n) || r.status.toLowerCase().includes(n); })());

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await tenantsApi.create({ id: form.id.trim(), brand: form.brand.trim() }); setForm({ id: '', brand: '' }); setAdding(false); await load(); setId(r.id); setError(null); }
    catch (err: any) { setError(err?.response?.data?.error || err?.message || 'Could not add the tenant'); }
  };

  return (
    <div className="h-full flex bg-gray-100">
      <nav aria-label="Tenants" className="w-80 shrink-0 border-r border-gray-200 bg-white p-4 overflow-auto">
        <div className="flex items-center justify-between px-2 pb-2">
          <h1 className="text-xl font-semibold text-gray-800">🏢 Tenants</h1>
          <span className="flex gap-1.5">
            <button onClick={refresh} title="Sync from S3 and reload" aria-label="Refresh" className={`px-2.5 py-1 rounded-lg text-base bg-gray-100 text-gray-700 hover:bg-gray-200 ${spin ? 'animate-pulse' : ''}`}>↻</button>
            <button onClick={() => setAdding(a => !a)} className="px-3 py-1 rounded-lg text-base bg-gray-100 text-gray-700 hover:bg-gray-200">＋ Add</button>
          </span>
        </div>
        {progress && <div className="px-1 mb-2 text-sm text-gray-500">{progress}</div>}
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search tenants" aria-label="Search tenants" className="w-full mb-3 border border-gray-300 rounded-lg px-3 py-2 text-base" />
        <div className="flex gap-1.5 mb-3 flex-wrap">
          {(['All', 'Onboarding', 'Live'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={`rounded-full px-3 py-1 text-sm border ${filter === f ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>{f}</button>
          ))}
        </div>
        {adding && (
          <form onSubmit={create} className="mb-3 p-2 rounded-xl bg-gray-50 space-y-2">
            <input autoFocus value={form.id} onChange={e => setForm({ ...form, id: e.target.value })} placeholder="Tenant ID, like SAMPLE-PA" className="border border-gray-300 rounded-lg px-3 py-1.5 text-base w-full" />
            <input value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} placeholder="Brand name" className="border border-gray-300 rounded-lg px-3 py-1.5 text-base w-full" />
            <button type="submit" className="px-4 py-1.5 rounded-lg text-base bg-blue-600 text-white">Add tenant</button>
          </form>
        )}
        {error && !rows && <div className="px-2 text-sm text-red-700">{error}</div>}
        {rows && rows.length === 0 && <div className="px-2 text-base text-gray-500">No tenants yet. Use Add to create the first one.</div>}
        {rows && rows.length > 0 && shown?.length === 0 && <div className="px-2 text-base text-gray-500">No tenant matches.</div>}
        <ul className="space-y-1.5">
          {shown?.map(r => (
            <li key={r.id}>
              <button onClick={() => setId(r.id)} aria-current={r.id === id ? 'page' : undefined}
                className={`w-full text-left px-4 py-2.5 rounded-xl ${r.id === id ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-gray-50'}`}>
                <div className="flex items-center justify-between gap-2" title={`${r.id} · ${r.status}`}>
                  <span className={`text-base font-medium truncate ${r.id === id ? 'text-blue-800' : 'text-gray-800'}`}>{r.brand || r.id}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {r.status === 'Onboarding' && r.checklist.total > 0 && <span className="text-sm text-gray-500">{r.checklist.done}/{r.checklist.total}</span>}
                    {r.warnings > 0 && <span className="px-2 rounded-full text-sm bg-red-100 text-red-800" title="Needs attention">{r.warnings}</span>}
                  </span>
                </div>
                {r.status === 'Onboarding' && r.checklist.total > 0 && <div className="h-1 rounded bg-gray-200 mt-1.5 overflow-hidden"><div className="h-1 bg-blue-600" style={{ width: `${Math.round(r.checklist.done / r.checklist.total * 100)}%` }} /></div>}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="flex-1 min-w-0 overflow-auto p-6">
        <div className="max-w-7xl mx-auto">
          {error && rows && <div className="mb-3 px-4 py-2 rounded-lg bg-red-50 text-red-700 text-base">{error}</div>}
          {id ? <TenantDetail key={id} id={id} onChanged={load} refreshKey={tick} /> : rows && <div className="text-gray-500 text-base">Pick or add a tenant.</div>}
        </div>
      </main>
    </div>
  );
}
