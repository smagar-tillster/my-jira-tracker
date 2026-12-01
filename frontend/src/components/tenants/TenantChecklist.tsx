import { useEffect, useState } from 'react';
import { tenantsApi, TenantDetailData } from '../../services/api';

type Props = { id: string; data: TenantDetailData; editing: boolean; reload: () => Promise<void>; onError: (m: string) => void };

const iconBtn = 'px-1.5 text-gray-400 hover:text-gray-700';
const inputCls = 'flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-1 text-base';

/** A title box that saves when you leave it (or press Enter). */
function TitleInput({ value, onSave, className = inputCls }: { value: string; onSave: (v: string) => void; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { const t = v.trim(); if (!t) setV(value); else if (t !== value) onSave(t); };
  return <input value={v} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setV(value); }} className={className} />;
}

/** The tenant's own onboarding checklist, started from the default list. Tick items off; the page's Edit button makes every title editable at once. */
export default function TenantChecklist({ id, data, editing, reload, onError }: Props) {
  const [filter, setFilter] = useState<'remaining' | 'all'>('remaining');
  const [adding, setAdding] = useState<{ kind: 'item' | 'group'; gid?: number; text: string } | null>(null);
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const { progress, checklist } = data;

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await reload(); } catch (e: any) { onError(e?.response?.data?.error || e?.message || 'Could not save'); }
  };
  const toggleOpen = (gid: number) => setOpened(prev => { const n = new Set(prev); if (n.has(gid)) n.delete(gid); else n.add(gid); return n; });
  const showRemaining = filter === 'remaining' && !editing;

  const submitAdd = () => {
    if (!adding || !adding.text.trim()) return setAdding(null);
    const a = adding;
    setAdding(null);
    run(() => (a.kind === 'item' ? tenantsApi.addItem(id, a.gid!, a.text) : tenantsApi.addGroup(id, a.text)));
  };
  const move = (idx: number, dir: -1 | 1) => {
    const ids = checklist.map(g => g.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    run(() => tenantsApi.orderGroups(id, ids));
  };
  const addBox = (placeholder: string) => (
    <input autoFocus value={adding!.text} placeholder={placeholder} onChange={e => setAdding({ ...adding!, text: e.target.value })}
      onKeyDown={e => { if (e.key === 'Enter') submitAdd(); if (e.key === 'Escape') setAdding(null); }} onBlur={submitAdd} className={inputCls} />
  );

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <h3 className="font-semibold text-lg text-gray-900">Onboarding checklist <span className="font-normal text-base text-gray-500">· {progress.done} of {progress.total} done{progress.notApplicable > 0 && ` · ${progress.notApplicable} not applicable`}</span></h3>
        <div className="flex items-center gap-2">
          {editing && <button onClick={() => { if (window.confirm('Replace this checklist with the default list? Ticks and your changes will be lost.')) run(() => tenantsApi.resetChecklist(id)); }} className="px-3 py-1 rounded-lg text-sm bg-white border border-gray-300 text-gray-700 hover:bg-gray-50">Reset from template</button>}
          <div role="group" aria-label="Checklist filter" className="flex border border-gray-300 rounded-lg overflow-hidden text-sm">
            <button aria-pressed={showRemaining} onClick={() => setFilter('remaining')} className={`px-3 py-1 ${showRemaining ? 'bg-blue-50 text-blue-800 font-medium' : 'bg-white text-gray-700'}`}>Remaining ({progress.total - progress.done})</button>
            <button aria-pressed={!showRemaining} onClick={() => setFilter('all')} className={`px-3 py-1 border-l border-gray-300 ${!showRemaining ? 'bg-blue-50 text-blue-800 font-medium' : 'bg-white text-gray-700'}`}>All ({progress.total})</button>
          </div>
        </div>
      </div>

      <div className={`grid gap-2.5 items-start ${editing ? '' : 'md:grid-cols-2'}`}>
      {checklist.map((g, gi) => {
        const live = g.items.filter(i => !i.na);
        const doneCount = live.filter(i => i.done).length;
        const complete = live.length > 0 && doneCount === live.length;
        const open = editing || opened.has(g.id);
        const rows = showRemaining ? g.items.filter(i => !i.done && !i.na) : g.items;
        return (
          <div key={g.id} className={`rounded-xl border ${complete && !editing ? 'border-gray-200' : 'border-blue-200'} bg-white px-3 py-1.5`}>
            <div className="flex items-center gap-1 text-base font-semibold text-gray-800">
              {editing && (
                <span className="flex items-center shrink-0">
                  <button className={iconBtn} title="Delete group" onClick={() => { if (window.confirm(`Delete the group "${g.title}" and its items?`)) run(() => tenantsApi.deleteGroup(id, g.id)); }}>✕</button>
                  <button className={iconBtn} title="Move up" onClick={() => move(gi, -1)}>↑</button>
                  <button className={iconBtn} title="Move down" onClick={() => move(gi, 1)}>↓</button>
                </span>
              )}
              {editing
                ? <TitleInput value={g.title} onSave={t => run(() => tenantsApi.renameGroup(id, g.id, t))} className={`${inputCls} font-semibold`} />
                : <button onClick={() => toggleOpen(g.id)} className="flex items-center gap-1 text-left">
                    <span className="text-gray-400 w-3">{open ? '▾' : '▸'}</span>
                    {complete && <span className="text-green-700">✓</span>}<span>{g.title}</span>
                  </button>}
              {!editing && <span className="ml-auto flex items-center gap-2 shrink-0"><span className="w-14 h-1.5 rounded bg-gray-200 overflow-hidden"><span className="block h-1.5 bg-blue-600" style={{ width: `${live.length ? Math.round(doneCount / live.length * 100) : 0}%` }} /></span><span className={`text-sm font-medium ${complete ? 'text-green-700' : 'text-blue-800'}`}>{doneCount}/{live.length}</span></span>}
            </div>
            {open && (
              <div className="mt-1">
                {rows.length === 0 && !editing && <div className="py-2 text-sm text-gray-500 border-t border-gray-100">{live.length === 0 ? 'Nothing here.' : 'All done.'}</div>}
                {rows.map(i => (
                  <div key={i.id} className="flex items-center gap-2 py-2 border-t border-gray-100 text-base">
                    {editing && <button className={iconBtn} title="Delete" onClick={() => run(() => tenantsApi.deleteItem(id, i.id))}>✕</button>}
                    <button className={`px-1.5 text-sm shrink-0 ${i.na ? 'text-amber-600 hover:text-amber-800' : 'text-gray-400 hover:text-gray-700'}`} title={i.na ? 'Applies again' : 'Not applicable'} onClick={() => run(() => tenantsApi.updateItem(id, i.id, { na: !i.na }))}>{i.na ? '↺' : 'N/A'}</button>
                    {i.na
                      ? <span className="w-5 text-center text-gray-400">–</span>
                      : <input type="checkbox" checked={i.done} onChange={e => run(() => tenantsApi.updateItem(id, i.id, { done: e.target.checked }))} className="w-5 h-5" />}
                    {editing
                      ? <TitleInput value={i.title} onSave={t => run(() => tenantsApi.updateItem(id, i.id, { title: t }))} />
                      : <span className={`flex-1 ${i.na ? 'line-through text-gray-400' : i.done ? 'text-gray-500' : 'text-gray-800'}`}>{i.title}</span>}
                    {i.na && !editing && <span className="px-2.5 py-0.5 rounded-full text-sm bg-gray-100 text-gray-500">Not applicable</span>}
                    {i.added && !i.na && <span className="px-2.5 py-0.5 rounded-full text-sm bg-blue-100 text-blue-800 whitespace-nowrap">Added for this tenant</span>}
                  </div>
                ))}
                {editing && (adding?.kind === 'item' && adding.gid === g.id
                  ? <div className="flex py-2 border-t border-gray-100">{addBox('New item')}</div>
                  : <button onClick={() => setAdding({ kind: 'item', gid: g.id, text: '' })} className="py-2 text-sm text-gray-500 hover:text-gray-800 border-t border-gray-100 w-full text-left">＋ Add item</button>)}
              </div>
            )}
          </div>
        );
      })}
      </div>
      {editing && (adding?.kind === 'group'
        ? <div className="flex mt-4">{addBox('New group')}</div>
        : <button onClick={() => setAdding({ kind: 'group', text: '' })} className="mt-4 text-sm text-gray-500 hover:text-gray-800">＋ Add group</button>)}
    </div>
  );
}
