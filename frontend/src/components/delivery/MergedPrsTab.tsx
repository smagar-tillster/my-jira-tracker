import { useCallback, useEffect, useState } from 'react';
import { deliveryApi, DeliveryMeta, DeliveryPr } from '../../services/api';
import PrTable from './PrTable';

/** Merged PRs: stored by merge date (every report run adds the PRs merged since the previous run). Default today; pick From/To to look back. */
export default function MergedPrsTab({ refreshKey, from, to, onRange }: { meta: DeliveryMeta; refreshKey: number; from: string; to: string; onRange: (r: { from: string; to: string }) => void }) {
  const [rows, setRows] = useState<DeliveryPr[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [reveal, setReveal] = useState(0);

  const load = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    deliveryApi.prs({ from, to })
      .then(r => { if (!cancelled) { setRows(r.rows); onRange({ from: r.from, to: r.to }); setError(null); } })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load PRs'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, refreshKey, tick, onRange]);

  const pending = rows.filter(r => r.aiRecommended).length;

  return (
    <div className="h-full flex flex-col">
      {pending > 0 && (
        <div className="px-4 pt-3"><button onClick={() => setReveal(n => n + 1)} title="Open the PR" className="text-xs bg-amber-50 text-amber-800 border border-amber-200 rounded px-2 py-1 hover:bg-amber-100">{pending} complex PR{pending === 1 ? '' : 's'}: analysis recommended</button></div>
      )}
      <div className="flex-1 overflow-auto p-4">
        {error && <div className="mb-3 px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200 rounded">❌ {error}</div>}
        {loading && rows.length === 0 ? <p className="text-sm text-gray-500">Loading…</p>
          : <PrTable rows={rows} empty="No PRs merged in these dates." onChanged={load} revealComplex={reveal} />}
      </div>
    </div>
  );
}
