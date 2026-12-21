import { useWorkSessions } from './StartWorkButton';
import React, { useState, useEffect, useMemo, memo } from 'react';
import ShimmerLoading from './ShimmerLoading';
import { JiraIssue, Column, SortConfig, GroupConfig, JiraSprint } from '../types';
import { filterIssues, sortIssues, groupIssues, mergeIssueSources } from '../services/dataProcessor';
import { orderGroups, bucketOf } from '../utils/statusBuckets';
import { parseLocalDate } from '../utils/dateUtils';
import { useIssueFiltering } from '../hooks/useIssueFiltering';
import { jiraApi } from '../services/api';
import ListView from './views/ListView';
import DueDateBoard from './views/DueDateBoard';
import AdditionalFilters from './tasks/AdditionalFilters';
import StatusFilterGroup from './tasks/StatusFilterGroup';
import FilterIcon from './tasks/FilterIcon';
import ViewModeButton from './tasks/ViewModeButton';
import FiltersToggle from './tasks/FiltersToggle';
import { useStatusDensity } from './tasks/useStatusDensity';
import { BoardDatePicker, RegionOptions } from './tasks/ViewOptions';
import { BTN, EMPTY_QUICK, FILTERS_OPEN_KEY, QuickKey, QuickState, activeFilterCount, anyFilterActive, countByStatusCategory, parseFiltersOpen, scopeBySource, stateClass, viewHasOptions, viewSuffix } from '../utils/taskFilters';
import RegionView from './views/RegionView';

// Simple hook that returns a value that only updates after `delay` ms of no changes
function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

const DEFAULT_COLUMNS: Column[] = [
  { key: 'important',      label: '⭐',                sortable: true,  filterable: false, type: 'boolean', width: 80 },
  { key: 'issueType',      label: 'Type',              sortable: true,  filterable: true,  type: 'text',    width: 100 },
  { key: 'key',            label: 'Issue Key',         sortable: true,  filterable: true,  type: 'text',    width: 120 },
  { key: 'summary',        label: 'Summary',           sortable: true,  filterable: false, type: 'text',    width: 400 },
  { key: 'status',         label: 'Status',            sortable: true,  filterable: true,  type: 'status',  width: 140 },
  { key: 'assignee',       label: 'Assignee',          sortable: true,  filterable: true,  type: 'assignee', width: 150 },
  { key: 'dueDate',        label: 'Due Date',          sortable: true,  filterable: true,  type: 'date',    width: 120 },
  { key: 'releaseDate',    label: 'Release Date',      sortable: true,  filterable: false, type: 'date',    width: 130 },
  { key: 'plannedUatDate', label: 'UAT Date',          sortable: true,  filterable: true,  type: 'date',    width: 120 },
  { key: 'client',         label: 'Client',            sortable: true,  filterable: true,  type: 'text',    width: 120 },
  { key: 'components',     label: 'Components',        sortable: false, filterable: true,  type: 'array',   width: 200 },
  { key: 'sprint',         label: 'Sprint',            sortable: true,  filterable: true,  type: 'text',    width: 200 },
  { key: 'source',         label: 'Source',            sortable: true,  filterable: false, type: 'text',    width: 100 },
  { key: 'created',        label: 'Created',           sortable: true,  filterable: false, type: 'date',    width: 120 },
  { key: 'statusCategory', label: 'Status Category',   sortable: true,  filterable: true,  type: 'text',    width: 140 },
  { key: 'fixVersions',    label: 'Fix Version',       sortable: true,  filterable: true,  type: 'array',   width: 300 },
  { key: 'parentSummary',  label: 'Parent Summary',    sortable: true,  filterable: false, type: 'text',    width: 250 },
  { key: 'timeSpent',      label: 'Σ Time Spent',      sortable: true,  filterable: false, type: 'text',    width: 120 },
  { key: 'originalEstimate', label: 'Σ Original Est.', sortable: true,  filterable: false, type: 'text',    width: 150 },
];

// Columns shown in the List table. The others stay defined above, so their filters, sorting and group-by keep working; they are just
// not shown (Source, Created, Status Category, Fix Version, Parent Summary, time tracking).
const LIST_COLUMN_WIDTHS: Record<string, number> = {
  important: 70, issueType: 92, key: 135, summary: 686, status: 195, assignee: 200,
  dueDate: 96, releaseDate: 96, plannedUatDate: 96, client: 104, components: 140, sprint: 170,
};
const LIST_COLUMNS: Column[] = DEFAULT_COLUMNS
  .filter(c => c.key in LIST_COLUMN_WIDTHS)
  .map(c => ({ ...c, width: LIST_COLUMN_WIDTHS[c.key] }));

const GROUPABLE_COLUMN_KEYS = ['issueType','status','assignee','dueDate','releaseDate','plannedUatDate','client','fixVersions','source'] as const;
const GROUPABLE_COLUMNS = DEFAULT_COLUMNS.filter(col => GROUPABLE_COLUMN_KEYS.includes(col.key as any));

type SourceFilter = 'all' | 'sprint' | 'me';

interface JiraTasksTrackerProps {
  sprintIssues: JiraIssue[];
  myIssues: JiraIssue[];
  sprintLoading: boolean;
  myLoading: boolean;
  onRefreshSprint: () => void;
  onRefreshMe: () => void;
  /** Full screen can be controlled by the page (App shows the exit button in the header); without these it keeps its own state. */
  fullScreen?: boolean;
  onFullScreenChange?: (on: boolean) => void;
}

const JiraTasksTracker: React.FC<JiraTasksTrackerProps> = ({
  sprintIssues,
  myIssues,
  sprintLoading,
  myLoading,
  onRefreshSprint,
  onRefreshMe,
  fullScreen,
  onFullScreenChange,
}) => {
  // ── Jira Filter: sprint picker (defaults to the current-sprint prop data) ──
  const [sprintOptions, setSprintOptions]           = useState<JiraSprint[]>([]);
  const [selectedSprintNames, setSelectedSprintNames] = useState<string[]>([]);
  const [customSprintIssues, setCustomSprintIssues] = useState<JiraIssue[] | null>(null);
  const [sprintQueryLoading, setSprintQueryLoading] = useState(false);

  useEffect(() => {
    jiraApi.getSprints().then(setSprintOptions).catch(() => {});
  }, []);

  const toggleSprintSelection = (name: string) =>
    setSelectedSprintNames(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);

  const usingCustomSprintQuery = customSprintIssues !== null;

  const handleGetData = async () => {
    if (selectedSprintNames.length === 0) {
      // No sprints picked — fall back to the default current-sprint data
      setCustomSprintIssues(null);
      return;
    }
    setSprintQueryLoading(true);
    try {
      // Same metadata merge App.tsx applies to the default sprint data, so IMP / My Day / tags / search work here too
      const [issues, tags, importantFlags, myDayFlags] = await Promise.all([
        jiraApi.getIssuesBySprints(selectedSprintNames),
        jiraApi.getAllTags(),
        jiraApi.getAllImportantFlags(),
        jiraApi.getAllMyDayFlags(),
      ]);
      setCustomSprintIssues(issues.map(issue => ({
        ...issue,
        tags: tags[issue.key] || [],
        important: importantFlags[issue.key] || false,
        myDay: myDayFlags[issue.key] || false,
        searchText: [
          issue.key,
          issue.summary,
          issue.assignee,
          typeof issue.description === 'string' ? issue.description : JSON.stringify(issue.description || ''),
          issue.client || '',
          (issue.labels || []).join(' '),
          (issue.components || []).join(' '),
        ].join(' ').toLowerCase(),
      })));
    } catch (err) {
      console.error('Error fetching issues for selected sprints:', err);
    } finally {
      setSprintQueryLoading(false);
    }
  };

  // Everything downstream (filters, grouping, columns, quick-filters) is unchanged —
  // only which issues feed in as "sprint" data changes based on the Jira Filter selection.
  const effectiveSprintIssues = customSprintIssues ?? sprintIssues;

  // ── Source merge & deduplication ──────────────────────────────────────────
  const mergedIssues = useMemo<JiraIssue[]>(
    () => mergeIssueSources(effectiveSprintIssues, myIssues),
    [effectiveSprintIssues, myIssues]
  );

  // ── UI state ──────────────────────────────────────────────────────────────
  const [visibleColumns] = useState<Column[]>(LIST_COLUMNS);
  const [sortConfig, setSortConfig]   = useState<SortConfig>({ column: 'dueDate', direction: 'desc' });
  const [groupConfig, setGroupConfig] = useState<GroupConfig>({ column: null, direction: 'asc' });
  const [viewMode, setViewMode]       = useState<'list' | 'board' | 'region'>('list');
  const [boardDateType, setBoardDateType] = useState<'dueDate' | 'releaseDate' | 'plannedUatDate'>('dueDate');
  const [localFullScreen, setLocalFullScreen]   = useState(false);
  const fullScreenMode = fullScreen ?? localFullScreen;
  const setFullScreenMode = (on: boolean) => (onFullScreenChange ? onFullScreenChange(on) : setLocalFullScreen(on));
  // The two toolbar lines of filters can be folded away (the accordion beside Full Screen); the choice is remembered in this browser
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => {
    try { return parseFiltersOpen(window.localStorage.getItem(FILTERS_OPEN_KEY)); } catch { return true; }
  });
  const [sourceFilter, setSourceFilter]         = useState<SourceFilter>('all');

  // Client → Region mapping (manually maintained; unmapped clients fall into 'Other')
  const [clientRegions, setClientRegions]       = useState<Record<string, string>>({});
  const [showRegionManager, setShowRegionManager] = useState(false);

  useEffect(() => {
    jiraApi.getClientRegions().then(setClientRegions).catch(() => {});
  }, []);

  const saveClientRegion = async (client: string, region: string) => {
    setClientRegions(prev => ({ ...prev, [client]: region }));
    try {
      await jiraApi.setClientRegion(client, region);
    } catch {
      // best-effort; local state already reflects the intended value
    }
  };

  // Quick-filter toggles
  const [showImportantOnly, setShowImportantOnly] = useState(false);
  const [showMyDayOnly, setShowMyDayOnly]         = useState(false);
  const [showUrgentOnly, setShowUrgentOnly]       = useState(false);
  const [showAttentionOnly, setShowAttentionOnly] = useState(false);
  const [showNoDueDate, setShowNoDueDate]         = useState(false);
  const [showFETeamOnly, setShowFETeamOnly]       = useState(false);
  const [showNoSubtasks, setShowNoSubtasks]       = useState(false);
  const [showUnassigned, setShowUnassigned]       = useState(false);
  const [showClaude, setShowClaude]                 = useState(false);
  const claudeSessions = useWorkSessions();                               // tickets that have a session in the Claude app

  // Dropdown search states
  const [typeSearch, setTypeSearch]           = useState('');
  const [sprintSearch, setSprintSearch]       = useState('');
  const [releaseSearch, setReleaseSearch]     = useState('');
  const [groupBySearch, setGroupBySearch]     = useState('');
  const [clientSearch, setClientSearch]       = useState('');
  const [componentSearch, setComponentSearch] = useState('');
  const [assigneeSearch, setAssigneeSearch]   = useState('');

  // Dropdown open state
  const [openDropdown, setOpenDropdown]       = useState<string | null>(null);
  const [pendingFilters, setPendingFilters]   = useState<{ [key: string]: string[] }>({});

  // FE Team
  const [feTeamMembers, setFETeamMembers]     = useState<string[]>([]);

  useEffect(() => {
    jiraApi.getAllFETeamFlags()
      .then(flags => setFETeamMembers(Object.keys(flags).filter(a => flags[a])))
      .catch(() => {});
  }, []);

  const toggleFETeamMember = async (assignee: string) => {
    const isMember = feTeamMembers.includes(assignee);
    setFETeamMembers(prev => isMember ? prev.filter(n => n !== assignee) : [...prev, assignee]);
    try {
      await jiraApi.setFETeamMember(assignee, !isMember);
    } catch {
      setFETeamMembers(prev => isMember ? [...prev, assignee] : prev.filter(n => n !== assignee));
    }
  };

  // ── Filtering hook ────────────────────────────────────────────────────────
  const { searchTerm, setSearchTerm, filters, addFilter, removeFilter, toggleFilterValue, clearAllFilters } =
    useIssueFiltering(mergedIssues);

  // Debounce search — input updates instantly, expensive filter/sort fires 200ms after typing stops
  const debouncedSearch = useDebounce(searchTerm, 200);

  // Synchronous effective status-category filter.
  // When the user has never touched it, auto-hide 'Done'.
  // Once any pill is clicked, filters.statusCategory is set and we use it verbatim.
  const effectiveSCFilter = useMemo(() => {
    if (filters.statusCategory !== undefined) {
      return Array.isArray(filters.statusCategory)
        ? (filters.statusCategory as string[])
        : [filters.statusCategory as string];
    }
    if (mergedIssues.length === 0) return [] as string[];
    const cats = Array.from(new Set(mergedIssues.map(i => i.statusCategory)));
    return cats.filter(c => c !== 'Done');
  }, [filters.statusCategory, mergedIssues]);

  const toggleStatusCat = (cat: string) => {
    const next = effectiveSCFilter.includes(cat)
      ? effectiveSCFilter.filter(c => c !== cat)
      : [...effectiveSCFilter, cat];
    next.length > 0 ? addFilter('statusCategory', next) : removeFilter('statusCategory');
  };

  // The quick filters as one object, for the Additional Filters popover, its count and Clear Filters
  const quick: QuickState = {
    important: showImportantOnly, myDay: showMyDayOnly, urgent: showUrgentOnly, attention: showAttentionOnly,
    noDueDate: showNoDueDate, noSubtasks: showNoSubtasks, feTeam: showFETeamOnly, unassigned: showUnassigned, claude: showClaude,
  };
  const quickSetters: Record<QuickKey, React.Dispatch<React.SetStateAction<boolean>>> = {
    important: setShowImportantOnly, myDay: setShowMyDayOnly, urgent: setShowUrgentOnly, attention: setShowAttentionOnly,
    noDueDate: setShowNoDueDate, noSubtasks: setShowNoSubtasks, feTeam: setShowFETeamOnly, unassigned: setShowUnassigned, claude: setShowClaude,
  };
  const toggleQuick = (key: QuickKey) => quickSetters[key](v => !v);
  const filtersActive = anyFilterActive({ filters, searchTerm, quick });
  const filterCount = activeFilterCount({ filters, searchTerm, quick });
  const { lineRef, density: statusDensity } = useStatusDensity(!fullScreenMode && filtersOpen);
  const toggleFilters = () => {
    const next = !filtersOpen;
    setFiltersOpen(next);
    if (!next) setOpenDropdown(null);                                   // a menu cannot stay open under a line that is hidden
    try { window.localStorage.setItem(FILTERS_OPEN_KEY, next ? '1' : '0'); } catch { /* remembering the choice is optional */ }
  };
  /** Clear Filters resets everything that filters: the dropdown and status filters, the search box and every quick filter (grouping is left alone). */
  const clearEverything = () => {
    clearAllFilters();
    (Object.keys(EMPTY_QUICK) as QuickKey[]).forEach(k => quickSetters[k](false));
    setOpenDropdown(null);
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.filter-dropdown')) {
        if (openDropdown && pendingFilters[openDropdown]) {
          const filterKey = getFilterKey(openDropdown);
          const values = pendingFilters[openDropdown];
          values.length > 0 ? addFilter(filterKey, values) : removeFilter(filterKey);
        }
        setOpenDropdown(null);
        setPendingFilters({});
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown, pendingFilters, addFilter, removeFilter]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  const getFilterKey = (dropdown: string): string =>
    ({ type: 'issueType', status: 'status', assignee: 'assignee', sprint: 'sprint', release: 'releaseDate', client: 'client', component: 'components' } as Record<string, string>)[dropdown] || dropdown;

  const handleDropdownOpen = (dropdown: string) => {
    if (openDropdown && openDropdown !== dropdown && pendingFilters[openDropdown]) {
      const filterKey = getFilterKey(openDropdown);
      const values = pendingFilters[openDropdown];
      values.length > 0 ? addFilter(filterKey, values) : removeFilter(filterKey);
    }
    setOpenDropdown(openDropdown === dropdown ? null : dropdown);
    const filterKey = getFilterKey(dropdown);
    const curr = filters[filterKey];
    setPendingFilters({ [dropdown]: Array.isArray(curr) ? [...curr] : curr ? [curr as string] : [] });
  };

  const togglePendingFilter = (dropdown: string, value: string) =>
    setPendingFilters(prev => {
      const curr = prev[dropdown] || [];
      return { ...prev, [dropdown]: curr.includes(value) ? curr.filter(v => v !== value) : [...curr, value] };
    });

  const isFilterSelected = (dropdown: string, value: string): boolean => {
    if (pendingFilters[dropdown]) return pendingFilters[dropdown].includes(value);
    const curr = filters[getFilterKey(dropdown)];
    return Array.isArray(curr) && curr.includes(value);
  };

  // Urgent and Attention look at the due date and the release date only, and never at tickets that are done (Ready for QA onward),
  // the same rule the Issue Key tint in the list uses, so the buttons and the colors always agree.
  const isUrgent = (issue: JiraIssue): boolean => {
    if (bucketOf(issue) === 'done') return false;
    const tomorrow = new Date(); tomorrow.setHours(0,0,0,0); tomorrow.setDate(tomorrow.getDate() + 1);
    const due = issue.dueDate ? new Date(issue.dueDate) : null;
    const rel = issue.releaseDate && issue.releaseDate !== 'NA' ? parseLocalDate(issue.releaseDate) : null;
    return Boolean((due && due <= tomorrow) || (rel && rel <= tomorrow));
  };

  const needsAttention = (issue: JiraIssue): boolean => {
    if (bucketOf(issue) === 'done') return false;
    const threeDays = new Date(); threeDays.setHours(0,0,0,0); threeDays.setDate(threeDays.getDate() + 3);
    const due = issue.dueDate ? new Date(issue.dueDate) : null;
    const rel = issue.releaseDate && issue.releaseDate !== 'NA' ? parseLocalDate(issue.releaseDate) : null;
    return Boolean((due && due <= threeDays) || (rel && rel <= threeDays));
  };

  // ── Memoized lookups (avoid recompute on every keystroke) ─────────────────
  // The status buttons count the tickets in the chosen scope (All, Sprint or Me), so they match the list when the scope changes
  const statusCounts = useMemo(
    () => countByStatusCategory(scopeBySource(mergedIssues, sourceFilter, effectiveSprintIssues, myIssues)),
    [mergedIssues, sourceFilter, effectiveSprintIssues, myIssues],
  );

  const uniqueClients = useMemo(() => {
    const s = new Set<string>();
    mergedIssues.forEach(i => { if (i.client) i.client.split(',').forEach(c => { const t = c.trim(); if (t) s.add(t); }); });
    return Array.from(s).sort();
  }, [mergedIssues]);

  const dropdownOptions = useMemo(() => ({
    type:      Array.from(new Set(mergedIssues.map(i => i.issueType))).sort(),
    status:    Array.from(new Set(mergedIssues.map(i => i.status))).sort(),
    assignee:  Array.from(new Set(mergedIssues.map(i => i.assignee))).filter(Boolean).sort(),
    sprint:    Array.from(new Set(mergedIssues.map(i => i.sprint).filter((s): s is string => s !== null))).sort(),
    release:   Array.from(new Set(mergedIssues.map(i => i.releaseDate).filter(r => r && r !== 'NA'))).sort(),
    client:    uniqueClients,
    component: Array.from(new Set(mergedIssues.flatMap(i => i.components))).sort(),
  }), [mergedIssues, uniqueClients]);

  // ── Derived data ──────────────────────────────────────────────────────────
  const { filteredIssues, sortedIssues, groupedIssues } = useMemo(() => {
    // 1. Source filter
    let r = scopeBySource(mergedIssues, sourceFilter, effectiveSprintIssues, myIssues);

    // 2. Quick-filter toggles
    if (showImportantOnly) r = r.filter(i => i.important);
    if (showMyDayOnly)     r = r.filter(i => i.myDay);
    if (showUrgentOnly)    r = r.filter(i => isUrgent(i));
    if (showAttentionOnly) r = r.filter(i => needsAttention(i)); // within 3 days, so it includes the urgent ones too
    if (showNoDueDate)     r = r.filter(i => !i.dueDate);
    if (showFETeamOnly)    r = r.filter(i => feTeamMembers.includes(i.assignee));
    if (showNoSubtasks)    r = r.filter(i => i.issueType.toLowerCase() !== 'sub-task');
    if (showUnassigned)    r = r.filter(i => !i.assignee || i.assignee === 'Unassigned'); // Jira sends the text "Unassigned" when nobody is assigned
    if (showClaude)        r = r.filter(i => !!claudeSessions[i.key]);

    // 3. Apply effective status filter + search — all synchronous, data is pre-loaded
    const f = filterIssues(
      r,
      { ...filters, statusCategory: effectiveSCFilter.length > 0 ? effectiveSCFilter : null },
      debouncedSearch
    );
    const s = sortIssues(f, sortConfig);
    const grouped = groupIssues(s, groupConfig.column);
    // Grouped lists: the group with the most aligned tickets first
    const g = groupConfig.column ? orderGroups(grouped, 'aligned-desc') : grouped;
    return { filteredIssues: f, sortedIssues: s, groupedIssues: g };
  }, [mergedIssues, effectiveSprintIssues, myIssues, sourceFilter, showImportantOnly, showMyDayOnly, showUrgentOnly, showAttentionOnly, showNoDueDate, showFETeamOnly, showNoSubtasks, showUnassigned, showClaude, claudeSessions, feTeamMembers, filters, effectiveSCFilter, debouncedSearch, sortConfig, groupConfig]);

  // Pre-compute occurrence counts for dropdown options so countFn is O(1)
  const occurrenceCounts = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    const bump = (field: string, val: string) => { if (!m[field]) m[field] = {}; m[field][val] = (m[field][val] || 0) + 1; };
    filteredIssues.forEach(i => {
      bump('issueType', i.issueType);
      bump('status', i.status);
      if (i.assignee) bump('assignee', i.assignee);
      if (i.sprint) bump('sprint', i.sprint);
      if (i.releaseDate && i.releaseDate !== 'NA') bump('releaseDate', i.releaseDate);
      if (i.client) i.client.split(',').forEach(c => { const t = c.trim(); if (t) bump('client', t); });
      i.components.forEach(c => bump('components', c));
    });
    return m;
  }, [filteredIssues]);
  const countOcc = (field: string, val: string) => occurrenceCounts[field]?.[val] || 0;

  const handleSort  = (column: keyof JiraIssue) =>
    setSortConfig(prev => ({ column, direction: prev.column === column && prev.direction === 'asc' ? 'desc' : 'asc' }));
  const handleGroup = (column: keyof JiraIssue | null) => setGroupConfig({ column, direction: 'asc' });

  const isRefreshing = sprintLoading || myLoading || sprintQueryLoading;

  // Clear Filters (only when something is filtered) and the issue count. Clear Filters sits left of the count, so the count does not move when it
  // appears. They end line 2, and move to the top row beside the accordion while the filter lines are hidden.
  const clearAndCount = (
    <div className="flex items-center gap-3">
      {filtersActive && (
        <button onClick={clearEverything} title="Clear the search, the dropdown filters, the status choice and every quick filter"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-red-500 text-white hover:bg-red-600 transition-colors whitespace-nowrap">🧹 Clear</button>
      )}
      <span className="text-xs text-gray-600 whitespace-nowrap">{sortedIssues.length} / {mergedIssues.length} issues</span>
    </div>
  );

  return (
    <div className="h-full flex flex-col bg-gray-50 relative">
      {/* Shimmer overlay — keeps DOM alive so no destroy/rebuild on refresh. Layer 55: above every part of the toolbar (the lines are 47 and 48, the Jira
          filter 50), so all of it is covered while loading, not only the parts that happen to sit lower. */}
      {isRefreshing && (
        <div className="absolute inset-0 z-[55] bg-gray-50">
          <ShimmerLoading filtersOpen={filtersOpen} />
        </div>
      )}
      {!fullScreenMode && (
        <div className="bg-white border-b border-gray-200 p-4">
          <div className="flex flex-col gap-3">

            {/* Row 1 – Search (it takes the room that is left, so the row spans the full width), the Jira Filter, then Refresh and Full Screen */}
            <div data-toolbar="top" className="flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="Search by key, summary, assignee, type..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="w-[232px] shrink-0">
                <JiraFilterDropdown
                  sprints={sprintOptions}
                  selected={selectedSprintNames}
                  onToggle={toggleSprintSelection}
                  onGetData={handleGetData}
                  loading={sprintQueryLoading}
                  usingCustomQuery={usingCustomSprintQuery}
                />
              </div>
              <button onClick={() => { usingCustomSprintQuery ? handleGetData() : onRefreshSprint(); onRefreshMe(); }}
                title="Refresh" aria-label="Refresh"
                className="px-2.5 py-1.5 bg-blue-500 text-white rounded-lg text-sm hover:bg-blue-600">🔄</button>
              <button onClick={() => setFullScreenMode(true)}
                title="Full Screen" aria-label="Full Screen"
                className="px-2.5 py-1.5 bg-gray-700 text-white rounded-lg text-sm hover:bg-gray-800">⛶</button>
              <FiltersToggle open={filtersOpen} count={filterCount} onToggle={toggleFilters} controls="tasks-filter-lines" />
              {!filtersOpen && clearAndCount}
            </div>

            {/* The two lines of filters and buttons: hidden, not removed, when the accordion is closed, so nothing they hold is lost */}
            <div id="tasks-filter-lines" className={`flex flex-col gap-3 ${filtersOpen ? '' : 'hidden'}`}>

            {/* Row 2 (line 1) – Source pills, status buttons, view mode, Group By */}
            {/* Layers: line 1 is 48 and line 2 is 47, above every table header (the Region header is 40, the List header 20) so no menu opens behind one,
                line 1 above line 2 so the Group By menu opens over the filter row, and both below the Jira filter (50) so its menu opens over this line */}
            <div ref={lineRef} data-toolbar="line1" className="flex gap-1.5 items-center flex-wrap min-w-0 relative z-[48]">
              {/* Source filter pills: a little more compact than the other buttons, to leave room on this line when the Board button shows its date */}
              <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm font-medium">
                {(['all', 'sprint', 'me'] as SourceFilter[]).map(s => (
                  <button
                    key={s}
                    onClick={() => setSourceFilter(s)}
                    className={`px-2 py-1.5 text-[13px] transition-colors ${
                      sourceFilter === s ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {s === 'all' ? `All (${mergedIssues.length})` : s === 'sprint' ? `Sprint (${effectiveSprintIssues.length})` : `Me (${myIssues.length})`}
                  </button>
                ))}
              </div>

              <div className="h-6 w-px bg-gray-300" />

              {/* Status buttons: right after All, Sprint and Me */}
              <StatusFilterGroup density={statusDensity} counts={statusCounts} active={effectiveSCFilter} onToggle={toggleStatusCat} />

              <div className="h-6 w-px bg-gray-300" />


              {/* View mode: Board and Region open a small popover with their options when clicked again, like Additional Filters */}
              {(['list','board','region'] as const).map(mode => (
                <ViewModeButton key={mode}
                  label={mode === 'list' ? '📋 List' : mode === 'board' ? '🗂 Board' : '🌎 Region'}
                  suffix={viewSuffix(mode, boardDateType)} active={viewMode === mode} hasOptions={viewHasOptions(mode)} open={openDropdown === mode}
                  onSelect={() => { setViewMode(mode); setOpenDropdown(null); }}
                  onToggleOpen={() => setOpenDropdown(openDropdown === mode ? null : mode)}
                  onClose={() => setOpenDropdown(null)}>
                  {mode === 'board' && <BoardDatePicker value={boardDateType} onPick={dt => { setBoardDateType(dt); setOpenDropdown(null); }} />}
                  {mode === 'region' && <RegionOptions onManage={() => { setShowRegionManager(true); setOpenDropdown(null); }} />}
                </ViewModeButton>
              ))}

              <div className="h-6 w-px bg-gray-300" />

              {/* Group By sits with the view buttons: it changes how the list is shown */}
              <div className="relative z-40 filter-dropdown">
                <button onClick={() => setOpenDropdown(openDropdown === 'groupby' ? null : 'groupby')}
                  className={`${BTN} text-left ${stateClass(!!groupConfig.column)}`}>
                  Group By{groupConfig.column ? ` (${DEFAULT_COLUMNS.find(c => c.key === groupConfig.column)?.label})` : '...'}
                </button>
                {openDropdown === 'groupby' && (
                  <div className="absolute z-50 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg p-2 min-w-[200px] max-h-[300px] overflow-y-auto">
                    <input type="text" placeholder="Search..." value={groupBySearch} onChange={e => setGroupBySearch(e.target.value)}
                      className="w-full px-2 py-1 mb-2 border border-gray-300 rounded text-sm" onClick={e => e.stopPropagation()} />
                    <div className="px-2 py-1 rounded cursor-pointer hover:bg-gray-100 text-sm"
                      onClick={() => { handleGroup(null); setGroupBySearch(''); setOpenDropdown(null); }}>None</div>
                    {GROUPABLE_COLUMNS.filter(c => c.label.toLowerCase().includes(groupBySearch.toLowerCase())).map(col => (
                      <div key={col.key} className="px-2 py-1 rounded cursor-pointer hover:bg-gray-100 text-sm"
                        onClick={() => { handleGroup(col.key); setGroupBySearch(''); setOpenDropdown(null); }}>{col.label}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Row 3 (line 2) – the dropdown filters, Additional Filters last, then Clear Filters and the count at the right end */}
            <div data-toolbar="line2" className="flex flex-wrap gap-1.5 items-center relative z-[47] min-w-0">
              {/* Type filter */}
              <DropdownFilter label="Type" dropKey="type" search={typeSearch} setSearch={setTypeSearch}
                options={dropdownOptions.type}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('issueType', v)} />

              {/* Status filter */}
              <DropdownFilter label="Status" dropKey="status"
                options={dropdownOptions.status}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('status', v)} />

              {/* Assignee filter */}
              <DropdownFilter label="Assignee" dropKey="assignee" search={assigneeSearch} setSearch={setAssigneeSearch}
                options={dropdownOptions.assignee}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('assignee', v)} />

              {/* Sprint filter */}
              <DropdownFilter label="Sprint" dropKey="sprint" search={sprintSearch} setSearch={setSprintSearch}
                options={dropdownOptions.sprint}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('sprint', v)} />

              {/* Release filter */}
              <DropdownFilter label="Release" dropKey="release" search={releaseSearch} setSearch={setReleaseSearch}
                options={dropdownOptions.release}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('releaseDate', v)} />

              {/* Client filter */}
              <DropdownFilter label="Client" dropKey="client" search={clientSearch} setSearch={setClientSearch}
                options={dropdownOptions.client}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('client', v)} />

              {/* Component filter */}
              <DropdownFilter label="Component" dropKey="component" search={componentSearch} setSearch={setComponentSearch}
                options={dropdownOptions.component}
                openDropdown={openDropdown} onOpen={handleDropdownOpen}
                isSelected={isFilterSelected} onToggle={togglePendingFilter} countFn={v => countOcc('components', v)} />

              <div className="h-6 w-px bg-gray-300" />

              {/* Quick filters live in the Additional Filters popover */}
              <AdditionalFilters state={quick} open={openDropdown === 'additional'}
                onToggleOpen={() => setOpenDropdown(openDropdown === 'additional' ? null : 'additional')}
                onClose={() => setOpenDropdown(null)} onToggle={toggleQuick} />

              {/* The right end of this line: Clear Filters (only when something is filtered) and the issue count */}
              <div className="ml-auto">{clearAndCount}</div>


            </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto">
        {viewMode === 'list' ? (
          <ListView groupedIssues={groupedIssues} visibleColumns={visibleColumns}
            showGroupCounts={!!groupConfig.column && groupConfig.column !== 'status'}
            sortConfig={sortConfig} onSort={handleSort} onToggleFilterValue={toggleFilterValue}
            feTeamMembers={feTeamMembers} onToggleFETeam={toggleFETeamMember} />
        ) : viewMode === 'board' ? (
          <DueDateBoard issues={sortedIssues} dateType={boardDateType} />
        ) : (
          <RegionView issues={sortedIssues} regions={clientRegions} visibleColumns={visibleColumns}
            sortConfig={sortConfig} onSort={handleSort} onToggleFilterValue={toggleFilterValue}
            feTeamMembers={feTeamMembers} onToggleFETeam={toggleFETeamMember} />
        )}
      </div>

      {showRegionManager && (
        <RegionManagerModal
          clients={uniqueClients}
          regions={clientRegions}
          onSave={saveClientRegion}
          onClose={() => setShowRegionManager(false)}
        />
      )}
    </div>
  );
};

// ── Reusable dropdown filter ────────────────────────────────────────────────
interface DropdownFilterProps {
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

const DropdownFilter: React.FC<DropdownFilterProps> = ({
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

// ── Jira Filter dropdown — pick sprint(s) to query, defaults to current sprint ─
interface JiraFilterDropdownProps {
  sprints: JiraSprint[];
  selected: string[];
  onToggle: (name: string) => void;
  onGetData: () => void;
  loading: boolean;
  usingCustomQuery: boolean;
}

const JiraFilterDropdown: React.FC<JiraFilterDropdownProps> = ({
  sprints, selected, onToggle, onGetData, loading, usingCustomQuery,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.jira-filter-dropdown')) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const currentSprint = sprints.find(s => s.state === 'active');
  const label = usingCustomQuery
    ? (selected.length === 1 ? selected[0] : `${selected.length} sprints selected`)
    : `Current Sprint${currentSprint ? ` (${currentSprint.name})` : ''}`;

  return (
    <div className="relative z-50 jira-filter-dropdown w-full">
      <button onClick={() => setIsOpen(o => !o)}
        title={label}
        className={`flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium border whitespace-nowrap w-full ${
          usingCustomQuery ? 'bg-indigo-100 text-indigo-800 border-indigo-300' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
        }`}>
        <span className="truncate">📅 Jira Filter: {label}</span>
      </button>

      {isOpen && (
        <div className="absolute right-0 z-[60] mt-1 bg-white border border-gray-300 rounded-lg shadow-lg p-2 w-80 max-h-[400px] overflow-y-auto">
          <div className="text-xs font-semibold text-gray-500 px-1 pb-1">Active + Future Sprints</div>
          {sprints.length === 0 && (
            <div className="text-sm text-gray-400 px-1 py-2">Loading sprints…</div>
          )}
          {sprints.map(sprint => (
            <label key={sprint.id} className="flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-gray-100">
              <input type="checkbox" checked={selected.includes(sprint.name)}
                onChange={() => onToggle(sprint.name)} className="w-4 h-4 shrink-0" />
              <span className="text-sm flex-1 truncate">{sprint.name}</span>
              {sprint.state === 'active' && (
                <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full shrink-0">current</span>
              )}
            </label>
          ))}
          <div className="flex gap-2 mt-2 pt-2 border-t border-gray-100">
            <button
              onClick={() => { onGetData(); setIsOpen(false); }}
              disabled={loading}
              className="flex-1 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? 'Loading…' : 'Get Data'}
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-2 px-1">
            No sprints selected + Get Data resets to the current sprint.
          </p>
        </div>
      )}
    </div>
  );
};

// ── Manage Regions modal — maintain the client → region mapping ────────────
const OTHER_REGION = 'Other';

interface RegionManagerModalProps {
  clients: string[];
  regions: Record<string, string>;
  onSave: (client: string, region: string) => void;
  onClose: () => void;
}

const RegionManagerModal: React.FC<RegionManagerModalProps> = ({ clients, regions, onSave, onClose }) => {
  const [search, setSearch] = useState('');
  const existingRegions = useMemo(
    () => Array.from(new Set(Object.values(regions).filter(Boolean))).sort(),
    [regions]
  );
  const filteredClients = clients.filter(c => c.toLowerCase().includes(search.toLowerCase())).sort();

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-xl w-[500px] max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h2 className="font-semibold text-gray-800">🌎 Manage Regions</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>

        <div className="p-4 border-b border-gray-100">
          <input type="text" placeholder="Search clients..." value={search} onChange={e => setSearch(e.target.value)}
            className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm" />
          {existingRegions.length > 0 && (
            <p className="text-xs text-gray-400 mt-2">Existing regions: {existingRegions.join(', ')}</p>
          )}
          <p className="text-xs text-gray-400 mt-1">Leave blank to fall back to "{OTHER_REGION}".</p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2">
          {filteredClients.map(client => (
            <div key={client} className="flex items-center gap-2 py-1.5 border-b border-gray-50 last:border-b-0">
              <span className="flex-1 text-sm text-gray-700 truncate">{client}</span>
              <input
                type="text"
                list="qa-region-options"
                defaultValue={regions[client] || ''}
                placeholder={OTHER_REGION}
                onBlur={e => {
                  if (e.target.value !== (regions[client] || '')) onSave(client, e.target.value);
                }}
                className="w-40 px-2 py-1 border border-gray-300 rounded text-sm"
              />
            </div>
          ))}
          {filteredClients.length === 0 && (
            <p className="text-sm text-gray-400 py-4 text-center">No clients match.</p>
          )}
        </div>

        <datalist id="qa-region-options">
          {existingRegions.map(r => <option key={r} value={r} />)}
        </datalist>

        <div className="px-4 py-3 border-t border-gray-100 flex justify-end">
          <button onClick={onClose} className="px-4 py-1.5 bg-gray-700 text-white rounded-lg text-sm hover:bg-gray-800">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default memo(JiraTasksTracker);
