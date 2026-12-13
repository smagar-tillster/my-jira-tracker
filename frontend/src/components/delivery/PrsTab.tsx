import { useState } from 'react';
import { DeliveryMeta } from '../../services/api';
import MergedPrsTab from './MergedPrsTab';
import OpenPrsTab from './OpenPrsTab';
import RepoUpdatesModal from './RepoUpdatesModal';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Merged and open PRs in one place. The dates apply to merged PRs and to Repo updates; open PRs are always what is open now. */
export default function PrsTab({ meta, refreshKey }: { meta: DeliveryMeta; refreshKey: number }) {
  const [state, setState] = useState<'merged' | 'open'>('merged');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [repoOpen, setRepoOpen] = useState(false);
  const shownFrom = from || range?.from || ymd(new Date());
  const shownTo = to || range?.to || shownFrom;
  const custom = !!(from || to);

  return (
    <div className="h-full flex flex-col">
      <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3 flex-wrap">
        <div className="inline-flex rounded-lg overflow-clip ring-1 ring-gray-300 bg-white text-sm" role="group" aria-label="PR state">
          <button onClick={() => setState('merged')} aria-pressed={state === 'merged'} className={`px-3 py-1.5 font-medium ${state === 'merged' ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>Merged</button>
          <button onClick={() => setState('open')} aria-pressed={state === 'open'} className={`px-3 py-1.5 font-medium ${state === 'open' ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>Open <span className={`ml-1 text-xs px-1.5 py-0.5 rounded-full ${state === 'open' ? 'bg-white/25' : 'bg-gray-200'}`}>{meta.counts.openPrs}</span></button>
        </div>
        <label className="flex items-center gap-1 text-sm text-gray-600">From
          <input type="date" value={shownFrom} onChange={e => { setFrom(e.target.value); if (!to) setTo(e.target.value); }} className="px-2 py-1 border border-gray-300 rounded-lg text-sm" />
        </label>
        <label className="flex items-center gap-1 text-sm text-gray-600">To
          <input type="date" value={shownTo} onChange={e => setTo(e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg text-sm" />
        </label>
        {custom && <button onClick={() => { setFrom(''); setTo(''); }} className="px-3 py-1.5 rounded-lg text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">Today</button>}
        {state === 'open' && <span className="text-xs text-gray-500">Dates do not apply to open PRs; they show what is open now.</span>}
        <button onClick={() => setRepoOpen(true)} title="What changed in the kiosk repos in these dates, with an AI summary"
          className="ml-auto px-3 py-1.5 rounded-lg text-sm bg-blue-600 text-white hover:bg-blue-700">🧩 Repo updates</button>
      </div>
      <div className="flex-1 overflow-hidden">
        {state === 'merged' ? <MergedPrsTab meta={meta} refreshKey={refreshKey} from={from} to={to} onRange={setRange} /> : <OpenPrsTab meta={meta} refreshKey={refreshKey} />}
      </div>
      {repoOpen && <RepoUpdatesModal from={shownFrom} to={shownTo} onClose={() => setRepoOpen(false)} />}
    </div>
  );
}
