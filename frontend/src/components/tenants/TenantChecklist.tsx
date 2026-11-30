import { useState } from 'react';
import { tenantsApi, TenantDetailData } from '../../services/api';

type Props = { id: string; data: TenantDetailData; reload: () => Promise<void>; onError: (m: string) => void };

const iconBtn = 'px-1 text-gray-400 hover:text-gray-700';

/** The tenant's own onboarding checklist, started from the default list. Tick items off; turn on Editing to rename, add, remove or reorder. */
export default function TenantChecklist({ id, data, reload, onError }: Props) {
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<{ kind: 'item' | 'group'; id: number; text: string } | null>(null);
  const [adding, setAdding] = useState<{ kind: 'item' | 'group'; gid?: number; text: string } | null>(null);
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const { progress, checklist } = data;

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await reload(); } catch (e: any) { onError(e?.response?.data?.error || e?.message || 'Could not save'); }
  };
  const toggleClosed = (gid: number) => setClosed(prev => { const n = new Set(prev); if (n.has(gid)) n.delete(gid); else n.add(gid); return n; });
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const today = new Date().toISOString().slice(0, 10);

  const submitRename = () => {
    if (!renaming || !renaming.text.trim()) return setRenaming(null);
    const r = renaming;
    setRenaming(null);
    run(() => (r.kind === 'item' ? tenantsApi.updateItem(id, r.id, { title: r.text }) : tenantsApi.renameGroup(id, r.id, r.text)));
  };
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

  const textInput = (value: string, onChange: (v: string) => void, onSubmit: () => void, onCancel: () => void, placeholder = '') => (
    <input autoFocus value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') onSubmit(); if (e.key === 'Escape') onCancel(); }}
      onBlur={onSubmit} className="flex-1 border border-gray-300 rounded px-2 py-0.5 text-sm" />
  );

  return (
    <div>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs text-gray-500">{progress.done} of {progress.total} done{progress.notApplicable > 0 && ` · ${progress.notApplicable} not applicable`}</span>
        <div className="flex gap-2">
          <button onClick={() => setEditing(e => !e)} className={`px-3 py-1 rounded text-sm ${editing ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>✎ {editing ? 'Editing' : 'Edit'}</button>
          {editing && (
            <button onClick={() => { if (window.confirm('Replace this checklist with the default list? Ticks, notes of progress and your changes will be lost.')) run(() => tenantsApi.resetChecklist(id)); }}
              className="px-3 py-1 rounded text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">Reset from template</button>
          )}
        </div>
      </div>
      <div className="h-1.5 rounded bg-gray-100 my-2"><div className="h-1.5 rounded bg-green-500" style={{ width: `${pct}%` }} /></div>

      {checklist.map((g, gi) => {
        const live = g.items.filter(i => !i.na);
        const open = !closed.has(g.id);
        return (
          <div key={g.id} className="mt-3">
            <div className="flex items-center justify-between text-sm font-semibold text-gray-800">
              <button onClick={() => toggleClosed(g.id)} className="flex items-center gap-1 text-left">
                <span className="text-gray-400 w-3">{open ? '▾' : '▸'}</span>
                {renaming?.kind === 'group' && renaming.id === g.id
                  ? textInput(renaming.text, text => setRenaming({ ...renaming, text }), submitRename, () => setRenaming(null))
                  : <span>{g.title}</span>}
                <span className="text-xs font-normal text-gray-500 ml-1">{live.filter(i => i.done).length} of {live.length}</span>
              </button>
              {editing && (
                <span className="text-sm">
                  <button className={iconBtn} title="Move up" onClick={() => move(gi, -1)}>↑</button>
                  <button className={iconBtn} title="Move down" onClick={() => move(gi, 1)}>↓</button>
                  <button className={iconBtn} title="Rename group" onClick={() => setRenaming({ kind: 'group', id: g.id, text: g.title })}>✎</button>
                  <button className={iconBtn} title="Delete group" onClick={() => { if (window.confirm(`Delete the group "${g.title}" and its items?`)) run(() => tenantsApi.deleteGroup(id, g.id)); }}>✕</button>
                </span>
              )}
            </div>
            {open && (
              <div>
                {g.items.map(i => {
                  const overdue = !i.done && !i.na && i.due && i.due < today;
                  return (
                    <div key={i.id} className="flex items-center gap-2 py-1 border-t border-gray-100 text-sm">
                      {i.na
                        ? <span className="w-4 text-center text-gray-400">–</span>
                        : <input type="checkbox" checked={i.done} onChange={e => run(() => tenantsApi.updateItem(id, i.id, { done: e.target.checked }))} className="w-4 h-4" />}
                      {renaming?.kind === 'item' && renaming.id === i.id
                        ? textInput(renaming.text, text => setRenaming({ ...renaming, text }), submitRename, () => setRenaming(null))
                        : <span className={`flex-1 ${i.na ? 'line-through text-gray-400' : i.done ? 'text-gray-500' : 'text-gray-800'}`}>{i.title}</span>}
                      {i.na && <span className="px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-500">Not applicable</span>}
                      {i.added && !i.na && <span className="px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-800">Added for this tenant</span>}
                      {overdue && <span className="px-2 py-0.5 rounded text-xs bg-red-100 text-red-800">due {i.due}, passed</span>}
                      {!overdue && i.due && !i.na && <span className="text-xs text-gray-500">{i.due}</span>}
                      {editing && (
                        <span className="flex items-center gap-1 text-sm">
                          <input type="date" value={i.due || ''} onChange={e => run(() => tenantsApi.updateItem(id, i.id, { due: e.target.value || null }))} className="border border-gray-200 rounded px-1 text-xs" title="Due date" />
                          <button className={iconBtn} title={i.na ? 'Applies again' : 'Not applicable'} onClick={() => run(() => tenantsApi.updateItem(id, i.id, { na: !i.na }))}>{i.na ? '↺' : '⊘'}</button>
                          <button className={iconBtn} title="Rename" onClick={() => setRenaming({ kind: 'item', id: i.id, text: i.title })}>✎</button>
                          <button className={iconBtn} title="Delete" onClick={() => run(() => tenantsApi.deleteItem(id, i.id))}>✕</button>
                        </span>
                      )}
                    </div>
                  );
                })}
                {editing && (adding?.kind === 'item' && adding.gid === g.id
                  ? <div className="flex py-1 border-t border-gray-100">{textInput(adding.text, text => setAdding({ ...adding, text }), submitAdd, () => setAdding(null), 'New item')}</div>
                  : <button onClick={() => setAdding({ kind: 'item', gid: g.id, text: '' })} className="py-1 text-xs text-gray-500 hover:text-gray-800 border-t border-gray-100 w-full text-left">＋ Add item</button>)}
              </div>
            )}
          </div>
        );
      })}
      {editing && (adding?.kind === 'group'
        ? <div className="flex mt-3">{textInput(adding.text, text => setAdding({ ...adding, text }), submitAdd, () => setAdding(null), 'New group')}</div>
        : <button onClick={() => setAdding({ kind: 'group', text: '' })} className="mt-3 text-xs text-gray-500 hover:text-gray-800">＋ Add group</button>)}
    </div>
  );
}
