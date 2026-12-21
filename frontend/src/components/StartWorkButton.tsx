import { useCallback, useEffect, useSyncExternalStore, useState } from 'react';
import { quickApi, QuickWork } from '../services/api';

// One shared list of the tickets that already have a session in the Claude app, so every button on the page (Quick Analysis and Tasks) agrees.
let started: Record<string, QuickWork> = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => started;

// Tickets whose floating Start work button was dismissed with the x (kept in this browser).
const HIDE_KEY = 'startWorkHidden';
let hidden: Record<string, boolean> = (() => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}'); } catch { return {}; } })();
const hide = (k: string) => { hidden = { ...hidden, [k]: true }; try { localStorage.setItem(HIDE_KEY, JSON.stringify(hidden)); } catch { /* not saved */ } emit(); };
const hiddenSnapshot = () => hidden;

const refresh = async () => {
  try { started = Object.fromEntries((await quickApi.work()).map(w => [w.key, w])); loaded = true; emit(); } catch { /* buttons just show Start work */ }
};

/** The tickets that have a session in the app. Read once, and again when you come back to the window. */
export const useWorkSessions = () => {
  const all = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (!loaded) refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  return all;
};

/**
 * ▶ Start work opens a new Claude Code session in the Claude app with /mydev <ticket> in the composer (the app asks to confirm the folder; press Enter to send).
 * Once the ticket has a session in the app (the app titles it with the key) the button says 💬 Check in Claude and takes you to that session instead.
 */
export default function StartWorkButton({ ticketKey, className = '', floating = false }: { ticketKey: string; className?: string; /** A small pill floating over the row with an x to dismiss it. */ floating?: boolean }) {
  const all = useWorkSessions();
  const dismissed = useSyncExternalStore(subscribe, hiddenSnapshot)[ticketKey];
  const done = !!all[ticketKey];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 5000); return () => window.clearTimeout(t); }, [note]);

  const start = useCallback(async () => {
    setBusy(true); setNote(null);
    try {
      const r = await quickApi.startWork(ticketKey);
      if (r.existing) setNote('Going to the session in the Claude app');
      else { setNote('Opening a new session: confirm the folder, then press Enter'); window.setTimeout(refresh, 20000); }   // once sent, the app has a session for it
      if (r.link) window.location.href = r.link;
    } catch (e) { setNote(e instanceof Error ? e.message : 'Could not start the session'); }
    finally { setBusy(false); }
  }, [ticketKey]);

  if (floating && dismissed) return null;
  const label = busy ? '⏳ Opening…' : done ? '💬 Check in Claude' : '▶ Start work';
  const tip = note || (done ? `Takes you to the session for ${ticketKey} in the Claude app` : `Opens a new Claude session for ${ticketKey} in the app, ready to run /mydev ${ticketKey}`);

  if (floating) {
    return (
      <span className={`inline-flex items-center rounded-full bg-white/95 shadow ring-1 ring-gray-300 text-xs font-medium overflow-hidden ${className}`}>
        <button onClick={start} disabled={busy} title={tip} className={`pl-2.5 pr-1.5 py-0.5 whitespace-nowrap ${done ? 'text-green-800 hover:bg-green-50' : 'text-gray-700 hover:bg-blue-50 hover:text-blue-700'}`}>{note ? note.split(':')[0].slice(0, 40) : label}</button>
        <button onClick={() => hide(ticketKey)} title="Remove this button for this ticket" className="px-1.5 py-0.5 text-gray-400 hover:text-red-600 hover:bg-red-50 border-l border-gray-200">✕</button>
      </span>
    );
  }
  const base = 'px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ring-1 disabled:opacity-60';
  return (
    <span className={`inline-flex flex-col items-start ${className}`}>
      <button onClick={start} disabled={busy} title={tip}
        className={`${base} ${done ? 'bg-green-50 ring-green-300 text-green-800 hover:bg-green-100' : 'bg-white ring-gray-300 text-gray-700 hover:bg-blue-50 hover:text-blue-700'}`}>{label}</button>
      {note && <span className="text-[11px] text-gray-600 max-w-[220px] leading-tight mt-0.5">{note}</span>}
    </span>
  );
}
