import { useMemo, useState } from 'react';
import { DeliveryRelease } from '../../services/api';
import { Modal, Section, TicketLink, dayLabel } from './shared';
import { CONTENT_GROUPS, ComponentLine, TenantSummary, buildInsights, buildReleaseSummary } from './releaseSummary';

const chips = (list: ComponentLine[]) => list.map(c => `${c.name}${c.version ? ` (${c.version})` : ''}`).join(', ');

/** The collapsed line of a tenant: how many deployments, and the days. */
const headline = (t: TenantSummary) => {
  const days = [...new Set(t.entries.map(e => e.date))];
  const released = t.entries.filter(e => e.released).length;
  return `${t.entries.length} deployment${t.entries.length === 1 ? '' : 's'} · ${released} released · ${days.map(dayLabel).join(', ')}`;
};

/** Short report of what was deployed, by tenant and day. Tenants start collapsed; open one to see its release tickets, software and content. */
export default function ReleaseSummaryModal({ rows, range, onClose }: { rows: DeliveryRelease[]; range: { from: string; to: string } | null; onClose: () => void }) {
  const tenants = useMemo(() => buildReleaseSummary(rows), [rows]);
  const ins = useMemo(() => buildInsights(rows), [rows]);
  const [allSw, setAllSw] = useState(false);
  const span = range ? (range.from === range.to ? dayLabel(range.from) : `${dayLabel(range.from)} – ${dayLabel(range.to)}`) : '';
  return (
    <Modal title="Release summary" subtitle={`${span} · ${tenants.length} tenant${tenants.length === 1 ? '' : 's'} · ${rows.length} release ticket${rows.length === 1 ? '' : 's'}`} onClose={onClose}>
      {tenants.length === 0 && <p className="text-gray-500">No releases for these dates and filters.</p>}
      {tenants.length > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {([['Releases', ins.totals.releases, 'bg-blue-50 text-blue-800'], ['Tenants', ins.totals.tenants, 'bg-indigo-50 text-indigo-800'],
               ['Released', `${ins.totals.released}/${ins.totals.releases}`, ins.totals.pending ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-800'], ['Tickets', ins.totals.tickets, 'bg-gray-100 text-gray-800']] as const).map(([label, v, tone]) => (
              <div key={label} className={`rounded-lg px-3 py-2 ${tone}`}><div className="text-xl font-semibold leading-tight">{v}</div><div className="text-xs">{label}</div></div>
            ))}
          </div>
          <ul className="space-y-1">{ins.highlights.map(h => <li key={h} className="flex gap-2"><span className="text-gray-400">•</span><span>{h}</span></li>)}</ul>

          {ins.attention.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-800 mb-1">Needs attention ({ins.attention.length})</h4>
              <ul className="text-sm text-amber-900 space-y-0.5">{ins.attention.slice(0, 8).map(a => <li key={a.text}>{a.text}{a.key && <> · <TicketLink k={a.key} url={a.url} /></>}</li>)}
                {ins.attention.length > 8 && <li className="text-xs">…and {ins.attention.length - 8} more</li>}</ul>
            </div>
          )}

          {ins.software.length > 0 && (
            <Section title="Software rolled out">
              <ul className="space-y-1">
                {(allSw ? ins.software : ins.software.slice(0, 6)).map(s => (
                  <li key={`${s.name}|${s.version}`} className="flex items-baseline gap-2 flex-wrap">
                    <span className="font-medium">{s.name}{s.version ? ` ${s.version}` : ''}</span>
                    <span className="text-xs text-gray-500">{s.tenants.length} tenant{s.tenants.length === 1 ? '' : 's'}</span>
                    <span className="text-xs text-gray-600">{s.tenants.slice(0, 8).join(', ')}{s.tenants.length > 8 ? ` +${s.tenants.length - 8}` : ''}</span>
                  </li>
                ))}
              </ul>
              {ins.software.length > 6 && <button onClick={() => setAllSw(v => !v)} className="text-xs text-blue-700 hover:underline mt-1">{allSw ? 'Show fewer' : `Show all ${ins.software.length}`}</button>}
            </Section>
          )}

          {ins.shipped.length > 0 && (
            <Section title="What shipped">
              <div className="space-y-1.5">
                {ins.shipped.map(g => (
                  <details key={g.type} className="group rounded-lg border border-gray-200" open={g.type === 'Software'}>
                    <summary className="px-3 py-1.5 bg-gray-50 cursor-pointer select-none flex items-center gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-gray-500 transition-transform group-open:rotate-90">▶</span><span className="font-medium">{g.type}</span>
                      <span className="text-xs text-gray-500">{g.items.length} ticket{g.items.length === 1 ? '' : 's'}</span>
                    </summary>
                    <ul className="divide-y divide-gray-100 border-t border-gray-200">
                      {g.items.map(i => (
                        <li key={i.key} className="px-3 py-1.5 text-sm">
                          <TicketLink k={i.key} url={i.url ?? null} /> <span className="text-gray-800">{i.title}</span>
                          <span className="ml-1.5">{i.tenants.slice(0, 6).map(t => <span key={t} className="mr-1 text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">{t}</span>)}{i.tenants.length > 6 && <span className="text-xs text-gray-500">+{i.tenants.length - 6}</span>}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            </Section>
          )}

          <Section title="By tenant">
            <p className="text-xs text-gray-500 -mt-1 mb-1.5">Each deployment with its tickets, software and content.</p>
          </Section>
        </>
      )}
      {tenants.map(t => (
        <details key={t.tenant} className="group border border-gray-200 rounded-lg overflow-hidden">
          <summary className="px-3 py-2 bg-gray-50 cursor-pointer select-none flex items-center gap-2 hover:bg-gray-100 [&::-webkit-details-marker]:hidden">
            <span className="text-gray-500 transition-transform group-open:rotate-90">▶</span>
            <span className="font-semibold text-gray-800">{t.tenant}</span>
            <span className="text-xs text-gray-500">{headline(t)}</span>
          </summary>
          <ul className="divide-y divide-gray-100 border-t border-gray-200">
            {t.entries.map(e => {
              const content = CONTENT_GROUPS.filter(g => e.content[g].length > 0);
              return (
                <li key={`${e.date}|${e.env}`} className="px-3 py-2 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium">{dayLabel(e.date)}</span>
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${/PROD/i.test(e.env) ? 'bg-orange-100 text-orange-800' : 'bg-sky-100 text-sky-800'}`}>{e.env || '—'}</span>
                    <span className={`text-xs ${e.released ? 'text-green-700' : 'text-red-600 font-medium'}`}>{e.released ? 'Released' : 'Not released yet'}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Release ticket: </span>
                    {e.tickets.length === 0 ? <span className="text-red-600">none yet</span>
                      : e.tickets.map((k, i) => <span key={k.key}>{i > 0 && ', '}<TicketLink k={k.key} url={k.url} />{k.status && <span className="text-xs text-gray-500"> {k.status}</span>}</span>)}
                  </div>
                  <div><span className="text-gray-500">Software: </span>{e.software.length ? chips(e.software) : <span className="text-gray-400">none</span>}</div>
                  <div>
                    <span className="text-gray-500">Content: </span>
                    {content.length === 0 ? <span className="text-gray-400">none</span>
                      : content.map((g, i) => <span key={g}>{i > 0 && ' · '}<b>{g}</b> {chips(e.content[g])}</span>)}
                  </div>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </Modal>
  );
}
