import { useEffect, useState } from 'react';
import ReportViewer from './ReportViewer';
import { hubApi, HubSource } from '../../services/api';

/** One tab per report folder that scheduled jobs write into. New folders show up here without code changes. */
export default function JobReportsApp() {
  const [sources, setSources] = useState<HubSource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>(null);

  useEffect(() => {
    hubApi.getSources()
      .then(list => {
        const dyn = list.filter(s => s.dynamic);
        setSources(dyn);
        setTab(prev => (prev && dyn.some(s => s.id === prev) ? prev : dyn[0]?.id ?? null));
      })
      .catch(err => setError(err?.response?.data?.error || err?.message || 'Failed to load report folders'));
  }, []);

  if (error) return <div className="p-8 text-center text-sm text-gray-500">{error}</div>;
  if (!sources) return <div className="p-8 text-center text-sm text-gray-400">Loading…</div>;
  if (sources.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-md text-center text-gray-500">
          <div className="text-4xl mb-3">📄</div>
          <p className="font-medium text-gray-700">No report folders yet</p>
          <p className="text-sm mt-2">Create a folder under the reports directory and have a job write .html files into it.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="flex gap-1 px-4 pt-2 border-b border-gray-200 bg-white overflow-x-auto">
        {sources.map(s => (
          <button key={s.id} onClick={() => setTab(s.id)}
            className={`px-3 py-1.5 text-sm whitespace-nowrap rounded-t border-b-2 ${tab === s.id ? 'border-blue-600 text-blue-700 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="flex-1 relative">
        {sources.map(s => (
          <div key={s.id} className="absolute inset-0" style={tab !== s.id ? { display: 'none' } : undefined}>
            {tab === s.id && <ReportViewer source={s.id} title={s.label} />}
          </div>
        ))}
      </div>
    </div>
  );
}
