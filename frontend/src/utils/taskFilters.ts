// The Tasks toolbar's rules as plain functions with no imports, so they can be tested with node directly: which quick filters exist and how they are
// grouped in the Additional Filters popover, how many are on, whether anything at all is filtered (what Clear Filters shows for), and the button colors
// (gray when off, blue when on, the same as the selected "All" source button).

export type QuickKey = 'important' | 'myDay' | 'urgent' | 'attention' | 'noDueDate' | 'noSubtasks' | 'feTeam' | 'unassigned' | 'claude';
export type QuickState = Record<QuickKey, boolean>;

export interface QuickFilter { key: QuickKey; icon: string; label: string; title?: string }

/** The quick filters with the icons and labels they have always had. */
export const QUICK_FILTERS: Record<QuickKey, QuickFilter> = {
  important:  { key: 'important',  icon: '⭐', label: 'Imp' },
  myDay:      { key: 'myDay',      icon: '☀️', label: 'My Day' },
  urgent:     { key: 'urgent',     icon: '🚨', label: 'Urgent' },
  attention:  { key: 'attention',  icon: '⚠️', label: 'Attention' },
  noDueDate:  { key: 'noDueDate',  icon: '📅', label: 'No Due Date' },
  noSubtasks: { key: 'noSubtasks', icon: '📋', label: 'No Sub tasks' },
  feTeam:     { key: 'feTeam',     icon: '👥', label: 'FE Team' },
  unassigned: { key: 'unassigned', icon: '🙋', label: 'Unassigned', title: 'Tickets nobody is assigned to' },
  claude:     { key: 'claude',     icon: '💬', label: 'In Claude', title: 'Tickets that have a session in the Claude app' },
};

/** The popover's lines, in order: two buttons to a line. */
export const QUICK_ROWS: QuickKey[][] = [['important', 'myDay'], ['urgent', 'attention'], ['noDueDate', 'noSubtasks'], ['feTeam', 'unassigned'], ['claude']];

export const EMPTY_QUICK: QuickState = { important: false, myDay: false, urgent: false, attention: false, noDueDate: false, noSubtasks: false, feTeam: false, unassigned: false, claude: false };

/** How many quick filters are on. */
export const quickCount = (state: QuickState): number => (Object.keys(EMPTY_QUICK) as QuickKey[]).filter((k) => state[k]).length;

/** "Filters", or "Filters (3)" when three are on. */
export const additionalLabel = (count: number): string => (count > 0 ? `Filters (${count})` : 'Filters');

/** How many filters are in use: each dropdown or status choice, the search box if it has text, and each quick filter that is on. */
export const activeFilterCount = ({ filters, searchTerm, quick }: { filters: Record<string, unknown>; searchTerm: string; quick: QuickState }): number =>
  Object.keys(filters).length + (searchTerm.trim().length > 0 ? 1 : 0) + quickCount(quick);

/**
 * Whether anything is filtered: a dropdown or status choice chosen (a status filter in `filters` means it differs from the default), text in the
 * search box, or a quick filter on. Clear Filters is shown exactly then, and clears all of it.
 */
export const anyFilterActive = (state: { filters: Record<string, unknown>; searchTerm: string; quick: QuickState }): boolean => activeFilterCount(state) > 0;

// ---------------------------------------------------------------- the filters accordion (beside Full Screen)
export const FILTERS_OPEN_KEY = 'tasks.filtersOpen';
/** The saved choice: the filters are shown unless it was saved as closed. Anything else (nothing saved, a corrupt value) means shown. */
export const parseFiltersOpen = (raw: string | null | undefined): boolean => !(raw === '0' || raw === 'false');
/** "Filters", or "Filters (3)" when they are hidden and some are in use, so a hidden filter is never a surprise. */
export const filtersToggleLabel = (open: boolean, count: number): string => (!open && count > 0 ? `Filters (${count})` : 'Filters');

// ---------------------------------------------------------------- colors
export const BTN = 'px-3 py-1.5 rounded-lg text-sm font-medium transition-colors';
const ON = 'bg-blue-600 text-white hover:bg-blue-700';
const OFF = 'bg-gray-200 text-gray-700 hover:bg-gray-300';
/** A toggle or dropdown button: blue when selected, gray when not. */
export const stateClass = (on: boolean): string => (on ? ON : OFF);

// ---------------------------------------------------------------- status buttons
/** The status buttons in a fixed order, with an icon each. Any other category Jira sends comes after these, in name order, without an icon. */
export const STATUS_ORDER = ['In Progress', 'Done', 'To Do'];
export const STATUS_ICONS: Record<string, string> = { 'In Progress': '⏳', 'Done': '✅', 'To Do': '📝' };
/** Done shows the icon and the count only (the name is in the tooltip and the screen reader label); In Progress, To Do and any other category keep their words. */
export const STATUS_ICON_ONLY = new Set(['Done']);
export const orderedStatuses = (counts: Record<string, number>): [string, number][] => {
  const known = STATUS_ORDER.filter((c) => c in counts).map((c): [string, number] => [c, counts[c]]);
  const rest = Object.keys(counts).filter((c) => !STATUS_ORDER.includes(c)).sort().map((c): [string, number] => [c, counts[c]]);
  return [...known, ...rest];
};

// ---------------------------------------------------------------- view options (Board and Region)
export type BoardDate = 'dueDate' | 'releaseDate' | 'plannedUatDate';
/** The dates the Board can be built on, in the order they are offered. */
export const BOARD_DATES: { key: BoardDate; label: string }[] = [
  { key: 'dueDate', label: 'Due Date' }, { key: 'releaseDate', label: 'Release Date' }, { key: 'plannedUatDate', label: 'UAT Date' },
];
export const boardDateLabel = (key: BoardDate): string => BOARD_DATES.find((d) => d.key === key)?.label ?? key;

/** What a view button shows after its name: the Board says which date it is built on. */
export const viewSuffix = (mode: 'list' | 'board' | 'region', boardDate: BoardDate): string | undefined => (mode === 'board' ? boardDateLabel(boardDate) : undefined);
/** Board and Region have options (the date; Manage Regions); List does not. */
export const viewHasOptions = (mode: 'list' | 'board' | 'region'): boolean => mode !== 'list';

// ---------------------------------------------------------------- fitting the status buttons on the first line
/** 0 = full size; 1 = smaller type and padding; 2 = smaller still. The text does not change with the size: only the size changes. */
export type StatusDensity = 0 | 1 | 2;

/** The next smaller step when the buttons did not fit on the line, else the same step. */
export const nextDensity = (current: StatusDensity, wrapped: boolean): StatusDensity => (wrapped && current < 2 ? ((current + 1) as StatusDensity) : current);

/** "⏳ In Progress 198", "✅ 189" for Done, "📝 To Do 115": the icon, the count, and the words everywhere except Done. */
export const statusText = (category: string, count: number): string => {
  const icon = STATUS_ICONS[category];
  if (icon && STATUS_ICON_ONLY.has(category)) return `${icon} ${count}`;
  return `${icon ? `${icon} ` : ''}${category} ${count}`;
};

const SIZES: Record<StatusDensity, string> = {
  0: BTN,
  1: 'px-2 py-1 rounded-lg text-xs font-medium transition-colors',
  2: 'px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors',
};
export const statusButtonClass = (on: boolean, density: StatusDensity): string => `${SIZES[density]} whitespace-nowrap ${stateClass(on)}`;

// ---------------------------------------------------------------- the All / Sprint / Me scope, and the counts on the status buttons
export type SourceScope = 'all' | 'sprint' | 'me';

/** The tickets in the chosen scope: all of them, the ones in the sprint, or the ones that are mine (a ticket can be in both). Order is kept. */
export const scopeBySource = <T extends { key: string }>(issues: readonly T[], source: SourceScope, sprint: readonly { key: string }[], mine: readonly { key: string }[]): T[] => {
  if (source === 'all') return [...issues];
  const keys = new Set((source === 'sprint' ? sprint : mine).map((i) => i.key));
  return issues.filter((i) => keys.has(i.key));
};

/**
 * Tickets per status category. In Progress, Done and To Do are always present (0 when there are none in the scope), so their buttons do not
 * come and go as All, Sprint and Me are switched; any other category Jira sends is added when there is one.
 */
export const countByStatusCategory = (issues: readonly { statusCategory: string }[]): Record<string, number> => {
  const counts: Record<string, number> = Object.fromEntries(STATUS_ORDER.map((c) => [c, 0]));
  for (const i of issues) counts[i.statusCategory] = (counts[i.statusCategory] || 0) + 1;
  return counts;
};
