import React from 'react';
import { orderedStatuses, statusButtonLabel } from '../../utils/taskFilters';
import { useEscape } from './useEscape';
import { Check, Chevron, PANEL, ROW, TRIGGER } from './MenuParts';

const DOTS: Record<string, string> = { 'In Progress': 'bg-amber-500', 'Done': 'bg-green-500', 'To Do': 'bg-gray-400' };

/** One button for the status filter. The popover has a checkbox per status with its count; any number can be ticked. */
const StatusDropdown: React.FC<{
  counts: Record<string, number>; active: readonly string[]; open: boolean;
  onToggleOpen: () => void; onClose: () => void; onToggle: (category: string) => void;
}> = ({ counts, active, open, onToggleOpen, onClose, onToggle }) => {
  useEscape(open, onClose);
  return (
    <div className="relative filter-dropdown">
      <button onClick={onToggleOpen} aria-haspopup="true" aria-expanded={open} title={active.join(', ')} className={TRIGGER(open)}>
        <span className="flex -space-x-1" aria-hidden="true">
          {active.map((c) => <span key={c} className={`w-2.5 h-2.5 rounded-full ring-2 ring-white ${DOTS[c] ?? 'bg-blue-500'}`} />)}
        </span>
        {statusButtonLabel(active)}
        <Chevron open={open} />
      </button>
      {open && (
        <div role="group" aria-label="Status" className={PANEL}>
          {orderedStatuses(counts).map(([cat, count]) => {
            const on = active.includes(cat);
            return (
              <label key={cat} className={ROW(on)}>
                <input type="checkbox" checked={on} onChange={() => onToggle(cat)} className="sr-only peer" />
                <span className={`flex items-center justify-center w-4 h-4 rounded-md border peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300 ${on ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'}`}>
                  {on && <Check className="w-3 h-3" />}
                </span>
                <span className={`w-2 h-2 rounded-full ${DOTS[cat] ?? 'bg-blue-500'}`} aria-hidden="true" />
                <span className="whitespace-nowrap">{cat}</span>
                <span className={`ml-auto pl-4 text-xs tabular-nums ${on ? 'text-blue-600' : 'text-gray-400'}`}>{count}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default StatusDropdown;
