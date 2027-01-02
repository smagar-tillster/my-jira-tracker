import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { JiraIssue } from '../../types';
import DateChips from './DateChips';
import { bucketOf } from '../../utils/statusBuckets';
import { ChipTone, chipTone, DEFAULT_TONES } from '../../utils/dueBoard';
import { parseLocalDate } from '../../utils/dateUtils';
import { jiraApi, jiraIcon } from '../../services/api';
import { SLOTS, DateField, Tone, dayLabel, dayOf, byDateName, groupByTenant, groupNames, isDateColumn, missingDates, shortDesc, mondayOf, slotOf, sprintStartOf, todayDay, workingDays } from '../../utils/timeline';

// due is blue, planned UAT purple, release green; an overdue ticket turns its badges and line red; a done one is gray
const DUE: Record<Tone, string> = { planned: 'bg-blue-500', overdue: 'bg-red-500', done: 'bg-gray-400' };
const RELEASE: Record<Tone, string> = { planned: 'bg-green-500', overdue: 'bg-red-500', done: 'bg-gray-400' };
const UAT: Record<Tone, string> = { planned: 'bg-purple-500', overdue: 'bg-red-500', done: 'bg-gray-400' };
const LINE: Record<Tone, string> = { planned: 'bg-gray-300', overdue: 'bg-red-500', done: 'bg-gray-300' };
type Kind = 'due' | 'uat' | 'release';
const KINDS: Record<Kind, { label: string; letter: string; fill: Record<Tone, string> }> = {
  due: { label: 'Due', letter: 'D', fill: DUE },
  uat: { label: 'UAT', letter: 'U', fill: UAT },
  release: { label: 'Release', letter: 'R', fill: RELEASE },
};
const Badge = ({ letter, color }: { letter: string; color: string }) => (
  <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold leading-none text-white ${color}`}>{letter}</span>
);
const weekdayOf = (day: number) => new Date(day * 86400000).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
// the same rule as the Board's date chip, on the due date: done is Ready for QA and after
const chipOf = (i: JiraIssue): ChipTone => chipTone(parseLocalDate(i.dueDate), new Date(), bucketOf(i));
const toneOf = (i: JiraIssue): Tone => { const c = chipOf(i); return c === 'done' || c === 'overdue' ? c : 'planned'; };
const OPEN_UP_TO = 5;   // with more tenants than this, the cards start folded
const COLS = 'grid grid-cols-[minmax(14.4rem,24rem)_minmax(0,1fr)] gap-3 px-4';

const MISSING: [DateField, string][] = [['plannedUatDate', 'No UAT'], ['dueDate', 'No Due'], ['releaseDate', 'No Release']];

/**
 * Deliveries per group (the toolbar's Group By; Client to start with): each ticket is a line with a D badge on its due date, U on its planned UAT date and R on its release date, joined by a bar.
 * It draws whatever the toolbar filters leave. A date outside the shown weeks is an arrow at that edge.
 */
const TimelineView: React.FC<{ issues: JiraIssue[]; sprintIssues: JiraIssue[]; groupBy: keyof JiraIssue | null }> = ({ issues, sprintIssues, groupBy }) => {
  const today = todayDay();
  const [missing, setMissing] = useState<DateField[]>([]);
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const [tones, setTones] = useState<Set<ChipTone>>(new Set(DEFAULT_TONES));
  const undated = useMemo(() => missingDates(issues, missing), [issues, missing]);
  const toneCounts = useMemo(() => {
    const n: Record<ChipTone, number> = { aligned: 0, blocked: 0, done: 0, overdue: 0 };
    for (const i of undated) n[chipOf(i)]++;
    return n;
  }, [undated]);
  const shown = useMemo(() => undated.filter((i) => tones.has(chipOf(i))), [undated, tones]);
  const toggleTone = (t: ChipTone) => setTones((prev) => { const n = new Set(prev); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const groups = useMemo(() => {
    const made = groupByTenant(shown, (i) => groupNames(i, groupBy));
    return isDateColumn(groupBy) ? byDateName(made) : made;
  }, [shown, groupBy]);
  const toggleMissing = (f: DateField) => setMissing((m) => (m.includes(f) ? m.filter((x) => x !== f) : [...m, f]));
  const start = sprintStartOf(sprintIssues, today) ?? mondayOf(today);   // the two weeks of the current sprint
  const at = (day: number) => ((slotOf(day, start) + 0.5) / SLOTS) * 100;   // the middle of the day's column
  const clamp = (p: number) => Math.min(100, Math.max(0, p));
  const days = workingDays(start);
  const isOpen = (name: string) => toggled[name] ?? groups.length <= OPEN_UP_TO;
  const setAll = (open: boolean) => setToggled(Object.fromEntries(groups.map(([n]) => [n, open])));
  const todaySlot = slotOf(today, start);
  const grid = (
    <>
      {days.map((d, i) => <span key={d} className={`absolute inset-y-0 ${i === 5 ? 'border-l-2 border-gray-200' : i ? 'border-l border-gray-100' : ''}`} style={{ left: `${i * 10}%`, width: '10%' }} />)}
      {todaySlot >= 0 && todaySlot < SLOTS && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-blue-600" style={{ left: `${at(today)}%` }} />}
    </>
  );

  // The ticket column scrolls sideways as one: every row's cell has the width of the longest one and follows whichever is scrolled
  const root = useRef<HTMLDivElement>(null);
  const scrollX = useRef(0);
  const cells = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-ticket-cell]') ?? []);
  const follow = (e: React.UIEvent<HTMLDivElement>) => {
    const x = e.currentTarget.scrollLeft;
    if (x === scrollX.current) return;
    scrollX.current = x;
    for (const c of cells()) if (c !== e.currentTarget) c.scrollLeft = x;
  };
  useLayoutEffect(() => {
    root.current?.style.setProperty('--ticket-w', '0px');
    const widest = Math.max(0, ...cells().map((c) => (c.firstElementChild as HTMLElement).offsetWidth));
    root.current?.style.setProperty('--ticket-w', `${widest}px`);
    for (const c of cells()) c.scrollLeft = scrollX.current;   // a card just opened starts where the others are
  });

  const starred = (i: JiraIssue) => stars[i.key] ?? Boolean(i.important);
  const toggleStar = async (i: JiraIssue) => {
    const next = !starred(i);
    const set = (on: boolean) => { setStars((all) => ({ ...all, [i.key]: on })); i.important = on; };   // the ticket too, so the other views and the Imp filter agree
    set(next);
    try { await jiraApi.setIssueImportant(i.key, next); } catch { set(!next); }
  };

  /** The badges that share a spot, side by side; hovering shows their dates. */
  const marker = (p: number, marks: (readonly [Kind, number])[], tone: Tone) => {
    const text = marks.map(([k, d]) => `${KINDS[k].label} ${dayLabel(d)}`).join(' · ');
    const day = marks[0][1];
    const off = at(day) < 0 ? '‹' : at(day) > 100 ? '›' : '';
    const shift = p < 10 ? '' : p > 90 ? '-translate-x-full' : '-translate-x-1/2';   // keeps badges inside the axis at its ends
    return (
      <span key={p} tabIndex={0} aria-label={text} className={`group/m absolute top-1/2 -translate-y-1/2 ${shift} flex items-center gap-px outline-none`} style={{ left: `${p}%` }}>
        {off === '‹' && <span className="text-[11px] leading-none text-gray-500">‹</span>}
        {marks.map(([k]) => <Badge key={k} letter={KINDS[k].letter} color={KINDS[k].fill[tone]} />)}
        {off === '›' && <span className="text-[11px] leading-none text-gray-500">›</span>}
        <span className={`pointer-events-none absolute bottom-5 hidden group-hover/m:block group-focus/m:block whitespace-nowrap rounded-md bg-gray-900 text-white text-[11px] px-2 py-0.5 z-20 ${p > 80 ? 'right-0' : p < 20 ? 'left-0' : 'left-1/2 -translate-x-1/2'}`}>{text}</span>
      </span>
    );
  };

  return (
    <div ref={root} className="p-3 space-y-3">
      {/* controls and dates stay put while the tenants scroll under them */}
      <div className="sticky top-0 z-30 -mx-3 -mt-3 px-3 pt-3 pb-1 bg-gray-50 border-b border-gray-200 space-y-2">
        <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap">
          {MISSING.map(([field, text]) => {
            const on = missing.includes(field);
            return (
              <button key={field} onClick={() => toggleMissing(field)} aria-pressed={on}
                className={`px-3 py-1 rounded-full text-xs font-medium border ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
                {text} ({missingDates(issues, [field]).length})
              </button>
            );
          })}
          <div className="flex gap-0.5 p-0.5 bg-gray-100 rounded-xl">
            <button onClick={() => setAll(true)} aria-label="Expand all" title="Expand all" className="p-1 rounded-lg text-gray-600 hover:bg-white hover:text-blue-700 hover:shadow-sm">
              <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5 11.5 10" /></svg>
            </button>
            <button onClick={() => setAll(false)} aria-label="Collapse all" title="Collapse all" className="p-1 rounded-lg text-gray-600 hover:bg-white hover:text-blue-700 hover:shadow-sm">
              <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6 11.5 2.5M4.5 13.5 8 10 11.5 13.5" /></svg>
            </button>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-600">
            <DateChips tones={tones} counts={toneCounts} onToggle={toggleTone} />
          </div>
        </div>
        <div className={`${COLS} items-center rounded-xl bg-white border border-gray-200 shadow-sm py-1`}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="whitespace-nowrap text-xs font-semibold uppercase tracking-wide text-gray-500">{dayLabel(days[0])} – {dayLabel(days[SLOTS - 1])}</span>
            <span className="flex items-center gap-2 text-xs text-gray-600">
              {(Object.keys(KINDS) as Kind[]).map((k) => <span key={k} className="flex items-center gap-1"><Badge letter={KINDS[k].letter} color={KINDS[k].fill.planned} />{KINDS[k].label}</span>)}
            </span>
          </div>
          <div className="flex">
            {days.map((d, i) => {
              const isToday = i === todaySlot;
              return (
                <span key={d} aria-current={isToday ? 'date' : undefined} className={`flex-1 flex flex-col items-center leading-tight ${i === 5 ? 'border-l-2 border-gray-200' : ''}`}>
                  <span className={`text-[10px] uppercase tracking-wide ${isToday ? 'text-blue-700 font-semibold' : 'text-gray-400'}`}>{weekdayOf(d)}</span>
                  <span className={`inline-flex items-center justify-center min-w-6 h-6 px-1 rounded-full text-xs font-semibold ${isToday ? 'bg-blue-600 text-white shadow' : 'text-gray-700'}`}>{new Date(d * 86400000).getUTCDate()}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {groups.length === 0 && <p className="text-center text-gray-500 py-10 text-sm">No tickets to show.</p>}
      {groups.map(([name, list]) => {
        const open = isOpen(name);
        const overdue = list.filter((i) => toneOf(i) === 'overdue').length;
        return (
          <section key={name} className="border border-gray-200 rounded-xl bg-white">
            <button onClick={() => setToggled((t) => ({ ...t, [name]: !open }))} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2.5 text-left">
              <span className="text-gray-400 text-xs w-3">{open ? '▼' : '▶'}</span>
              <span className="text-sm font-semibold text-gray-900">{name}</span>
              <span className="text-xs rounded-full bg-gray-100 text-gray-600 px-2 py-0.5">{list.length}</span>
              {overdue > 0 && <span className="text-xs rounded-full bg-red-100 text-red-700 px-2 py-0.5">{overdue} overdue</span>}
            </button>
            {open && list.map((i) => {
              const due = dayOf(i.dueDate); const rel = dayOf(i.releaseDate); const uat = dayOf(i.plannedUatDate); const tone = toneOf(i);
              const marks = ([['due', due], ['uat', uat], ['release', rel]] as const).filter((m): m is readonly [Kind, number] => m[1] !== null);
              const spots = new Map<number, (readonly [Kind, number])[]>();
              for (const m of marks) spots.set(clamp(at(m[1])), [...(spots.get(clamp(at(m[1]))) ?? []), m]);
              const places = [...spots.keys()];
              return (
                <div key={i.key} className={`${COLS} items-center py-1 border-t border-gray-100 hover:bg-gray-50`}>
                  <div data-ticket-cell onScroll={follow} className="min-w-0 self-stretch -my-1 flex items-center overflow-x-auto overscroll-x-contain border-r border-indigo-200 shadow-[8px_0_8px_-8px_rgba(79,70,229,0.35)] [scrollbar-width:none]">
                  <div className="flex w-max shrink-0 items-center gap-2 pr-2 text-xs whitespace-nowrap" style={{ minWidth: 'var(--ticket-w)' }}>
                    <button onClick={() => toggleStar(i)} aria-pressed={starred(i)} aria-label="Important" title={starred(i) ? 'Remove Imp' : 'Mark Imp'}
                      className={`shrink-0 w-3 -mr-1 text-xs leading-none ${starred(i) ? 'text-amber-500' : 'text-gray-300 hover:text-amber-400'}`}>★</button>
                    {i.issueTypeIcon
                      ? <img src={jiraIcon(i.issueTypeIcon)} alt={i.issueType} title={i.issueType} className="shrink-0 w-4 h-4" />
                      : <span title={i.issueType} aria-label={i.issueType} className="shrink-0 w-4 h-4 rounded bg-gray-200 text-gray-600 text-[10px] font-semibold flex items-center justify-center">{i.issueType.charAt(0)}</span>}
                    <a href={i.url} target="_blank" rel="noreferrer" className="shrink-0 font-medium text-blue-700 hover:underline">{i.key}</a>
                    <span className={`flex-1 rounded px-1.5 py-0.5 text-gray-800 ${starred(i) ? 'bg-gradient-to-r from-amber-200 via-amber-100 to-amber-50/0' : ''}`} title={`${i.summary} · ${i.status}`}>{shortDesc(i.summary)}</span>
                  </div>
                  </div>
                  <div className="relative h-6">
                    {grid}
                    {places.length > 1 && (
                      <span className={`absolute top-1/2 -translate-y-1/2 h-1 rounded-full ${LINE[tone]}`} style={{ left: `${Math.min(...places)}%`, width: `${Math.max(...places) - Math.min(...places)}%` }} />
                    )}
                    {[...spots].map(([p, here]) => marker(p, here, tone))}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
};

export default TimelineView;
