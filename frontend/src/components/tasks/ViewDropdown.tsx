import React from 'react';
import { BoardDate, VIEWS, ViewMode, viewButtonLabel } from '../../utils/taskFilters';
import { BoardDatePicker, RegionOptions } from './ViewOptions';
import { useEscape } from './useEscape';
import { Check, Chevron, PANEL, ROW, TRIGGER } from './MenuParts';

/**
 * One button for the view (List, Board, Region, Timeline). The popover lists the views; the chosen view's own options (the Board date, Manage Regions)
 * show under them. The wrapper carries the filter-dropdown class the Tasks page uses to close popovers on an outside click; Escape closes it too.
 */
const ViewDropdown: React.FC<{
  view: ViewMode; boardDate: BoardDate; open: boolean; onToggleOpen: () => void; onClose: () => void;
  onView: (view: ViewMode) => void; onBoardDate: (date: BoardDate) => void; onManageRegions: () => void;
}> = ({ view, boardDate, open, onToggleOpen, onClose, onView, onBoardDate, onManageRegions }) => {
  useEscape(open, onClose);
  return (
    <div className="relative filter-dropdown">
      <button onClick={onToggleOpen} aria-haspopup="true" aria-expanded={open} className={TRIGGER(open)}>
        {viewButtonLabel(view, boardDate)}
        <Chevron open={open} />
      </button>
      {open && (
        <div role="group" aria-label="View" className={PANEL}>
          {VIEWS.map((v) => (
            <button key={v.key} onClick={() => { onView(v.key); if (v.key === 'list' || v.key === 'timeline') onClose(); }} aria-pressed={view === v.key} className={ROW(view === v.key)}>
              <span aria-hidden="true">{v.icon}</span>
              <span>{v.label}</span>
              {view === v.key && <span className="ml-auto pl-4"><Check /></span>}
            </button>
          ))}
          {(view === 'board' || view === 'region') && (
            <div className="mt-1.5 border-t border-gray-100 px-1 pt-2 pb-1">
              {view === 'board' ? <BoardDatePicker value={boardDate} onPick={(d) => { onBoardDate(d); onClose(); }} /> : <RegionOptions onManage={() => { onManageRegions(); onClose(); }} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ViewDropdown;
