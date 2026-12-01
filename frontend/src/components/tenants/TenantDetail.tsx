import { useCallback, useEffect, useState } from 'react';
import { tenantsApi, TenantDetailData, TenantSummary } from '../../services/api';
import TenantChecklist from './TenantChecklist';

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const panel = 'bg-white border border-gray-200 rounded-2xl px-5 py-4';
const btn = 'px-4 py-1.5 rounded-lg text-base bg-white border border-gray-300 text-gray-700 hover:bg-gray-50';
const input = 'border border-gray-300 rounded-lg px-3 py-1.5 text-base';

// Each group has its own tint, so the summary reads at a glance. Fields typed by the user join one of these groups.
const GROUP_STYLE: Record<string, { tile: string; label: string; dot: string }> = {
  Timeline: { tile: 'bg-white border-gray-200', label: 'text-blue-800', dot: 'bg-blue-600' },
  Integrations: { tile: 'bg-white border-gray-200', label: 'text-teal-800', dot: 'bg-teal-600' },
  Program: { tile: 'bg-violet-50 border-violet-100', label: 'text-violet-800', dot: 'bg-violet-600' },
};
const styleOf = (g: string) => GROUP_STYLE[g] || GROUP_STYLE.Program;

type FieldDef = { key: keyof TenantSummary; label: string; group: string; kind?: 'date' };
// POS, payment and menu source will be read from the prod config once the S3 copy is in; until then they are typed in.
const FACT_KEYS: Partial<Record<keyof TenantSummary, string>> = { pos: 'pos', payment: 'payment', menuSource: 'menuSource', kioskModel: 'kioskModel' };
const FIELDS: FieldDef[] = [
  { key: 'uatDate', label: 'UAT date', group: 'Timeline', kind: 'date' }, { key: 'prodDate', label: 'PROD date', group: 'Timeline', kind: 'date' },
  { key: 'pos', label: 'POS', group: 'Integrations' }, { key: 'payment', label: 'Payment', group: 'Integrations' }, { key: 'menuSource', label: 'Menu source', group: 'Integrations' },
  { key: 'brand', label: 'Brand', group: 'Program' }, { key: 'kioskModel', label: 'Kiosk model', group: 'Program' }, { key: 'loyalty', label: 'Loyalty', group: 'Program' }, { key: 'fiscal', label: 'Fiscal', group: 'Program' },
];

export default function TenantDetail({ id, onChanged, refreshKey = 0 }: { id: string; onChanged: () => void; refreshKey?: number }) {
  const [data, setData] = useState<TenantDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<TenantSummary>>({});
  const [fdraft, setFdraft] = useState<Record<number, { label?: string; value?: string }>>({});
  const [newField, setNewField] = useState<{ label: string; group: string } | null>(null);
  const [note, setNote] = useState('');
  const [link, setLink] = useState({ label: '', url: '' });
  const [addingLink, setAddingLink] = useState(false);

  const load = useCallback(async () => {
    try { setData(await tenantsApi.detail(id)); setError(null); } catch (e: any) { setError(e?.response?.data?.error || e?.message || 'Could not load this tenant'); }
  }, [id]);
  useEffect(() => { setData(null); setEditing(false); setDraft({}); setFdraft({}); }, [id]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const reload = async () => { await load(); onChanged(); };
  const fail = (m: string) => setError(m);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); await reload(); setError(null); } catch (e: any) { fail(e?.response?.data?.error || e?.message || 'Could not save'); } };

  if (!data) return <div className="text-base text-gray-500 p-4">{error || 'Loading…'}</div>;
  const t = data.tenant;
  const val = (k: keyof TenantSummary) => (k in draft ? draft[k] : t[k]) ?? '';
  const fact = (k: keyof TenantSummary) => (FACT_KEYS[k] ? data.facts[FACT_KEYS[k]!] : undefined);
  const pct = data.progress.total ? Math.round((data.progress.done / data.progress.total) * 100) : 0;

  const save = () => run(async () => {
    if (Object.keys(draft).length) await tenantsApi.update(id, draft);
    for (const [fid, d] of Object.entries(fdraft)) await tenantsApi.updateField(id, Number(fid), d);
    setEditing(false); setDraft({}); setFdraft({});
  });
  const cancel = () => { setEditing(false); setDraft({}); setFdraft({}); setNewField(null); };

  const tile = (group: string, label: React.ReactNode, body: React.ReactNode, key?: string | number) => {
    const st = styleOf(group);
    return (
      <div key={key} className={`rounded-xl border px-3.5 py-2 ${st.tile}`}>
        <div className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${st.label}`}><span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />{label}</div>
        {body}
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center gap-4 flex-wrap mb-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <h2 className="text-3xl font-semibold text-gray-900 tracking-tight">{t.id}</h2>
          {editing
            ? <select value={String(val('status'))} onChange={e => setDraft({ ...draft, status: e.target.value })} className={input}>{data.statuses.map(s => <option key={s}>{s}</option>)}</select>
            : <span className="px-3 py-0.5 rounded-full text-sm font-medium bg-indigo-100 text-indigo-800">{t.status}</span>}
          {t.brand && <span className="text-gray-500 text-base truncate">{t.brand}</span>}
        </div>
        {t.status === 'Onboarding' && data.progress.total > 0 && (
          <div className="w-72">
            <div className="flex justify-between text-sm text-gray-500 mb-1"><span>Onboarding checklist</span><span><b className="text-gray-800">{data.progress.done}</b> of {data.progress.total} · {data.progress.total - data.progress.done} left</span></div>
            <div className="h-2 rounded bg-gray-200"><div className="h-2 rounded bg-blue-600" style={{ width: `${pct}%` }} /></div>
          </div>
        )}
        {editing
          ? <span className="flex gap-2"><button onClick={save} className="px-5 py-1.5 rounded-lg text-base bg-blue-600 text-white hover:bg-blue-700">Save</button><button onClick={cancel} className={btn}>Cancel</button></span>
          : <button onClick={() => setEditing(true)} className={btn}>✎ Edit</button>}
      </div>
      {error && <div className="mb-3 px-4 py-2 rounded-lg bg-red-50 text-red-700 text-base">{error}</div>}

      {data.warnings.length === 0
        ? <div className="mb-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-green-900 text-base"><b>✓ Nothing needs attention.</b><span className="text-green-700">Offline and new stores will show here once New Relic is connected.</span></div>
        : <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-base text-amber-900">
            <b>⚠ Needs attention ({data.warnings.length})</b>
            {data.warnings.map((w, i) => <div key={i} className="mt-1">{w.text}</div>)}
          </div>}

      <div className="flex gap-4 items-start flex-wrap lg:flex-nowrap">
        <div className="flex-1 min-w-0 w-full space-y-4">
          <section className={panel}>
            <div className="flex items-center gap-4 mb-3">
              <h3 className="font-semibold text-lg text-gray-900">Summary</h3>
              {data.fieldGroups.map(g => <span key={g} className="inline-flex items-center gap-1.5 text-sm text-gray-600"><span className={`w-2 h-2 rounded-full ${styleOf(g).dot}`} />{g}</span>)}
              {editing && <span className="ml-auto text-sm text-gray-500">Change what you need, then Save.</span>}
            </div>
            <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
              {FIELDS.map(f => tile(f.group, f.label,
                editing
                  ? <input type={f.kind === 'date' ? 'date' : 'text'} value={String(val(f.key))} placeholder={fact(f.key) ? `${fact(f.key)} (from prod)` : 'Not set'} onChange={e => setDraft({ ...draft, [f.key]: e.target.value === '' ? null : e.target.value })} className="block w-full bg-transparent border-0 border-b border-gray-300 focus:border-blue-600 outline-none text-base font-medium py-0.5" />
                  : <div className="text-base font-medium text-gray-900 mt-0.5">{t[f.key] || (fact(f.key) ? <>{fact(f.key)} <span className="text-xs font-normal text-teal-700">from prod</span></> : <span className="text-gray-400 font-normal">Not set</span>)}</div>, f.key))}
              {data.facts.menuVersion && tile('Integrations', 'Menu version', <div className="text-base font-medium text-gray-900 mt-0.5">{data.facts.menuVersion} <span className="text-xs font-normal text-teal-700">from prod</span></div>, 'menuVersion')}
              {data.fields.map(f => {
                const d = fdraft[f.id] || {};
                return tile(f.group,
                  editing
                    ? <input value={d.label ?? f.label} onChange={e => setFdraft({ ...fdraft, [f.id]: { ...d, label: e.target.value } })} className="bg-transparent outline-none border-b border-gray-300 focus:border-blue-600 uppercase tracking-wider text-xs font-semibold w-full" />
                    : f.label,
                  editing
                    ? <div className="flex items-center gap-1">
                        <input value={d.value ?? f.value ?? ''} placeholder="Not set" onChange={e => setFdraft({ ...fdraft, [f.id]: { ...d, value: e.target.value } })} className="block flex-1 min-w-0 bg-transparent border-0 border-b border-gray-300 focus:border-blue-600 outline-none text-base font-medium py-0.5" />
                        <button className="text-gray-400 hover:text-red-600 px-1" title="Remove this field" onClick={() => { if (window.confirm(`Remove the field "${f.label}"?`)) run(() => tenantsApi.deleteField(id, f.id)); }}>✕</button>
                      </div>
                    : <div className="text-base font-medium text-gray-900 mt-0.5">{f.value || <span className="text-gray-400 font-normal">Not set</span>}</div>,
                  `f${f.id}`);
              })}
              {editing && (newField
                ? <form className="rounded-xl border border-dashed border-blue-300 bg-blue-50 px-3.5 py-2 space-y-1.5"
                    onSubmit={e => { e.preventDefault(); const nf = newField; if (!nf.label.trim()) return; setNewField(null); run(() => tenantsApi.addField(id, { label: nf.label, group: nf.group })); }}>
                    <input autoFocus value={newField.label} onChange={e => setNewField({ ...newField, label: e.target.value })} placeholder="Field name" className={`${input} w-full py-1`} />
                    <div className="flex gap-1.5">
                      <select value={newField.group} onChange={e => setNewField({ ...newField, group: e.target.value })} className={`${input} py-1 flex-1`}>{data.fieldGroups.map(g => <option key={g}>{g}</option>)}</select>
                      <button type="submit" className="px-3 rounded-lg bg-blue-600 text-white text-base">Add</button>
                      <button type="button" onClick={() => setNewField(null)} className="px-2 text-gray-500">✕</button>
                    </div>
                  </form>
                : <button onClick={() => setNewField({ label: '', group: 'Program' })} className="rounded-xl border border-dashed border-gray-300 px-3.5 py-2 text-base text-gray-500 hover:text-blue-700 hover:border-blue-400 text-left">＋ Add field</button>)}
            </div>
          </section>

          <section className={`${panel}`}>
            <h3 className="font-semibold text-lg text-gray-900">Stores</h3>
            <p className="text-sm text-gray-500 mt-1">Total, online and offline stores from New Relic, with the offline list. Not connected yet.</p>
          </section>

          {t.status === 'Onboarding' && (
            <section className={panel}>
              <TenantChecklist id={id} data={data} editing={editing} reload={reload} onError={fail} />
            </section>
          )}

          <details className={panel}>
            <summary className="cursor-pointer flex items-center justify-between list-none">
              <h3 className="font-semibold text-lg text-gray-900">Changes</h3>
              <span className="text-gray-400 text-sm">▾</span>
            </summary>
            <div className="mt-3 space-y-2">
              <details className="rounded-xl border border-gray-200 px-4 py-2" open={data.changes.length > 0}>
                <summary className="cursor-pointer flex items-center justify-between list-none text-base font-medium text-gray-800">
                  <span>S3 changes <span className="font-normal text-sm text-gray-500">· {data.changes.length}</span></span><span className="text-gray-400 text-sm">▾</span>
                </summary>
                {data.changes.length === 0 && <p className="text-sm text-gray-500 mt-2">No changes recorded yet. Press ↻ in the tenant list to sync from S3; changes show from the second refresh on.</p>}
                {data.changes.map(c => (
                  <div key={c.id} className="py-2 border-t border-gray-100 first:border-t-0 mt-2 first:mt-2">
                    <div className="flex items-center gap-2 flex-wrap text-base">
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${c.env === 'prod' ? 'bg-red-100 text-red-800' : c.env === 'uat' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>{c.scope === 'config' ? `config ${c.env}` : c.env}</span>
                      <span className="text-gray-900">{c.summary}</span>
                      <span className="text-sm text-gray-500 ml-auto">{when(c.at)}</span>
                    </div>
                    {c.detail?.lines && c.detail.lines.length > 0 && <ul className="mt-1 ml-1 text-sm text-gray-700 list-disc list-inside">{c.detail.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
                  </div>
                ))}
              </details>
              <details className="rounded-xl border border-dashed border-gray-300 px-4 py-2">
                <summary className="cursor-pointer flex items-center justify-between list-none text-base font-medium text-gray-800"><span>Releases</span><span className="text-gray-400 text-sm">▾</span></summary>
                <p className="text-sm text-gray-500 mt-2">Releases and config changes for this tenant, newest first.</p>
                <p className="text-sm text-gray-400 mt-1">Not connected yet.</p>
              </details>
            </div>
          </details>
        </div>

        <div className="w-full lg:w-[340px] shrink-0 space-y-4">
          <section className={panel}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-lg text-gray-900">Links <span className="font-normal text-gray-500 text-base">· {data.links.length}</span></h3>
              <button onClick={() => setAddingLink(a => !a)} className={`${btn} py-1`}>＋ Add link</button>
            </div>
            {data.links.length === 0 && !addingLink && <p className="mt-2 text-base text-gray-500">No links yet. Add Jira, Confluence or S3 links.</p>}
            {data.links.map(l => (
              <div key={l.id} className="flex items-center gap-2 py-2 border-t border-gray-100 first:border-t-0 text-base">
                <span className="text-sm text-gray-500 w-20 shrink-0 truncate" title={l.label}>{l.label}</span>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline truncate flex-1" title={l.url}>{l.url}</a>
                <button className="text-gray-400 hover:text-gray-700" title="Remove" onClick={() => run(() => tenantsApi.deleteLink(id, l.id))}>✕</button>
              </div>
            ))}
            {addingLink && (
              <form className="mt-2 space-y-2" onSubmit={e => { e.preventDefault(); run(async () => { await tenantsApi.addLink(id, link); setLink({ label: '', url: '' }); setAddingLink(false); }); }}>
                <input autoFocus value={link.label} onChange={e => setLink({ ...link, label: e.target.value })} placeholder="Label (Epic, DEV…)" className={`${input} w-full`} />
                <input value={link.url} onChange={e => setLink({ ...link, url: e.target.value })} placeholder="https://…" className={`${input} w-full`} />
                <button type="submit" className="px-4 py-1.5 rounded-lg text-base bg-blue-600 text-white">Add</button>
              </form>
            )}
          </section>

          <section className={panel}>
            <h3 className="font-semibold text-lg text-gray-900">Log</h3>
            <p className="text-sm text-gray-500 mb-3">Your notes and automatic entries</p>
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (!note.trim()) return; run(async () => { await tenantsApi.addNote(id, note); setNote(''); }); }}>
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note" className={`${input} flex-1 min-w-0`} />
              <button type="submit" className="px-4 py-1.5 rounded-lg text-base bg-blue-600 text-white hover:bg-blue-700">Add</button>
            </form>
            {data.log.map(e => (
              <div key={e.id} className="mt-3 pt-3 border-t border-gray-100 flex gap-2.5 items-start">
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${e.kind === 'note' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'}`}>{e.kind === 'note' ? 'Note' : 'Auto'}</span>
                <div className="min-w-0 flex-1"><div className="text-base text-gray-900 break-words">{e.text}</div><div className="text-sm text-gray-500 mt-0.5">{when(e.at)}</div></div>
                {e.kind === 'note' && <button className="text-gray-400 hover:text-gray-700" title="Delete note" onClick={() => run(() => tenantsApi.deleteNote(id, e.id))}>✕</button>}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
