import React from 'react';
import { BTN, stateClass } from '../../utils/taskFilters';
import FilterIcon from './FilterIcon';

/** A filter button with a searchable check list, used by Tasks and Latest Updates. Give it the open one of the page's drop downs. */
export interface DropdownFilterProps {
  label: string;
  dropKey: string;
  search?: string;
  setSearch?: (v: string) => void;
  options: string[];
  openDropdown: string | null;
  onOpen: (key: string) => void;
  isSelected: (dropdown: string, value: string) => boolean;
  onToggle: (dropdown: string, value: string) => void;
  countFn: (value: string) => number;
}

export const DropdownFilter: React.FC<DropdownFilterProps> = ({
  label, dropKey, search, setSearch, options, openDropdown, onOpen, isSelected, onToggle, countFn,
}) => {
  const activeCount = options.filter(o => isSelected(dropKey, o)).length;
  const filtered = options.filter(o => o.toLowerCase().includes((search ?? '').toLowerCase()))
    .sort((a, b) => countFn(b) - countFn(a));

  return (
    <div className="relative z-40 filter-dropdown">
      <button onClick={() => onOpen(dropKey)}
        className={`${BTN} inline-flex items-center gap-1.5 text-left ${stateClass(activeCount > 0)}`}>
        <FilterIcon />{label}{activeCount > 0 ? ` (${activeCount})` : '...'}
      </button>
      {openDropdown === dropKey && (
        <div className="absolute z-50 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg p-2 min-w-[200px] max-h-[300px] overflow-y-auto">
          {setSearch && (
            <input type="text" placeholder="Search..." value={search ?? ''} onChange={e => setSearch(e.target.value)}
              className="w-full px-2 py-1 mb-2 border border-gray-300 rounded text-sm" onClick={e => e.stopPropagation()} />
          )}
          {filtered.map(opt => (
            <label key={opt} className="flex items-center justify-between gap-2 px-2 py-1 rounded cursor-pointer hover:bg-gray-100">
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={isSelected(dropKey, opt)} onChange={() => onToggle(dropKey, opt)} className="w-4 h-4" />
                <span className="text-sm">{opt}</span>
              </div>
              <span className="text-xs text-gray-500">({countFn(opt)})</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};
