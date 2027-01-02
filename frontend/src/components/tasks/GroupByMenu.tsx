import { useState } from 'react';
import { BTN, stateClass } from '../../utils/taskFilters';

/** The Group By button and its searchable list, used by Tasks and Latest Updates. `value` null is "None". */
function GroupByMenu<K extends string>({ columns, value, label, open, onToggle, onChoose }: {
  columns: { key: K; label: string }[]; value: K | null; label?: string; open: boolean; onToggle: () => void; onChoose: (key: K | null) => void;
}) {
  const [search, setSearch] = useState('');
  const choose = (key: K | null) => { setSearch(''); onChoose(key); };
  return (
    <div className="relative z-40 filter-dropdown">
      <button onClick={onToggle} className={`${BTN} text-left ${stateClass(!!value)}`}>
        Group By{value ? ` (${label ?? columns.find((c) => c.key === value)?.label})` : '...'}
      </button>
      {open && (
        <div className="absolute z-50 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg p-2 min-w-[200px] max-h-[300px] overflow-y-auto">
          <input type="text" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full px-2 py-1 mb-2 border border-gray-300 rounded text-sm" onClick={(e) => e.stopPropagation()} />
          <div className="px-2 py-1 rounded cursor-pointer hover:bg-gray-100 text-sm" onClick={() => choose(null)}>None</div>
          {columns.filter((c) => c.label.toLowerCase().includes(search.toLowerCase())).map((c) => (
            <div key={c.key} className="px-2 py-1 rounded cursor-pointer hover:bg-gray-100 text-sm" onClick={() => choose(c.key)}>{c.label}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export default GroupByMenu;
