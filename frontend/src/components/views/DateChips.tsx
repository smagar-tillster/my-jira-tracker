import React from 'react';
import { BUCKET_PILL } from '../../utils/statusBuckets';
import { ChipTone } from '../../utils/dueBoard';

// Chip colors: the same buckets as the status pills in the list (Aligned orange, Blocked gray, Done green), and red when late
export const CHIP: Record<ChipTone, string> = {
  overdue: 'bg-red-100 text-red-800 ring-1 ring-red-300',
  done: BUCKET_PILL.done,
  blocked: BUCKET_PILL.blocked,
  aligned: BUCKET_PILL.aligned,
};
const LEGEND: { tone: ChipTone; label: string; hint: string }[] = [
  { tone: 'aligned', label: 'Aligned', hint: 'In progress and not blocked (To Do, Backlog, In Development, Code Review, ...)' },
  { tone: 'blocked', label: 'Blocked', hint: 'Status Blocked or Waiting (for Client, for Clarification)' },
  { tone: 'done', label: 'Done', hint: 'Ready for QA and everything after it' },
  { tone: 'overdue', label: 'Overdue', hint: 'The date is before today and the ticket is not done' },
];

/** The "Date chip" filters of the Board and Timeline views: click a color to show or hide those tickets. */
const DateChips: React.FC<{ tones: Set<ChipTone>; counts: Record<ChipTone, number>; onToggle: (t: ChipTone) => void }> = ({ tones, counts, onToggle }) => (
  <>
    {LEGEND.map((l) => {
      const on = tones.has(l.tone);
      return (
        <button key={l.tone} onClick={() => onToggle(l.tone)} aria-pressed={on} title={`${l.hint}\n${on ? 'Click to hide' : 'Click to show'}`}
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full ring-1 transition-colors ${on ? 'bg-white ring-gray-300 text-gray-800' : 'bg-transparent ring-gray-200 text-gray-400 line-through'}`}>
          <span className={`inline-block w-3 h-3 rounded ${on ? CHIP[l.tone] : 'ring-1 ring-gray-300'}`} />
          {l.label} <span className="no-underline text-gray-500">{counts[l.tone]}</span>
        </button>
      );
    })}
  </>
);

export default DateChips;
