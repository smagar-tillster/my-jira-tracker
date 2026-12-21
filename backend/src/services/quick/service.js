// Quick Analysis as a running service: one run at a time, started by the scheduler during working hours or by the Run now button.
// Also overlays what was marked read since the last run onto the stored report, so the page reflects it at once.
import { getIssuesFromFilter } from '../jiraService.js';
import { getAllFETeamMembers } from '../feteamService.js';
import * as store from './store.js';
import { runQuickAnalysis, quickConfig } from './runner.js';
import { isDue, nextRunAt, teamView } from './rules.js';
import * as workApi from './work.js';
import { retryIo } from '../tenants/s3sync.js';

const sprintFilter = () => process.env.JIRA_FILTER_ID_SPRINT || process.env.JIRA_FILTER_ID || '';
const meFilter = () => process.env.JIRA_FILTER_ID_ME || '';

const realDeps = (now) => ({
  fetchSprint: async () => { if (!sprintFilter()) throw new Error('JIRA_FILTER_ID is not set in .env'); return getIssuesFromFilter(sprintFilter()); },
  fetchMine: async () => { if (!meFilter()) throw new Error('JIRA_FILTER_ID_ME is not set in .env'); return getIssuesFromFilter(meFilter()); },
  feMembers: getAllFETeamMembers(),
  now,
});

export const createQuickService = ({ run = runQuickAnalysis, deps = realDeps, cfgOf = quickConfig, now = () => new Date(), tickMs = 60000, work = workApi } = {}) => {
  let running = false;
  let timer = null;
  let first = null;

  /** Starts a run unless one is going. Returns true when it started. */
  let lastFailure = null;   // why the last run failed when even that could not be written to the database (disk I/O errors), so the page can still say
  const IO = /disk I\/O error|SQLITE_IOERR|database is locked|SQLITE_BUSY|readonly database|SQLITE_READONLY/i;
  const runOnce = async () => {
    const d = deps(now);
    const r = await run({ ...d, fetchSprint: () => getSprint(d, { fresh: true }), cfg: cfgOf(), now });
    if (r && r.ok === false && IO.test(String(r.error || ''))) throw new Error(r.error);   // the run failed on the database: try again
    return r;
  };
  /** Starts a run unless one is going. Returns true when it started. A database I/O error (the file is in OneDrive) is retried a few times. */
  const runNow = () => {
    if (running) return false;
    running = true; lastFailure = null;
    const p = retryIo(runOnce, 4, 1500);   // started at once, so "running" is true from here
    p.catch((e) => { lastFailure = String(e?.message || e).split('\n')[0].slice(0, 300); console.error('Quick Analysis run failed:', e?.message || e); }).finally(() => { running = false; });
    return true;
  };

  /** The stored report with the read marks as they are now. */
  const currentReport = () => {
    const { report } = store.getState();
    if (!report) return null;
    const readAt = new Map(store.newRows().map((r) => [r.key, r.readAt]));
    // Never show a done ticket (Ready for QA onward). The report is rebuilt every run, but one that was stored before a ticket moved on is filtered here.
    const open = (t) => t.bucket !== 'done';
    const newTickets = report.newTickets.filter(open).map((t) => ({ ...t, read: readAt.has(t.key) ? !!readAt.get(t.key) : t.read }));
    const groups = report.myTickets.groups.map((g) => ({ ...g, tickets: g.tickets.filter(open) })).filter((g) => g.tickets.length);
    return {
      ...report, newTickets, myTickets: { ...report.myTickets, groups },
      counts: { ...report.counts, newUnread: newTickets.filter((t) => !t.read).length, myOpen: groups.reduce((n, g) => n + g.tickets.length, 0) },
    };
  };

  // The sprint read from Jira is slow, so it is kept for a couple of minutes and shared: a run always reads fresh and stores it, the FE team panel
  // reuses it (so opening the panel again is instant), and `fresh` forces a new read. Reads that overlap share one request.
  const SPRINT_TTL_MS = 120000;
  const sprintCache = { at: 0, value: null, inflight: null };
  const getSprint = (d, { fresh = false } = {}) => {
    if (!fresh && sprintCache.value && now().getTime() - sprintCache.at < SPRINT_TTL_MS) return Promise.resolve(sprintCache.value);
    if (sprintCache.inflight) return sprintCache.inflight;
    sprintCache.inflight = Promise.resolve(d.fetchSprint()).then((v) => { sprintCache.value = v; sprintCache.at = now().getTime(); return v; }).finally(() => { sprintCache.inflight = null; });
    return sprintCache.inflight;
  };

  /** Who has what, from the sprint (kept up to 2 minutes unless `fresh`), so it agrees with the Tasks list. Also says when the sprint was read. */
  const team = async ({ fresh = false } = {}) => {
    const d = deps(now);
    const sprint = await getSprint(d, { fresh });
    return { team: teamView(sprint, d.feMembers), fetchedAt: new Date(sprintCache.at).toISOString() };
  };

  /** Start work: the tickets that already have a session in the Claude app (titled with the ticket key), each with the link that opens it. */
  const workList = async () => [...work.appSessions()].map(([key, v]) => ({ key, title: v.title, link: v.link }));
  /** The link for a ticket: its existing session in the app when there is one, otherwise a new session with /mydev ready to send. */
  const startWork = async (key) => {
    const have = work.appSessions().get(key);
    return have ? { key, link: have.link, existing: true } : { key, link: work.newSessionLink(key), existing: false };
  };

  const status = () => {
    const s = store.getState();
    const cfg = cfgOf();
    const last = s.lastRunAt ? Date.parse(s.lastRunAt) : null;
    const report = currentReport();
    return {
      running, lastRunAt: s.lastRunAt, lastStatus: running ? 'running' : lastFailure ? 'failed' : s.lastStatus, lastError: running ? s.lastError : lastFailure || s.lastError, lastDurationMs: s.lastDurationMs,
      reportReady: !!report, generatedAt: report?.generatedAt || null,
      nextRunAt: cfg.disabled ? null : nextRunAt(now(), last, cfg.schedule).toISOString(), schedule: cfg.schedule, disabled: cfg.disabled,
      // new tickets found since the page was last opened: this is what the bell counts
      unviewedNew: report ? report.newTickets.filter((t) => !t.read && t.firstSeenAt > (s.viewedAt || '')).length : 0,
      unreadNew: report ? report.counts.newUnread : 0,
    };
  };

  const tick = () => {
    const cfg = cfgOf();
    if (cfg.disabled || running) return;
    const s = store.getState();
    if (isDue(now(), s.lastRunAt ? Date.parse(s.lastRunAt) : null, cfg.schedule)) runNow();
  };

  return {
    runNow, status, currentReport, team, tick, workList, startWork,
    isRunning: () => running,
    markRead: (key, read) => store.setRead(key, read, now().toISOString()),
    markViewed: () => store.markViewed(now().toISOString()),
    start: () => { if (timer) return; first = setTimeout(tick, 5000); timer = setInterval(tick, tickMs); first.unref?.(); timer.unref?.(); },
    stop: () => { clearTimeout(first); clearInterval(timer); timer = null; },
  };
};

export const quickService = createQuickService();
