import React from 'react';
import { BOARD_DATES, BoardDate } from '../../utils/taskFilters';

/** The Board's popover: which date the columns are built on. One choice, blue when selected. */
export const BoardDatePicker: React.FC<{ value: BoardDate; onPick: (d: BoardDate) => void }> = ({ value, onPick }) => (
  <div className="flex gap-0.5 p-0.5 bg-gray-100 rounded-xl">
    {BOARD_DATES.map(d => (
      <button key={d.key} onClick={() => onPick(d.key)} aria-pressed={value === d.key}
        className={`whitespace-nowrap px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${value === d.key ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>{d.label}</button>
    ))}
  </div>
);

/** The Region popover: Manage Regions, which opens the region manager. */
export const RegionOptions: React.FC<{ onManage: () => void }> = ({ onManage }) => (
  <button onClick={onManage} className="w-full text-left whitespace-nowrap px-2 py-1.5 rounded-lg text-sm text-gray-700 hover:bg-gray-100">⚙ Manage Regions</button>
);
