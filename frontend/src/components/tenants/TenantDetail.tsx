import { useCallback, useEffect, useState } from 'react';
import { tenantsApi, TenantDetailData, TenantSummary } from '../../services/api';
import TenantChecklist from './TenantChecklist';

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const card = 'bg-white border border-gray-200 rounded-xl px-4 py-3 mb-3';

type FieldDef = { key: keyof TenantSummary; label: string; kind?: 'date'; hint?: string };
// POS, payment and menu source will be read from the prod config once the S3 copy is in; until then they are typed in.
const FIELDS: FieldDef[] = [
  { key: 'brand', label: 'Brand' }, { key: 'uatDate', label: 'UAT date', kind: 'date' }, { key: 'prodDate', label: 'PROD date', kind: 'date' },
  { key: 'pos', label: 'POS', hint: 'prod config later' }, { key: 'payment', label: 'Payment', hint: 'prod config later' }, { key: 'menuSource', label: 'Menu source', hint: 'prod config later' },
  { key: 'kioskModel', label: 'Kiosk model' }, { key: 'loyalty', label: 'Loyalty' }, { key: 'fiscal', label: 'Fiscal' },
];

const Section = ({ title, count, children, defaultOpen = false }: { title: string; count?: string; children: React.ReactNode; defaultOpen?: boolean }) => (
  <details className={card} open={defaultOpen}>
    <summary className="cursor-pointer flex items-center justify-between list-none">
      <span className="font-semibold text-gray-800">{title}{count && <span className="font-normal text-xs text-gray-500"> · {count}</span>}</span>
      <span className="text-gray-400 text-xs">▾</span>
    </summary>
    <div className="mt-2">{children}</div>
  </details>
);

export default function TenantDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [data, setData] = useState<TenantDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<TenantSummary>>({});
  const [note, setNote] = useState('');
  const [link, setLink] = useState({ label: '', url: '' });

  const load = useCallback(async () => {
    try { setData(await tenantsApi.detail(id)); setError(null); } catch (e: any) { setError(e?.response?.data?.error || e?.message || 'Could not load this tenant'); }
  }, [id]);
  useEffect(() => { setData(null); setEditing(false); load(); }, [load]);
  const reload = async () => { await load(); onChanged(); };
  const fail = (m: string) => setError(m);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); await reload(); setError(null); } catch (e: any) { fail(e?.response?.data?.error || e?.message || 'Could not save'); } };

  if (!data) return <div className="text-sm text-gray-500 p-4">{error || 'Loading…'}</div>;
  const t = data.tenant;
  const save = () => run(async () => { await tenantsApi.update(id, draft); setEditing(false); setDraft({}); });
  const val = (k: keyof TenantSummary) => (k in draft ? draft[k] : t[k]) ?? '';

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-xl font-semibold text-gray-800">{t.id}</h2>
      </div>
      {error && <div className="mb-3 px-3 py-2 rounded bg-red-50 text-red-700 text-sm">{error}</div>}

      <div className={card}>
        <div className="flex items-center justify-between mb-2">
          <span className="font-semibold text-gray-800">Summary</span>
          {editing
            ? <span className="flex gap-2"><button onClick={save} className="px-3 py-1 rounded text-sm bg-blue-600 text-white">Save</button><button onClick={() => { setEditing(false); setDraft({}); }} className="px-3 py-1 rounded text-sm bg-gray-100 text-gray-700">Cancel</button></span>
            : <button onClick={() => setEditing(true)} className="px-3 py-1 rounded text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">✎ Edit</button>}
        </div>
        <div className="grid gap-x-4 gap-y-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <div>
            <div className="text-[11px] text-gray-500">Status</div>
            {editing
              ? <select value={String(val('status'))} onChange={e => setDraft({ ...draft, status: e.target.value })} className="border border-gray-300 rounded px-2 py-0.5 text-sm w-full">{data.statuses.map(s => <option key={s}>{s}</option>)}</select>
              : <span className="px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-800">{t.status}</span>}
          </div>
          {FIELDS.map(f => (
            <div key={f.key}>
              <div className="text-[11px] text-gray-500">{f.label}{f.hint && <span className="text-gray-400"> · {f.hint}</span>}</div>
              {editing
                ? <input type={f.kind === 'date' ? 'date' : 'text'} value={String(val(f.key))} onChange={e => setDraft({ ...draft, [f.key]: e.target.value === '' ? null : e.target.value })} className="border border-gray-300 rounded px-2 py-0.5 text-sm w-full" />
                : <div className="text-sm text-gray-800">{t[f.key] || <span className="text-gray-300">–</span>}</div>}
            </div>
          ))}
        </div>
      </div>

      {t.status === 'Onboarding' && (
        <Section title="Onboarding checklist" count={`${data.progress.done} of ${data.progress.total} done`}>
          <TenantChecklist id={id} data={data} reload={reload} onError={fail} />
        </Section>
      )}

      <Section title="Links" count={String(data.links.length)}>
        {data.links.map(l => (
          <div key={l.id} className="flex items-center gap-2 py-1 border-t border-gray-100 first:border-t-0 text-sm">
            <span className="text-xs text-gray-500 w-28 shrink-0">{l.label}</span>
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline truncate flex-1">{l.url}</a>
            <button className="text-gray-400 hover:text-gray-700" title="Remove" onClick={() => run(() => tenantsApi.deleteLink(id, l.id))}>✕</button>
          </div>
        ))}
        <form className="flex gap-2 mt-2" onSubmit={e => { e.preventDefault(); run(async () => { await tenantsApi.addLink(id, link); setLink({ label: '', url: '' }); }); }}>
          <input value={link.label} onChange={e => setLink({ ...link, label: e.target.value })} placeholder="Label (Epic, DEV…)" className="border border-gray-300 rounded px-2 py-1 text-sm w-40" />
          <input value={link.url} onChange={e => setLink({ ...link, url: e.target.value })} placeholder="https://…" className="border border-gray-300 rounded px-2 py-1 text-sm flex-1" />
          <button type="submit" className="px-3 py-1 rounded text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">＋ Add</button>
        </form>
      </Section>

      <div className={`${card} ${data.warnings.length ? 'border-amber-400' : ''}`}>
        <div className="font-semibold text-gray-800 mb-1">⚠ Needs attention{data.warnings.length > 0 && ` (${data.warnings.length})`}</div>
        {data.warnings.length === 0 && <div className="text-sm text-gray-500">Nothing to look at.</div>}
        {data.warnings.map((w, i) => (
          <div key={i} className="flex gap-2 items-baseline py-1 border-t border-gray-100 first:border-t-0 text-sm">
            <span className="px-2 py-0.5 rounded text-xs bg-red-100 text-red-800 whitespace-nowrap">Date passed</span>{w.text}
          </div>
        ))}
        <div className="text-xs text-gray-400 mt-2">S3 drift, offline stores and new stores will appear here once those sources are connected.</div>
      </div>

      <div className={card}>
        <div className="font-semibold text-gray-800 mb-1">Log <span className="font-normal text-xs text-gray-500">· your notes and automatic entries</span></div>
        <form className="flex gap-2 mb-1" onSubmit={e => { e.preventDefault(); if (!note.trim()) return; run(async () => { await tenantsApi.addNote(id, note); setNote(''); }); }}>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note" className="border border-gray-300 rounded px-2 py-1 text-sm flex-1" />
          <button type="submit" className="px-3 py-1 rounded text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">Add</button>
        </form>
        {data.log.map(e => (
          <div key={e.id} className="flex gap-2 items-baseline py-1 border-t border-gray-100 text-sm">
            <span className="text-xs text-gray-500 w-36 shrink-0">{when(e.at)}</span>
            <span className={`px-2 py-0.5 rounded text-xs ${e.kind === 'note' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'}`}>{e.kind === 'note' ? 'Note' : 'Auto'}</span>
            <span className="flex-1 text-gray-800">{e.text}</span>
            {e.kind === 'note' && <button className="text-gray-400 hover:text-gray-700" title="Delete note" onClick={() => run(() => tenantsApi.deleteNote(id, e.id))}>✕</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
