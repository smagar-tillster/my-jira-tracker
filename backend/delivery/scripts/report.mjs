#!/usr/bin/env node
// Executive status report: one layout, two modes. Normal Friday = weekly report; sprint-end Friday = sprint report (see lib/execreport.mjs).
// Saved per week (2026-W48) or per sprint (sprint-230) in <reports root>/status as json + md.
// Usage: node report.mjs build [--mode auto|weekly|sprint] [--week 2026-W48] [--sprint 230] [--profile]   read Jira, save, print (default: auto)
//          --profile runs the Jira stages one after another so the timing per stage (seconds, calls, MB) is exact; always printed at the end
//        node report.mjs show [--week W | --sprint N]      print the saved report (polished text if saved, else the draft)
//        node report.mjs list                              saved reports
//        node report.mjs narrative <id> --file <path>      save polished text for an id (2026-W48 or sprint-230)
//        node report.mjs which                             which mode "auto" would pick today
//        node report.mjs where                             folder where reports are stored
import fs from 'node:fs';
import { parseArgs, today } from '../lib/jira.mjs';
import { buildReport, loadReport, listReports, renderReport, saveReportNarrative, currentSprint, STATUS_DIR, JSON_DIR } from '../lib/execreport.mjs';
import { resolveSprint, isDue, sprintNumber } from '../lib/sprintreport.mjs';
import { weekOf, addDays } from '../lib/weeks.mjs';
import { getFlags } from './flag.mjs';

const a = parseArgs(process.argv.slice(2));
const [cmd, ...rest] = a._;
const T = today();
const mode = a.mode && a.mode !== true ? String(a.mode) : (a.sprint && a.sprint !== true ? 'sprint' : (a.week && a.week !== true ? 'weekly' : 'auto'));
// Like weekly.mjs: with no --week, a Monday reads as last week (this week has barely started).
const weekArg = a.week && a.week !== true ? String(a.week) : (mode !== 'sprint' && new Date(`${T}T12:00:00`).getDay() === 1 ? weekOf(addDays(T, -3)).id : null);
const sprintQ = a.sprint && a.sprint !== true ? String(a.sprint) : null;
const show = (e) => console.log(e.narrative && !e.narrative.stale ? e.narrative.text : `${e.narrative?.stale ? '_(An earlier polished version exists but the facts were rebuilt since.)_\n\n' : ''}${renderReport(e)}`);

if (cmd === 'build') {
  const e = await buildReport({ mode, week: weekArg, sprintQ, getFlags, T, profile: !!a.profile });
  console.log(renderReport(e));
  console.log(`\n_Saved ${e.id} (${e.kind} report): ${e.id}.md in ${STATUS_DIR}, data in ${JSON_DIR}._`);
  const t = e.timings;
  console.log(`\nTiming${t.profile ? ' (profile: stages run one after another)' : ''}: ${t.totalSeconds}s total, ${t.jiraCalls} Jira calls, ${t.jiraWaitSeconds}s waiting on Jira, ${t.mb} MB read.`);
  for (const s of t.stages) console.log(`  ${s.stage.padEnd(24)} ${String(s.seconds).padStart(6)}s  ${String(s.jiraCalls).padStart(3)} calls  ${s.mb} MB`);
} else if (cmd === 'show') {
  let id = rest[0];
  if (!id && sprintQ) id = `sprint-${sprintNumber(await resolveSprint(sprintQ))}`;
  if (!id) id = weekArg || weekOf(T).id;
  const e = loadReport(id);
  if (!e) console.log(`No stored report for ${id}. Run: report.mjs build ${/^sprint-/.test(id) ? `--sprint ${id.slice(7)}` : `--week ${id}`}`); else show(e);
} else if (cmd === 'list') {
  const ids = listReports();
  console.log(ids.length ? ids.map((id) => { const e = loadReport(id); return `- ${id} (${e.kind}, ${e.from} to ${e.to}): ${e.completed.total} completed, ${e.status.done} of ${e.status.total} done${e.narrative && !e.narrative.stale ? ', polished' : ''}`; }).join('\n') : 'No reports yet. Run: report.mjs build');
} else if (cmd === 'narrative') {
  const id = rest[0]; const file = a.file && a.file !== true ? String(a.file) : null;
  if (!id || !file) { console.error('Usage: report.mjs narrative <2026-W48|sprint-230> --file <path>'); process.exit(2); }
  saveReportNarrative(id, fs.readFileSync(file, 'utf8'));
  console.log(`Saved the polished report for ${id}.`);
} else if (cmd === 'which') {
  const sp = await currentSprint();
  const r = isDue(T);
  const soon = sp.end && sp.end >= T && Math.round((Date.parse(`${sp.end}T12:00:00`) - Date.parse(`${T}T12:00:00`)) / 86400000) <= 2;
  console.log(`${r.due || soon ? 'Sprint report' : 'Weekly report'} today (${T}): sprint ${sp.name} ends ${sp.end}; sprint-report Friday: ${r.due ? 'yes' : `no (next ${r.nextDue})`}.`);
} else if (cmd === 'where') {
  console.log(`Reports (.md): ${STATUS_DIR}\nData (.json, local): ${JSON_DIR}`);
} else {
  console.error('Commands: build | show | list | narrative | which | where  (see the header of report.mjs)');
  process.exit(2);
}
