import { useCallback, useEffect, useState } from 'react';
import { tenantsApi, TenantListRow } from '../../services/api';
import TenantDetail from './TenantDetail';

/** Tenants: pick a tenant on the left, see its page on the right. */
export default function TenantsApp() {
  const [rows, setRows] = useState<TenantListRow[] | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ id: '', brand: '' });

  const load = useCallback(async () => {
    try { const list = await tenantsApi.list(); setRows(list); setError(null); setId(prev => prev ?? list[0]?.id ?? null); }
    catch (e: any) { setError(e?.response?.status === 404 ? 'The backend does not have the tenant routes yet. Restart the backend.' : e?.response?.data?.error || e?.message || 'Could not load tenants'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await tenantsApi.create({ id: form.id.trim(), brand: form.brand.trim() }); setForm({ id: '', brand: '' }); setAdding(false); await load(); setId(r.id); setError(null); }
    catch (err: any) { setError(err?.response?.data?.error || err?.message || 'Could not add the tenant'); }
  };

  return (
    <div className="h-full flex bg-gray-100">
      <nav aria-label="Tenants" className="w-64 shrink-0 border-r border-gray-200 bg-white p-3 overflow-auto">
        <div className="flex items-center justify-between px-2 pb-2">
          <h1 className="text-lg font-semibold text-gray-800">🏢 Tenants</h1>
          <button onClick={() => setAdding(a => !a)} className="px-2 py-0.5 rounded text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">＋ Add</button>
        </div>
        {adding && (
          <form onSubmit={create} className="mb-3 p-2 rounded-lg bg-gray-50 space-y-2">
            <input autoFocus value={form.id} onChange={e => setForm({ ...form, id: e.target.value })} placeholder="Tenant ID, like SAMPLE-PA" className="border border-gray-300 rounded px-2 py-1 text-sm w-full" />
            <input value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} placeholder="Brand name" className="border border-gray-300 rounded px-2 py-1 text-sm w-full" />
            <button type="submit" className="px-3 py-1 rounded text-sm bg-blue-600 text-white">Add tenant</button>
          </form>
        )}
        {error && !rows && <div className="px-2 text-sm text-red-700">{error}</div>}
        {rows && rows.length === 0 && <div className="px-2 text-sm text-gray-500">No tenants yet. Use Add to create the first one.</div>}
        <ul className="space-y-1">
          {rows?.map(r => (
            <li key={r.id}>
              <button onClick={() => setId(r.id)} aria-current={r.id === id ? 'page' : undefined}
                className={`w-full text-left px-3 py-2 rounded-lg ${r.id === id ? 'bg-indigo-50 ring-1 ring-indigo-200' : 'hover:bg-gray-50'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-medium ${r.id === id ? 'text-indigo-800' : 'text-gray-800'}`}>{r.id}</span>
                  {r.warnings > 0 && <span className="px-1.5 rounded-full text-xs bg-red-100 text-red-800" title="Needs attention">{r.warnings}</span>}
                </div>
                <div className="text-xs text-gray-500 truncate">{r.brand || 'No brand name'}</div>
                <div className="text-xs text-gray-500 mt-0.5">{r.status}{r.status === 'Onboarding' && r.checklist.total > 0 && ` · ${r.checklist.done}/${r.checklist.total}`}</div>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="flex-1 min-w-0 overflow-auto p-4">
        <div className="max-w-4xl mx-auto">
          {error && rows && <div className="mb-3 px-3 py-2 rounded bg-red-50 text-red-700 text-sm">{error}</div>}
          {id ? <TenantDetail key={id} id={id} onChanged={load} /> : rows && <div className="text-gray-500 text-sm">Pick or add a tenant.</div>}
        </div>
      </main>
    </div>
  );
}
