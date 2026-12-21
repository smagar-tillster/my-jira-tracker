// One Quick Analysis run: read the sprint and my tickets, find what is new, and group my open tickets. Jira, the model and the clock are passed in, so a run can be tested without any of them.
import fs from 'node:fs';
import { CONFIG_FILE } from '../../../delivery/lib/paths.mjs';
import { runClaude, parseModelJson } from '../../../delivery/lib/reviewgen.mjs';
import { redactSecrets } from '../../../delivery/lib/reviews.mjs';
import * as store from './store.js';
import {
  DEFAULT_SCHEDULE, bucketOf, isFE, isUnassigned, clientsOf, findNewKeys, priorityOf, fallbackGroups,
} from './rules.js';
import { GROUP_PROMPT, buildGroupInput, groupHash, resolveGroups } from './ai.js';

/** delivery/config.json "quickAnalysis": { startHour, endHour, intervalMinutes, weekdaysOnly, disabled, models: { group } }. */
export const quickConfig = () => {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).quickAnalysis || {}; } catch { /* no config: defaults */ }
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  return {
    schedule: {
      startHour: num(c.startHour, DEFAULT_SCHEDULE.startHour), endHour: num(c.endHour, DEFAULT_SCHEDULE.endHour),
      intervalMinutes: num(c.intervalMinutes, DEFAULT_SCHEDULE.intervalMinutes), weekdaysOnly: c.weekdaysOnly !== false,
    },
    disabled: c.disabled === true,
    models: { group: c.models?.group || 'sonnet' },
    timeoutMs: num(c.timeoutMs, 240000), readKeepDays: num(c.readKeepDays, 14),
  };
};

const snippet = (s, n = 280) => redactSecrets(String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)).text;

/** The parts of a Jira ticket the page needs. */
export const view = (i) => ({
  key: i.key, url: i.url, summary: i.summary, description: snippet(i.description), type: i.issueType, typeIcon: i.issueTypeIcon || null, status: i.status, bucket: bucketOf(i),
  assignee: isUnassigned(i) ? '' : i.assignee, client: i.client || '', clients: clientsOf(i), components: i.components || [],
  created: i.created, updated: i.updated, dueDate: i.dueDate || null, releaseDate: i.releaseDate && i.releaseDate !== 'NA' ? i.releaseDate : null,
});

const failReason = (r) => String(r?.reason || 'no answer').slice(0, 160);

export const runQuickAnalysis = async ({
  fetchSprint, fetchMine, feMembers, claude = runClaude, cfg = quickConfig(), now = () => new Date(),
}) => {
  const started = now();
  const startedIso = started.toISOString();
  const t0 = Date.now();
  store.startRun(startedIso);
  try {
    const [sprint, mine] = await Promise.all([fetchSprint(), fetchMine()]);
    const notes = [];
    const sprintByKey = new Map(sprint.map((i) => [i.key, i]));

    // 1. what is new: sprint tickets not seen at an earlier run
    const known = store.knownKeys();
    const { newKeys, baseline } = findNewKeys({ currentIssues: sprint, knownKeys: known, now: started });
    store.addKnown(sprint.map((i) => i.key), startedIso);
    store.addNew(newKeys, startedIso);
    if (baseline) notes.push('First run: tickets already in the sprint are taken as known. Only tickets created in the last 2 days count as new.');

    const keepSince = started.getTime() - cfg.readKeepDays * 86400000;
    // Only tickets before Ready for QA are shown, read or not: a done ticket has nothing left to review or place.
    const rows = store.newRows().filter((r) => sprintByKey.has(r.key) && bucketOf(sprintByKey.get(r.key)) !== 'done'
      && (!r.readAt || Date.parse(r.readAt) >= keepSince));
    const newTickets = rows.map((r) => ({ ...view(sprintByKey.get(r.key)), firstSeenAt: r.firstSeenAt, read: !!r.readAt, fe: isFE(sprintByKey.get(r.key)) }));
    const unreadKeys = new Set(rows.filter((r) => !r.readAt).map((r) => r.key));

    // 2. my open tickets, grouped by meaning with a next step and a priority (not the unread new ones, which are in section 1)
    const open = mine.filter((m) => bucketOf(m) !== 'done' && !unreadKeys.has(m.key));
    const openByKey = new Map(open.map((m) => [m.key, m]));
    let groups = null; let source = 'ai'; let newHash; let storedGroups;
    if (open.length) {
      const hash = groupHash(open, started);
      const prev = store.getState();
      if (prev.groupHash === hash && prev.groups) groups = prev.groups;
      else {
        const r = await claude({ prompt: GROUP_PROMPT, input: buildGroupInput(open, started), model: cfg.models.group, timeoutMs: cfg.timeoutMs });
        groups = r.ok ? resolveGroups(parseModelJson(r.text), open, started) : null;
        if (groups) { newHash = hash; storedGroups = groups; }
        else notes.push(`My tickets are grouped by client and date only: the model could not be used (${failReason(r)}).`);
      }
      if (!groups) { groups = fallbackGroups(open, started); source = 'rules'; }
    } else groups = [];
    const myGroups = groups.map((g) => ({
      title: g.title, priority: g.priority, why: g.why, action: g.action,
      tickets: g.keys.filter((k) => openByKey.has(k)).map((k) => ({ ...view(openByKey.get(k)), priority: priorityOf(openByKey.get(k), started) })),
    })).filter((g) => g.tickets.length);

    const report = {
      generatedAt: startedIso, durationSec: Math.round((Date.now() - t0) / 100) / 10, baseline,
      counts: { sprint: sprint.length, newUnread: unreadKeys.size, myOpen: open.length },
      newTickets,
      myTickets: { source, groups: myGroups }, notes,
    };
    store.finishRun({ status: 'ok', durationMs: Date.now() - t0, report, ...(newHash ? { groupHash: newHash, groups: storedGroups } : {}) });
    return { ok: true, report };
  } catch (e) {
    const error = String(e?.message || e).split('\n')[0].slice(0, 300);
    store.finishRun({ status: 'failed', error, durationMs: Date.now() - t0 });
    return { ok: false, error };
  }
};
