import React, { useEffect, useRef, useState } from 'react';
import SprintTicketsTrend from './trends/SprintTicketsTrend';
import ReportViewer from './apps/ReportViewer';
import { hubApi } from '../services/api';
import { markReportSeen, REPORTS_TAB_KEY } from '../utils/reportSeen';

interface TrendDef { id: string; title: string; blurb: string; render: () => React.ReactNode }

// The reports on offer. A new one is an entry here and a component; the page around it does not change.
const TRENDS: TrendDef[] = [
  { id: 'sprint-tickets', title: 'Ticket trend report', blurb: 'NGK Sprint tickets that passed QA or later, by month, client and type', render: () => <SprintTicketsTrend /> },
];

// Reports that scheduled jobs write as HTML into the reports folder. Only the newest file of each is shown.
const FOLDER_BLURB = 'Latest report from the scheduled job';
const FIXED_FOLDERS = ['defects', 'mytester'];

/** Reports: pick a report on the left, see it on the right. */
const Trends: React.FC<{ active?: boolean }> = ({ active = true }) => {
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  const [folders, setFolders] = useState<TrendDef[]>([]);
  useEffect(() => {
    hubApi.getSources().then(list => {
      const wanted = list.filter(s => s.dynamic || FIXED_FOLDERS.includes(s.id))
        .sort((a, b) => FIXED_FOLDERS.indexOf(b.id) - FIXED_FOLDERS.indexOf(a.id) || a.label.localeCompare(b.label));
      setFolders(wanted.map(s => ({
        id: `job:${s.id}`, title: s.label, blurb: FOLDER_BLURB,
        render: () => <div className="h-[calc(100vh-9rem)] border border-gray-200 rounded-lg overflow-hidden"><ReportViewer key={s.id} source={s.id} title={s.label} latestOnly onShown={f => { if (activeRef.current) markReportSeen(s.id, f.modifiedAt); }} /></div>,
      })));
    }).catch(() => setFolders([]));
  }, []);
  const all = [...TRENDS, ...folders];
  const [id, setId] = useState(TRENDS[0].id);
  // The bell opens a specific report: it leaves the tab id here and fires the event.
  useEffect(() => {
    const go = () => {
      try { const t = sessionStorage.getItem(REPORTS_TAB_KEY); if (t) { setId(t); sessionStorage.removeItem(REPORTS_TAB_KEY); } } catch { /* stays on the current report */ }
    };
    go();
    window.addEventListener('reports-tab', go);
    return () => window.removeEventListener('reports-tab', go);
  }, []);
  const current = all.find(t => t.id === id) || TRENDS[0];
  return (
    <div className="h-full flex bg-gray-100">
      <nav aria-label="Reports" className="w-60 shrink-0 border-r border-gray-200 bg-white p-3 overflow-auto">
        <h1 className="text-lg font-semibold text-gray-800 px-2 pb-2">📈 Reports</h1>
        <ul className="space-y-1">
          {all.map(t => (
            <li key={t.id}>
              <button onClick={() => setId(t.id)} aria-current={t.id === id ? 'page' : undefined}
                className={`w-full text-left px-3 py-2 rounded-lg ${t.id === id ? 'bg-indigo-50 ring-1 ring-indigo-200' : 'hover:bg-gray-50'}`}>
                <div className={`text-sm font-medium ${t.id === id ? 'text-indigo-800' : 'text-gray-800'}`}>{t.title}</div>
                <div className="text-xs text-gray-500 mt-0.5">{t.blurb}</div>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="flex-1 min-w-0 overflow-auto p-4">
        <div className="max-w-6xl mx-auto">{current.render()}</div>
      </main>
    </div>
  );
};

export default Trends;
