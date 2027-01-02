import { useState, useEffect, useRef, useCallback } from 'react';
import JiraTasksTracker from './components/JiraTasksTracker';
import QuickAnalysis from './components/QuickAnalysis';
import Trends from './components/Trends';
import ReleasePrReports from './components/ReleasePrReports';
import AppDrawer from './components/shell/AppDrawer';
import TabStrip from './components/shell/TabStrip';
import NotificationBell, { BellItem } from './components/shell/NotificationBell';
import TenantsApp from './components/tenants/TenantsApp';
import MonitoringApp from './components/apps/MonitoringApp';
import ComingSoon from './components/apps/ComingSoon';
import { APP_BY_ID } from './apps/registry';
import { jiraApi, reviewsApi, quickApi, hubApi } from './services/api';
import { unseenReports, REPORTS_TAB_KEY } from './utils/reportSeen';
import { JiraIssue } from './types';

const OPEN_APPS_KEY = 'mytracker.openApps.v1';

// Open tabs are remembered per browser; fall back to Tasks if nothing valid is stored.
const loadOpenApps = (): { open: string[]; active: string | null } => {
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_APPS_KEY) || 'null');
    const open: string[] = Array.isArray(raw?.open)
      ? Array.from(new Set<string>(raw.open.filter((id: unknown): id is string => typeof id === 'string' && id in APP_BY_ID)))
      : [];
    if (open.length > 0) {
      return { open, active: open.includes(raw.active) ? raw.active : open[0] };
    }
  } catch {
    // storage unavailable or corrupt: use the default
  }
  return { open: ['tasks'], active: 'tasks' };
};

function App() {
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [myIssues, setMyIssues] = useState<JiraIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [myLoading, setMyLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  // Every opened app is a tab; open tabs stay mounted (hidden when inactive) so their state is kept.
  const [openIds, setOpenIds] = useState<string[]>(() => loadOpenApps().open);
  const [activeId, setActiveId] = useState<string | null>(() => loadOpenApps().active);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Full screen on the Tasks page hides its toolbar; the way out is an X centered in this header bar (and Escape), so it never floats over the list
  const [tasksFullScreen, setTasksFullScreen] = useState(false);
  const inTasksFullScreen = activeId === 'tasks' && tasksFullScreen;
  useEffect(() => {
    if (!inTasksFullScreen) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setTasksFullScreen(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [inTasksFullScreen]);
  const [reviewDrafts, setReviewDrafts] = useState(0);
  const [quickNew, setQuickNew] = useState(0); // new sprint tickets found by Quick Analysis since the page was last opened

  const [initialLoaded, setInitialLoaded] = useState(false);
  const initialLoadRef = useRef(false);

  const openApp = (id: string) => {
    if (!(id in APP_BY_ID)) return;
    setOpenIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    setActiveId(id);
  };

  const closeApp = (id: string) => {
    const idx = openIds.indexOf(id);
    const next = openIds.filter(x => x !== id);
    setOpenIds(next);
    if (activeId === id) setActiveId(next[idx] ?? next[idx - 1] ?? null);
  };

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_APPS_KEY, JSON.stringify({ open: openIds, active: activeId }));
    } catch {
      // storage unavailable: tabs just won't be remembered
    }
  }, [openIds, activeId]);

  // Bell: how many PR review drafts are waiting for you. Quiet on failure; the bell just shows nothing.
  useEffect(() => {
    let alive = true;
    const poll = () => reviewsApi.summary().then(c => { if (alive) setReviewDrafts(c.draft || 0); }).catch(() => {});
    poll();
    const t = setInterval(poll, 120000);
    window.addEventListener('focus', poll);
    window.addEventListener('reviews-changed', poll); // a review finished, or one was posted or skipped: update the badge now
    return () => { alive = false; clearInterval(t); window.removeEventListener('focus', poll); window.removeEventListener('reviews-changed', poll); };
  }, []);

  // Bell: a scheduled job put a new report in a reports folder. It clears once that report is shown. Quiet on failure.
  const [changesNote, setChangesNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { const on = (e: Event) => setChangesNote((e as CustomEvent).detail); window.addEventListener('changes-done', on); return () => window.removeEventListener('changes-done', on); }, []);
  const [newReports, setNewReports] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    let alive = true;
    const poll = () => hubApi.getLatest().then(l => { if (alive) setNewReports(unseenReports(l).map(r => ({ id: r.id, label: r.label }))); }).catch(() => {});
    poll();
    const t = setInterval(poll, 60000);
    window.addEventListener('focus', poll);
    window.addEventListener('reports-seen', poll);
    return () => { alive = false; clearInterval(t); window.removeEventListener('focus', poll); window.removeEventListener('reports-seen', poll); };
  }, []);

  const bellItems: BellItem[] = [
    ...(quickNew > 0
      ? [{ id: 'quick-analysis', icon: '🔍', text: `Latest Updates: ${quickNew} new ticket${quickNew === 1 ? '' : 's'}`, detail: 'See the new tickets and what needs attention', onClick: () => openApp('quickAnalysis') }]
      : []),
    ...(reviewDrafts > 0
      ? [{ id: 'review-drafts', icon: '📝', text: `${reviewDrafts} PR review draft${reviewDrafts === 1 ? '' : 's'} ready`, detail: 'Read them and post from PR Reviews', onClick: () => { try { sessionStorage.setItem('mytracker.releases.subtab', 'reviews'); } catch { /* the page just opens on its default tab */ } openApp('releases'); window.dispatchEvent(new Event('releases-subtab')); } }]
      : []),
    ...(changesNote
      ? [{ id: 'changes-done', icon: changesNote.ok ? '🔄' : '⚠️', text: changesNote.ok ? 'Changes refreshed' : 'Changes refresh failed', detail: changesNote.text,
          onClick: () => { setChangesNote(null); try { sessionStorage.setItem('mytracker.releases.subtab', 'changes'); } catch { /* opens on its default tab */ } openApp('releases'); window.dispatchEvent(new Event('releases-subtab')); } }]
      : []),
    ...newReports.map(r => ({
      id: `report-${r.id}`, icon: '🗂️', text: `New report: ${r.label}`, detail: 'A scheduled job just updated it',
      onClick: () => { try { sessionStorage.setItem(REPORTS_TAB_KEY, `job:${r.id}`); } catch { /* opens on its default report */ } openApp('trends'); window.dispatchEvent(new Event('reports-tab')); },
    })),
  ];

  // Ctrl/Cmd+K toggles the apps drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDrawerOpen(o => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [filterIds, setFilterIds] = useState<{ sprint: string; me: string }>({
    sprint: '60259',
    me: '47216',
  });
  const initialFetchDone = useRef(false);

  // Fetch filter configuration on mount
  useEffect(() => {
    const loadFilterConfig = async () => {
      try {
        const config = await jiraApi.getFilterConfig();
        setFilterIds(config);
      } catch (err) {
        console.error('Failed to load filter config, using defaults:', err);
      }
    };
    loadFilterConfig();
  }, []);

  /** `silent` refreshes without the loading screen or an error banner (a background refresh). */
  const loadSprint = useCallback(async (silent: boolean) => {
    try {
      if (!silent) { setLoading(true); setError(null); }
      // Use backend JIRA_FILTER_ID from .env (60259 - current sprint)
      const data = await jiraApi.getIssues(false);

      // Fetch tags, important, and my-day flags and merge with issues
      const [tags, importantFlags, myDayFlags] = await Promise.all([
        jiraApi.getAllTags(),
        jiraApi.getAllImportantFlags(),
        jiraApi.getAllMyDayFlags(),
      ]);

      const issuesWithMetadata = data.map(issue => ({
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
      }));

      setIssues(issuesWithMetadata);
      setLastRefresh(new Date());
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Failed to fetch issues');
      console.error('Error fetching issues:', err);
    } finally {
      setLoading(false);
    }
  }, []);
  const fetchIssues = useCallback(() => loadSprint(false), [loadSprint]);

  const loadMine = useCallback(async (silent: boolean) => {
    try {
      if (!silent) { setMyLoading(true); setError(null); }
      // Use configurable filter ID for "Me" view (all tickets assigned to current user)
      const data = await jiraApi.getIssuesFromFilter(filterIds.me);

      // Fetch tags, important, and my-day flags and merge with issues
      const [tags, importantFlags, myDayFlags] = await Promise.all([
        jiraApi.getAllTags(),
        jiraApi.getAllImportantFlags(),
        jiraApi.getAllMyDayFlags(),
      ]);

      const issuesWithMetadata = data.map(issue => ({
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
      }));

      setMyIssues(issuesWithMetadata);
      setLastRefresh(new Date());
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Failed to fetch my issues');
      console.error('Error fetching my issues:', err);
    } finally {
      setMyLoading(false);
    }
  }, [filterIds.me]);
  const fetchMyIssues = useCallback(() => loadMine(false), [loadMine]);

  // Bell: Quick Analysis found new tickets in the sprint. It clears when the Quick Analysis page is opened. Quiet on failure.
  useEffect(() => {
    let alive = true;
    // When a Quick Analysis run finishes (a newer report than the one seen before), the Tasks data is refreshed in the background, without a loading screen.
    let lastReport: string | null | undefined;
    const poll = () => quickApi.status().then(s => {
      if (!alive) return;
      setQuickNew(s.unviewedNew || 0);
      if (lastReport !== undefined && s.generatedAt && s.generatedAt !== lastReport) { loadSprint(true); loadMine(true); }
      lastReport = s.generatedAt;
    }).catch(() => {});
    poll();
    const t = setInterval(poll, 60000);
    window.addEventListener('focus', poll);
    window.addEventListener('quick-changed', poll); // the page marked something read or was opened: update the badge now
    return () => { alive = false; clearInterval(t); window.removeEventListener('focus', poll); window.removeEventListener('quick-changed', poll); };
  }, [loadSprint, loadMine]);

  useEffect(() => {
    // Only fetch sprint + me issues once after filter IDs are loaded.
    if (filterIds.sprint && filterIds.me && !initialFetchDone.current) {
      initialFetchDone.current = true;
      fetchIssues();
      fetchMyIssues();
    }
  }, [filterIds]);

  // Mark app as initially loaded once sprint + my issues have both finished their first fetch
  useEffect(() => {
    if (!initialLoadRef.current && !loading && !myLoading) {
      initialLoadRef.current = true;
      setInitialLoaded(true);
    }
  }, [loading, myLoading]);

  const renderApp = (id: string) => {
    const app = APP_BY_ID[id];
    switch (id) {
      case 'tasks':
        return (
          <JiraTasksTracker
            sprintIssues={issues}
            myIssues={myIssues}
            sprintLoading={loading}
            myLoading={myLoading}
            onRefreshSprint={fetchIssues}
            onRefreshMe={fetchMyIssues}
            fullScreen={tasksFullScreen}
            onFullScreenChange={setTasksFullScreen}
          />
        );
      case 'quickAnalysis':
        return <QuickAnalysis active={activeId === 'quickAnalysis'} sprintIssues={issues} myIssues={myIssues} issuesLoading={loading || myLoading} />;
      case 'trends':
        return <Trends active={activeId === 'trends'} />;
      case 'releases':
        return <ReleasePrReports />;
      case 'tenants':
        return <TenantsApp />;
      case 'monitoring':
        return <MonitoringApp />;
      default:
        return app?.comingSoon ? <ComingSoon icon={app.icon} name={app.name} description={app.description} /> : null;
    }
  };

  return (
    <div className="h-screen flex flex-col bg-gray-100 relative">
      {/* Header: open-app tabs on the left, notifications + apps drawer on the right */}
      <header className="relative z-40 bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-md">
        {inTasksFullScreen && (
          <button onClick={() => setTasksFullScreen(false)} title="Exit full screen (Esc)" aria-label="Exit full screen"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-white text-blue-700 text-base font-bold shadow-md hover:bg-blue-50 flex items-center justify-center">✕</button>
        )}
        <div className="px-6 py-2 flex items-center gap-4">
          <h1 className="text-xl font-bold whitespace-nowrap">📊 My Tracker</h1>
          <TabStrip openIds={openIds} activeId={activeId} onSelect={setActiveId} onClose={closeApp} />
          <div className="flex gap-2 items-center flex-shrink-0">
            {error && (
              <div className="bg-red-500 text-white px-3 py-1 rounded text-xs max-w-xs truncate" title={error}>
                ❌ {error}
              </div>
            )}
            <NotificationBell items={bellItems} />
            <button
              onClick={() => setDrawerOpen(true)}
              title="Apps & tools (Ctrl/Cmd+K)"
              className="flex items-center gap-2 px-3 h-9 rounded-lg bg-white text-blue-700 text-sm font-semibold hover:bg-blue-50">
              <span className="text-base leading-none">⊞</span> Apps
            </button>
          </div>
        </div>
      </header>

      {/* Main content: every open app stays mounted and overlaps via absolute positioning.
           display:none skips browser paint entirely; React state is preserved since components never unmount. */}
      <main className="flex-1 overflow-hidden relative isolate">
        {openIds.map(id => (
          <div key={id} className="absolute inset-0" style={activeId !== id ? { display: 'none' } : undefined}>
            {renderApp(id)}
          </div>
        ))}
        {openIds.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-gray-400">
            <div className="text-center">
              <div className="text-5xl mb-4">⊞</div>
              <p className="text-xl font-medium text-gray-500">No apps open</p>
              <button
                onClick={() => setDrawerOpen(true)}
                className="mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700">
                Browse apps
              </button>
            </div>
          </div>
        )}
      </main>

      <AppDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} openIds={openIds} onOpenApp={openApp} />

      {/* Footer */}
      <footer className="bg-gray-800 text-gray-300 text-xs px-6 py-2 text-center">
        <p>
          My Tracker v3.0 | Issues:{' '}
          {activeId === 'tasks' ? `${issues.length} sprint + ${myIssues.length} me` : 'loaded in tab'} |{' '}
          Last Refresh: {lastRefresh.toLocaleTimeString()}
        </p>
      </footer>

      {/* ── Full-screen loading screen ─────────────────────────────────────────
          Covers the entire app on first load. All tabs mount and compute behind
          it. Once both sprint + my-issues fetches complete, it fades away and
          everything is instantly ready — no tab-switch or search delays. */}
      {!initialLoaded && (
        <div className="absolute inset-0 bg-gray-50 flex flex-col items-center justify-center z-50">
          <div className="flex flex-col items-center gap-6">
            <h1 className="text-2xl font-bold text-gray-700">📊 My Tracker</h1>
            <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <div className="space-y-2 text-center">
              <p className="text-sm text-gray-500 font-medium">Loading your data…</p>
              <div className="flex gap-6 text-xs justify-center">
                <span className={loading ? 'text-yellow-500' : 'text-green-600 font-semibold'}>
                  {loading ? '⏳ Sprint issues' : '✓ Sprint issues'}
                </span>
                <span className={myLoading ? 'text-yellow-500' : 'text-green-600 font-semibold'}>
                  {myLoading ? '⏳ My issues' : '✓ My issues'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
