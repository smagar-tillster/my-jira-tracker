// Executive status report: ONE layout, two modes. On a normal Friday it is the weekly report (completed this week, sprint to date); on a
// sprint-end Friday it is the sprint report (the whole sprint). Rules only; every number comes from Jira or the local release ledger.
//   Summary: completed (Story / Feature CR / Product Assistance Request), top 5 by effort or size of the ask, top 3 tenants, releases by
//   type (from the release ticket's Component field), defects (top 3 tenants and what mainly hit them), status (Ready for QA or later is
//   done; waiting/blocked is shown apart, not as "not done"), important tickets not done (no defects), scope added by sprint day, clean-up counts.
//   By tenant: one table, largest first, with defect counts and a status line.
// Saved per week (2026-W48) or per sprint (sprint-230) in <reports root>/status as json + md.
import fs from 'node:fs';
import path from 'node:path';
import { jira, jiraAgile, jiraStats, search, mapIssue, jiraUrl, today, daysBetween, FIELDS, PROJECT, TRACKER_API, BOARD_ID } from './jira.mjs';
import { CONFIG_FILE, DATA_DIR } from './paths.mjs';
import { weekOf, weekById, pretty, addDays } from './weeks.mjs';
import { loadLedger } from './releases.mjs';
import { loadCategories, categorize } from './defects.mjs';
import { loadFocus } from './focus.mjs';
import { listSprints, resolveSprint, sprintNumber, fetchSprintTickets, loadSprintConfig, rowOf, SPRINT_FIELDS, isDoneBucket, isDue } from './sprintreport.mjs';

const cfg = () => { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; } };
// Where reports are written: NGK_STATUS_DIR, else config.json "statusDir", else the shared OneDrive folder the user named.
export const STATUS_DIR = process.env.NGK_STATUS_DIR || cfg().statusDir || '/Users/smagar/Library/CloudStorage/OneDrive-TillsterInc/databases/reports/weekly-sprint';
const L = (key) => `[${key}](${jiraUrl(key)})`;
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const trunc = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1).trimEnd()}…` : String(s));
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const DOT = { red: '🔴', amber: '🟡', green: '🟢' };
const safe = async (fn) => { try { return await fn(); } catch (e) { return { error: String(e.message).split('\n')[0] }; } };
const quoted = (types) => types.map((x) => `"${x}"`).join(', ');

// The readable report (.md) goes to the shared folder; the structured data (.json) stays on this machine.
export const JSON_DIR = path.join(DATA_DIR, 'status');
export const idOf = (kind, { week, sprintNo }) => (kind === 'sprint' ? `sprint-${sprintNo}` : week.id);
export const fileOf = (id, ext) => path.join(ext === 'json' ? JSON_DIR : STATUS_DIR, `${id}.${ext}`);
export const loadReport = (id) => { try { return JSON.parse(fs.readFileSync(fileOf(id, 'json'), 'utf8')); } catch { return null; } };
export const listReports = () => { try { return fs.readdirSync(JSON_DIR).filter((f) => /\.json$/.test(f)).map((f) => f.replace('.json', '')).sort(); } catch { return []; } };

// ---------------------------------------------------------------- release types (by the release ticket's Component field)
// First matching type wins per component; a release counts once in every type its components touch. Override in config.json "releaseTypes"
// ({ "software": ["regex", ...], "config": [...], "content": [...] }); anything unmatched is "other".
const DEFAULT_RELEASE_TYPES = {
  software: ['^(FE|SW|WS|DS|MS)$', 'service', 'client', 'loyalty', '^SW Override', 'nginx', 'portal admin', 'mobilem8', '^LMI$', 'kiosk publisher', 'new relic'],
  config: ['config\\.json', '\\.properties', 'tenant-config', 'configuration', 'jaws', 'desired state', 'languageinfo', 'metadata\\.json', 'profanity'],
  content: ['^menu', '^tce', 'skumap', 'translation', 'image', 'banner', 'coupon', 'attract', '^occ', 'receipt', 'nutrition', 'screensaver', 'media', 'assets', 'style override', 'locale'],
};
const releaseRules = () => Object.entries({ ...DEFAULT_RELEASE_TYPES, ...(cfg().releaseTypes || {}) }).map(([name, pats]) => ({ name, res: pats.map((p) => new RegExp(p, 'i')) }));
export const classifyRelease = (components) => {
  const rules = releaseRules(); const out = new Set();
  for (const c of components || []) { const hit = rules.find((r) => r.res.some((re) => re.test(c))); if (hit) out.add(hit.name); }
  return out.size ? [...out] : ['other'];
};
export const releaseCounts = (from, to) => {
  const ledger = loadLedger();
  const recs = Object.values(ledger.releases || {}).filter((r) => r.date && r.date >= from && r.date <= to);
  const c = { software: 0, config: 0, content: 0, other: 0 };
  for (const r of recs) for (const t of classifyRelease(r.components)) c[t] = (c[t] || 0) + 1;
  return { total: recs.length, released: recs.filter((r) => r.done).length, ...c, ledgerUpdated: ledger.updated || null };
};

// ---------------------------------------------------------------- Jira reads
/** Counted tickets that reached Ready for QA / Done inside [from, to] and are done now (a ticket sent back to development is not counted). */
const fetchCompletedIn = async (sprint, conf, from, to) => {
  const jql = `project = ${PROJECT} AND sprint = ${sprint.id} AND issuetype in (${quoted(conf.types)}) AND (status CHANGED TO "Ready for QA" DURING ("${from}", "${addDays(to, 1)}") OR (resolved >= "${from}" AND resolved < "${addDays(to, 1)}")) ORDER BY key ASC`;
  const raw = await search(jql, SPRINT_FIELDS);
  const drop = new Set((conf.exclude || []).map((k) => k.toUpperCase()));
  return raw.map(rowOf).filter((r) => isDoneBucket(r.bucket) && !drop.has(r.key));
};

/** Open tickets in the active sprint(s): waiting/blocked by how many sprints they have sat in, and old-ticket clean-up candidates. */
const fetchCleanup = async (T) => {
  const prefix = String(cfg().sprintPrefix || '').toLowerCase();
  // slim read: only the fields the counts need (status, type, sprints, updated)
  const raw = await search(`project = ${PROJECT} AND sprint in openSprints() AND statusCategory != Done AND issuetype not in (Release, "Content Change Request", "Coupon Change Request", Sub-task)`, ['status', 'issuetype', 'updated', FIELDS.sprint]);
  const ts = raw.map(mapIssue).filter((t) => t.sprints.some((s) => s.state !== 'closed' && s.name.toLowerCase().startsWith(prefix)));
  const isWait = (t) => /blocked|waiting|clarification/i.test(t.status);
  const wait = ts.filter(isWait);
  const inQa = (t) => ['ready for qa', 'in qa'].includes(t.status.toLowerCase());
  return {
    open: ts.length,
    waiting: { total: wait.length, oneSprint: wait.filter((t) => t.sprints.length <= 1).length, twoSprints: wait.filter((t) => t.sprints.length === 2).length, threePlus: wait.filter((t) => t.sprints.length >= 3).length },
    carriedReady: ts.filter((t) => t.sprints.length >= 4 && inQa(t)).length, // release or close
    carriedNotReady: ts.filter((t) => t.sprints.length >= 4 && !inQa(t)).length, // long-running, blocked or stuck
    stale60: ts.filter((t) => !isWait(t) && t.updated && daysBetween(t.updated, T) >= 60).length,
  };
};

/** How many issues match a JQL, without reading them: Jira's approximate-count; if that is unavailable, count key-only pages. */
const countJql = async (jql) => {
  try { const r = await jira('POST', '/search/approximate-count', { jql }); if (Number.isFinite(r.count)) return r.count; } catch { /* fall back below */ }
  return (await search(jql, ['summary'])).length;
};

/**
 * Defects in the window, kept light: read only the defects CREATED in the window (a page or so, 7 fields), then plain counts for resolved
 * and open, and open per top-3 tenant. Themes come from the title / labels rules and the component; no history is read.
 */
const defectsIn = async ({ from, to, T }) => {
  const nextDay = addDays(to, 1);
  const raw = await search(`project = ${PROJECT} AND issuetype = Defect AND created >= "${from}" AND created < "${nextDay}" ORDER BY created DESC`, ['summary', 'status', 'created', 'components', 'labels', FIELDS.client]);
  const cats = loadCategories();
  const inWin = raw.map(mapIssue).map((t) => ({ key: t.key, tenant: t.clients[0] || '(no client)', category: categorize(t, cats), component: t.components[0] || '(none)' }));
  const by = new Map();
  for (const d of inWin) { if (!by.has(d.tenant)) by.set(d.tenant, []); by.get(d.tenant).push(d); }
  const tenants = [...by].map(([name, list]) => {
    const cc = Object.entries(list.reduce((m, d) => { m[d.category] = (m[d.category] || 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1]);
    const comps = Object.entries(list.reduce((m, d) => { m[d.component] = (m[d.component] || 0) + 1; return m; }, {})).filter(([c]) => c !== '(none)').sort((x, y) => y[1] - x[1]);
    return { name, new: list.length, open: null, mainly: `${cc.slice(0, 2).map(([c, n]) => `${c} (${n})`).join(', ')}${comps[0] ? `; mostly ${comps[0][0]}` : ''}`, keys: list.slice(0, 3).map((d) => d.key) };
  }).sort((x, y) => y.new - x.new);
  const top3 = tenants.filter((t) => t.name !== '(no client)').slice(0, 3);
  const [resolved, open, ...openTop] = await Promise.all([
    countJql(`project = ${PROJECT} AND issuetype = Defect AND resolved >= "${from}" AND resolved < "${nextDay}"`),
    countJql(`project = ${PROJECT} AND issuetype = Defect AND statusCategory != Done`),
    ...top3.map((t) => countJql(`project = ${PROJECT} AND issuetype = Defect AND statusCategory != Done AND cf[16047] = "${t.name.replace(/"/g, '')}"`)),
  ]);
  const openBy = {}; top3.forEach((t, i) => { t.open = openTop[i]; openBy[t.name] = openTop[i]; });
  return { new: inWin.length, resolved, open, openBy, tenants, top3 };
};

/**
 * Important tickets that are not done, from the sprint rows already read (no per-ticket history calls). A ticket is important when it is
 * starred in My Tracker, matches a focus item (named key, or its words in the title within the item's tenants), or is one of the Stories /
 * Feature CRs with the most hours booked. Defects are not in the rows. Color and "status update" come from the row itself.
 */
export const importantNotDone = async ({ rows, getFlags, asOf }) => {
  const flags = getFlags ? await getFlags() : { keys: [] };
  const star = new Set(flags.keys);
  const focus = loadFocus().items.filter((i) => !i.archived);
  const open = rows.filter((r) => !isDoneBucket(r.bucket));
  const effort = new Set(open.filter((r) => ['Story', 'Feature Change Request'].includes(r.type) && r.hours > 0).sort((x, y) => y.hours - x.hours).slice(0, 8).map((r) => r.key));
  const out = [];
  for (const r of open) {
    const why = [];
    if (star.has(r.key)) why.push('starred in My Tracker');
    const title = r.summary.toLowerCase();
    for (const i of focus) {
      const named = (i.seeds || []).includes(r.key);
      const words = (i.keywords || []).length && i.keywords.some((k) => title.includes(String(k).toLowerCase())) && (!(i.tenants || []).length || r.clients.some((c) => i.tenants.includes(c)));
      if (named || words) why.push(i.why ? `${i.name}: ${i.why}` : i.name);
    }
    if (effort.has(r.key)) why.push(`high effort: ${r.hours}h booked`);
    if (!why.length) continue;
    const overdue = r.due && r.due < asOf ? daysBetween(r.due, asOf) : 0;
    const quiet = r.updated ? daysBetween(r.updated, asOf) : 0;
    const fl = [];
    if (r.bucket === 'Blocked / waiting') fl.push('waiting/blocked');
    if (overdue) fl.push(`overdue ${overdue}d`);
    if (r.bucket === 'Returned by QA') fl.push('returned by QA');
    if (r.bucket === 'Not started') fl.push('not started');
    if (quiet >= 5 && r.bucket !== 'Blocked / waiting') fl.push(`quiet ${quiet}d`);
    const color = r.bucket === 'Blocked / waiting' || overdue ? 'red' : fl.length ? 'amber' : 'green';
    out.push({ key: r.key, summary: r.summary, tenant: r.tenant, status: r.status, color, flags: fl, due: r.due || null, update: `${r.status}; last updated ${r.updated ? pretty(r.updated) : 'unknown'}`, why: [...new Set(why)].join('; ') });
  }
  return out.sort((x, y) => ['red', 'amber', 'green'].indexOf(x.color) - ['red', 'amber', 'green'].indexOf(y.color) || String(x.due || '9').localeCompare(String(y.due || '9')));
};

// ---------------------------------------------------------------- ranking and tables
const SHORT_PREFIX = /^\s*(\[[^\]]*\]\s*)?(\d{4}\.\d{2}\.\d{2}_)?[A-Za-z0-9&-]{2,12}(\s*[/,]\s*[A-Za-z0-9-]{2,12})*\s*[:|]\s*/;
/** A ticket title in plain words: no tenant prefix, trimmed. */
const plain = (s, n = 50) => trunc(String(s || '').replace(SHORT_PREFIX, '').replace(/\s*[[<][^\]>]*[\]>]/g, '').replace(/\s+/g, ' ').trim() || String(s || ''), n); // also drops [UAT 11/17] and <BE> style tags, which break the link text
const TYPE_W = { Story: 3, 'Feature Change Request': 3, 'Product Assistance Request': 2 };
/** Top completed items: time booked first (largest), then the rest by the size of the ask (subtasks, links, type). */
export const rankBySize = (rows, n = 5) => rows.map((r) => ({ ...r, ask: (r.subtasks || 0) * 1.5 + (r.links || 0) + (TYPE_W[r.type] || 1) }))
  .sort((x, y) => (y.hours > 0) - (x.hours > 0) || y.hours - x.hours || y.ask - x.ask).slice(0, n)
  .map((r) => ({ key: r.key, summary: r.summary, tenant: r.tenant, type: r.type, basis: r.hours > 0 ? `${r.hours}h booked` : `ask: ${r.subtasks || 0} subtasks, ${r.links || 0} links` }));

const byType = (rows) => ({ story: rows.filter((r) => r.type === 'Story').length, fcr: rows.filter((r) => r.type === 'Feature Change Request').length, par: rows.filter((r) => r.type === 'Product Assistance Request').length });

const buildTenants = ({ rows, completed, defects, important, T }) => {
  const m = new Map();
  const get = (name) => { if (!m.has(name)) m.set(name, { name, story: 0, fcr: 0, par: 0, total: 0, done: 0, doneInWindow: 0, inProgress: 0, blocked: 0, overdue: 0, defNew: 0, defOpen: null, atRisk: 0, amber: 0, doneItems: [], openItems: [] }); return m.get(name); };
  const NOTE = { 'Blocked / waiting': 'waiting/blocked', 'Returned by QA': 'returned by QA', 'Not started': 'not started' };
  for (const r of rows) {
    const t = get(r.tenant); t.total++;
    if (!isDoneBucket(r.bucket)) t.openItems.push({ key: r.key, text: plain(r.summary), note: NOTE[r.bucket] || '', rank: r.bucket === 'Blocked / waiting' ? 0 : (r.due && r.due < T ? 1 : 2), hours: r.hours || 0 });
    if (r.type === 'Story') t.story++; else if (r.type === 'Feature Change Request') t.fcr++; else if (r.type === 'Product Assistance Request') t.par++;
    if (isDoneBucket(r.bucket)) t.done++;
    else if (r.bucket === 'Blocked / waiting') t.blocked++;
    else t.inProgress++;
    if (!isDoneBucket(r.bucket) && r.due && r.due < T) t.overdue++;
  }
  for (const r of completed) { const t = get(r.tenant); t.doneInWindow++; t.doneItems.push({ key: r.key, text: plain(r.summary), hours: r.hours || 0 }); }
  if (defects && !defects.error) { for (const d of defects.tenants) get(d.name).defNew = d.new; for (const [k, n] of Object.entries(defects.openBy)) if (m.has(k)) m.get(k).defOpen = n; }
  if (Array.isArray(important)) for (const i of important) { const t = m.get(i.tenant); if (t) { if (i.color === 'red') t.atRisk++; else if (i.color === 'amber') t.amber++; } }
  return [...m.values()].map((t) => {
    const color = t.atRisk ? 'red' : (t.blocked || t.overdue || t.amber) ? 'amber' : 'green';
    const parts = [];
    if (t.blocked) parts.push(`${t.blocked} waiting/blocked`);
    if (t.overdue) parts.push(`${t.overdue} overdue`);
    if (t.atRisk) parts.push(`${t.atRisk} important at risk`);
    const p = pct(t.done, t.total);
    const word = !t.total ? '' : p === 100 ? 'All done' : p >= 80 ? 'Mostly done' : p >= 50 ? 'Half done' : 'Early';
    const status = t.total ? `${word} (${t.done} of ${t.total})${parts.length ? `; ${parts.join(', ')}` : p === 100 ? '' : '; on track'}.` : 'Defects only.';
    t.doneItems.sort((x, y) => y.hours - x.hours);
    t.openItems.sort((x, y) => x.rank - y.rank || y.hours - x.hours);
    return { ...t, color, status };
  }).sort((x, y) => y.total - x.total || y.defNew - x.defNew || x.name.localeCompare(y.name));
};

// ---------------------------------------------------------------- build
const sprintEndsSoon = (sprint, T) => !!sprint.end && sprint.end >= T && daysBetween(T, sprint.end) <= 2;

const toSprint = (s) => ({ id: s.id, name: s.name, state: s.state, start: String(s.startDate || '').slice(0, 10), end: String(s.endDate || '').slice(0, 10), complete: String(s.completeDate || '').slice(0, 10), goal: s.goal || '' });

/**
 * The active sprint the way My Tracker knows it: its /api/sprints (the backend reads the board), else one direct board call for the
 * active sprint, else the full lookup. Replaces paging through every sprint of every board.
 */
export const currentSprint = async () => {
  const prefix = String(cfg().sprintPrefix || 'NGK Sprint').toLowerCase();
  try {
    const r = await fetch(`${TRACKER_API}/sprints`, { signal: AbortSignal.timeout(4000) });
    const a = ((await r.json()).data || []).filter((s) => s.state === 'active' && String(s.name).toLowerCase().startsWith(prefix)).pop();
    if (a) return toSprint(a);
  } catch { /* My Tracker not running: ask the board directly */ }
  try {
    const a = ((await jiraAgile('GET', `/board/${BOARD_ID}/sprint?state=active`)).values || []).filter((s) => String(s.name).toLowerCase().startsWith(prefix)).pop();
    if (a) return toSprint(a);
  } catch { /* fall through */ }
  return resolveSprint('current');
};

const sprintForWeek = async (w) => {
  const cur = await currentSprint();
  if (cur.start && cur.start <= w.to && (!cur.end || cur.end >= w.from)) return cur; // the usual case: the week is inside the current sprint
  const all = await listSprints(); // an older week: look it up
  const hit = all.filter((s) => { const st = String(s.startDate || '').slice(0, 10); const en = String(s.completeDate || s.endDate || '').slice(0, 10); return st && st <= w.to && (!en || en >= w.from); }).pop();
  if (hit) return { id: hit.id, name: hit.name, state: hit.state, start: String(hit.startDate || '').slice(0, 10), end: String(hit.endDate || '').slice(0, 10), complete: String(hit.completeDate || '').slice(0, 10), goal: hit.goal || '' };
  return resolveSprint('current');
};

/** mode: auto | weekly | sprint. auto = sprint report when today is a sprint-report Friday (or the active sprint ends within 2 days), else weekly. */
export const buildReport = async ({ mode = 'auto', week, sprintQ, getFlags, T = today(), profile = false }) => {
  let kind = mode; let sprint = null;
  if (mode === 'auto') {
    sprint = await currentSprint();
    kind = isDue(T).due || sprintEndsSoon(sprint, T) ? 'sprint' : 'weekly';
  }
  let w = null; let from; let to; let asOf;
  if (kind === 'sprint') {
    if (!sprint || sprintQ) sprint = !sprintQ || sprintQ === 'current' ? await currentSprint() : await resolveSprint(sprintQ);
    from = sprint.start; to = sprint.state === 'closed' && sprint.complete ? sprint.complete : (sprint.end || T);
    asOf = sprint.state === 'closed' && sprint.complete ? sprint.complete : (T < to ? T : to);
  } else {
    w = week ? weekById(week) : weekOf(T);
    from = w.from; to = w.to; asOf = T < w.to ? T : w.to;
    sprint = await sprintForWeek(w);
  }
  const n = sprintNumber(sprint);
  const conf = loadSprintConfig(n);

  // Each stage is timed (wall clock, Jira calls, MB read). With profile the stages run one after another, so the call counts are exact;
  // otherwise they overlap (faster) and the call counts are only approximate per stage.
  const timings = []; const t00 = Date.now();
  const timed = async (name, fn) => {
    const c0 = jiraStats.calls; const b0 = jiraStats.bytes; const t0 = Date.now();
    const v = await fn();
    timings.push({ stage: name, seconds: Math.round((Date.now() - t0) / 100) / 10, jiraCalls: jiraStats.calls - c0, mb: Math.round(((jiraStats.bytes - b0) / 1048576) * 10) / 10 });
    return v;
  };
  const stages = [
    ['sprint tickets', () => fetchSprintTickets(sprint, conf, asOf)],
    ['completed this week', () => (kind === 'weekly' ? safe(() => fetchCompletedIn(sprint, conf, from, asOf)) : Promise.resolve(null))],
    ['defects', () => safe(() => defectsIn({ from, to: asOf, T: asOf }))],
    ['clean-up', () => safe(() => fetchCleanup(asOf))],
  ];
  let results;
  if (profile) { results = []; for (const [name, fn] of stages) results.push(await timed(name, fn)); }
  else results = await Promise.all(stages.map(([name, fn]) => timed(name, fn)));
  const [rows, completedWeek, defects, cleanup] = results;
  const important = await timed('important tickets', () => safe(() => importantNotDone({ rows, getFlags, asOf })));
  const completed = kind === 'sprint' ? rows.filter((r) => isDoneBucket(r.bucket)) : (Array.isArray(completedWeek) ? completedWeek : []);
  const nb = (name) => rows.filter((r) => r.bucket === name).length;
  const doneN = rows.filter((r) => isDoneBucket(r.bucket)).length;
  const waitN = nb('Blocked / waiting');
  const status = { total: rows.length, done: doneN, waiting: waitN, notDone: rows.length - doneN - waitN, inProgress: nb('In progress') + nb('Returned by QA'), notStarted: nb('Not started') };
  const ctop = new Map();
  for (const r of completed) ctop.set(r.tenant, (ctop.get(r.tenant) || 0) + 1);
  const entry = {
    kind, id: idOf(kind, { week: w, sprintNo: n }), week: w?.id || null, from, to, asOf, generatedAt: new Date().toISOString(),
    sprint: { id: sprint.id, number: n, name: sprint.name, state: sprint.state, start: sprint.start, end: sprint.end, goal: sprint.goal || '' },
    types: conf.types,
    completed: { total: completed.length, ...byType(completed), error: completedWeek?.error || null },
    top5: rankBySize(completed), topTenants: [...ctop].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([name, count]) => ({ name, count })),
    releases: releaseCounts(from, to), defects, status, cleanup,
    important: Array.isArray(important) ? important : [], importantError: important?.error || null,
    tenants: buildTenants({ rows, completed, defects, important, T: asOf }),
    narrative: loadReport(idOf(kind, { week: w, sprintNo: n }))?.narrative ? { ...loadReport(idOf(kind, { week: w, sprintNo: n })).narrative, stale: true } : null,
  };
  entry.timings = { profile, totalSeconds: Math.round((Date.now() - t00) / 100) / 10, jiraCalls: jiraStats.calls, jiraWaitSeconds: Math.round(jiraStats.ms / 100) / 10, mb: Math.round((jiraStats.bytes / 1048576) * 10) / 10, stages: timings };
  fs.mkdirSync(STATUS_DIR, { recursive: true });
  fs.mkdirSync(JSON_DIR, { recursive: true });
  fs.writeFileSync(fileOf(entry.id, 'json'), JSON.stringify(entry, null, 2));
  writeShared(fileOf(entry.id, 'md'), entry.narrative && !entry.narrative.stale ? entry.narrative.text : renderReport(entry));
  return entry;
};

/**
 * Write into the shared (OneDrive) folder. macOS can refuse to overwrite a file that another app created there (EPERM, an access
 * attribute on the file), so on EPERM/EACCES the old file is removed and written again.
 */
const writeShared = (file, text) => {
  try { fs.writeFileSync(file, text); } catch (err) {
    if (!['EPERM', 'EACCES'].includes(err.code)) throw err;
    fs.unlinkSync(file); fs.writeFileSync(file, text);
  }
};

export const saveReportNarrative = (id, text) => {
  const e = loadReport(id);
  if (!e) throw new Error(`no stored report for ${id}; run build first`);
  e.narrative = { text, savedAt: new Date().toISOString(), forGeneratedAt: e.generatedAt, stale: false };
  fs.mkdirSync(JSON_DIR, { recursive: true });
  fs.writeFileSync(fileOf(id, 'json'), JSON.stringify(e, null, 2));
  writeShared(fileOf(id, 'md'), text);
  return e;
};

// ---------------------------------------------------------------- render
export const renderReport = (e) => {
  const weekly = e.kind === 'weekly';
  const unavailable = (x, what) => `${what} unavailable (${x?.error || 'not read'})`;
  const out = [weekly ? `# Weekly status — ${pretty(e.from)} – ${pretty(e.to)} (${e.week})` : `# Sprint report — ${e.sprint.name}`, '',
    `${weekly ? `Sprint: ${e.sprint.name}. ` : `${pretty(e.sprint.start)} – ${pretty(e.sprint.end)} · ${e.sprint.state}. `}As of ${pretty(e.asOf)}. Ready for QA or later counts as done; waiting/blocked is shown apart and is not counted as "not done".`, ''];

  const c = e.completed; const s = e.status; const r = e.releases; const d = e.defects; const cl = e.cleanup;
  const tt = e.topTenants.map((t) => `${t.name} ${t.count}`).join(' · ') || '-';
  const rel = `Software ${r.software} · Config ${r.config} · Content ${r.content} · Other ${r.other} (${r.total} release tickets dated this period, all tenants; ${r.released} released)`;
  const def = d && !d.error ? `${d.new} new · ${d.resolved} resolved · ${d.open} open overall` : unavailable(d, 'Defects');
  const st = `Done ${s.done} (${pct(s.done, s.total)}%) · Not done ${s.notDone} · Waiting/blocked ${s.waiting} (separate)`;
  const clean = cl && !cl.error ? `Waiting/blocked ${cl.waiting.total} (1 sprint ${cl.waiting.oneSprint} · 2 sprints ${cl.waiting.twoSprints} · 3+ sprints ${cl.waiting.threePlus}). Old tickets: ${cl.carriedReady} ready but stuck 4+ sprints (release or close) · ${cl.carriedNotReady} not ready after 4+ sprints · ${cl.stale60} quiet 60+ days` : unavailable(cl, 'Clean-up');
  out.push('## Summary', '', '| | |', '|---|---|',
    `| **Completed ${weekly ? 'this week' : 'in the sprint'}** | **${c.total}**: ${c.story} ${c.story === 1 ? 'Story' : 'Stories'} · ${c.fcr} Feature Change ${c.fcr === 1 ? 'Request' : 'Requests'} · ${c.par} Product Assistance ${c.par === 1 ? 'Request' : 'Requests'}${c.error ? ` (${c.error})` : ''} |`,
    `| **Top 3 tenants** (completed) | ${tt} |`,
    `| **Releases** | ${rel} |`,
    `| **Defects** | ${def} |`,
    `| **Status${weekly ? ' (sprint to date)' : ''}** | ${st} |`,
    `| **Clean-up** | ${clean} |`, '');

  out.push('### Top 5 completed (by effort, then size of the ask)', '');
  if (e.top5.length) out.push('| # | Ticket | Tenant | Type | Basis |', '|---|---|---|---|---|', ...e.top5.map((t, i) => `| ${i + 1} | ${L(t.key)} ${cell(trunc(t.summary, 70))} | ${t.tenant} | ${t.type} | ${t.basis} |`), '');
  else out.push('Nothing completed in the period.', '');

  out.push('### Defects: top 3 tenants', '');
  if (d && !d.error && d.top3.length) out.push('| Tenant | New | Open | Mainly |', '|---|---|---|---|', ...d.top3.map((t) => `| ${t.name} | ${t.new} | ${t.open} | ${cell(t.mainly)} (${t.keys.map(L).join(', ')}) |`), '');
  else out.push(d?.error ? `${unavailable(d, 'Defects')}.` : 'No new defects with a client in the period.', '');

  out.push('### Important tickets not done (top 10, defects excluded)', '');
  if (e.importantError) out.push(`${unavailable({ error: e.importantError }, 'Important tickets')}.`, '');
  else if (e.important.length) {
    const cap = 10;
    out.push('| | Ticket | Tenant | Status | Status update | Why it matters |', '|---|---|---|---|---|---|',
      ...e.important.slice(0, cap).map((t) => `| ${DOT[t.color]} | ${L(t.key)} ${cell(trunc(t.summary, 60))} | ${t.tenant} | ${t.status} | ${cell(t.update)}${t.flags.length ? ` ⚠ ${cell(t.flags.join(', '))}` : ''} | ${cell(trunc(t.why, 70))} |`),
      ...(e.important.length > cap ? [`| | _+${e.important.length - cap} more_ | | | | |`] : []), '');
  } else out.push('All important tickets are done.', '');

  const TOP = 15;
  const items = (list, max = 3) => { const shown = (list || []).slice(0, max).map((i) => `[${cell(i.text)}](${jiraUrl(i.key)})${i.note ? ` (${i.note})` : ''}`); const more = (list || []).length - max; return shown.length ? shown.join('; ') + (more > 0 ? `; …+${more}` : '') : '-'; };
  const withWork = e.tenants.filter((t) => t.total > 0);
  const main = withWork.slice(0, TOP); const rest = e.tenants.filter((t) => !main.includes(t));
  out.push('## By tenant', '', `What is done and what is open, from the ticket titles (Stories, Feature Change Requests and Product Assistance Requests ${weekly ? `done this week; open = worked in the sprint to date` : 'worked in the sprint'}), largest first. Top ${TOP} tenants; waiting/blocked tickets are only noted here and counted under Clean-up.`, '',
    '| Tenant | Done | Not done | Defects | Comment |', '|---|---|---|---|---|',
    ...main.map((t) => `| ${DOT[t.color]} **${t.name}** (${t.done} of ${t.total} done) | ${items(t.doneItems)} | ${items(t.openItems)} | ${t.defNew} new${t.defOpen != null ? ` / ${t.defOpen} open` : ''} | ${cell(t.status)} |`), '');
  if (rest.length) out.push(`**Smaller tenants:** ${rest.map((t) => (t.total ? `${t.name} (${t.done} of ${t.total} done${t.defNew ? `, ${t.defNew} new defect${t.defNew === 1 ? '' : 's'}` : ''})` : `${t.name} (defects only: ${t.defNew} new)`)).join(' · ')}`, '');

  out.push(`_Source: Jira and the release ledger${r.ledgerUpdated ? ` (updated ${String(r.ledgerUpdated).slice(0, 10)})` : ''}, ${e.generatedAt.slice(0, 10)}. Counted: ${e.types.join(', ')}; open tickets in the sprint (including roll-overs) plus Ready for QA / In QA / Done ones worked in the sprint (a status change, resolution or creation); tickets that only rolled over already at Ready for QA or above are old and left out. Release type comes from the release ticket's Component field (rules in lib/execreport.mjs, override in config.json "releaseTypes"); a release with several components counts in each type. Top 5 uses time booked, else the size of the ask (subtasks, links). Important tickets are starred in My Tracker, match a focus item by title, or are the Stories / Feature CRs with the most hours booked; their status update is the current status and Jira Updated date (no per-ticket history). Defect themes come from the title and component. "Quiet 60+ days" uses the Jira Updated date, which a bulk edit can reset, so check before closing._`);
  return out.join('\n');
};
