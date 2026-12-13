import { useCallback, useEffect, useMemo, useState } from 'react';
import { changesApi, RepoBuildsReport, RepoPr, RepoSummary } from '../../services/api';
import { Modal, dayLabel } from './shared';
import { BuildCard, Fold } from './RepoBuilds';

const JIRA = 'https://tillster.atlassian.net/browse/';

/** What changed in the kiosk repos for the dates of the PR list: an AI-written technical summary (written when asked, kept for the same builds) and the builds behind it. */
export default function RepoUpdatesModal({ from, to, onClose }: { from: string; to: string; onClose: () => void }) {
  const [builds, setBuilds] = useState<RepoBuildsReport | null>(null);
  const [summary, setSummary] = useState<RepoSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchNote, setFetchNote] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try { const [b, s] = await Promise.all([changesApi.repos(from, to), changesApi.repoSummary(from, to)]); setBuilds(b); setSummary(s); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the repo updates'); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const write = async (force: boolean) => {
    setWriting(true); setError(null);
    try { setSummary(await changesApi.writeRepoSummary(from, to, force)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not write the summary'); }
    finally { setWriting(false); }
  };
  const fetchRepos = async () => {
    setFetching(true); setFetchNote(null);
    try { const r = await changesApi.fetchRepos(); setFetchNote(r.errors.length ? `${r.errors.length} repo(s) could not be fetched: ${r.errors.slice(0, 3).join('; ')}` : 'Repos fetched.'); await load(); }
    catch (e) { setFetchNote(e instanceof Error ? e.message : 'Could not fetch the repos'); }
    finally { setFetching(false); }
  };

  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof builds>['repos']>();
    for (const b of builds?.repos || []) (m.get(b.repo) || m.set(b.repo, []).get(b.repo)!).push(b);
    return [...m.entries()];
  }, [builds]);
  const toggle = (k: string) => setOpen(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const prGroups = useMemo(() => {
    const m = new Map<string, RepoPr[]>();
    for (const p of builds?.prs || []) (m.get(p.repo) || m.set(p.repo, []).get(p.repo)!).push(p);
    return [...m.entries()];
  }, [builds]);
  const prUrl = (repo: string, n: number) => builds?.prs.find(p => p.repo === repo && p.number === n)?.url;
  const span = from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;
  const withCode = (builds?.prs.length || 0) + (builds?.repos || []).filter(b => !b.buildOnly).length;

  return (
    <Modal title="Repo updates" subtitle={`${span} · ${builds?.prs.length ?? 0} merged PR${builds?.prs.length === 1 ? '' : 's'} in ${prGroups.length} repo${prGroups.length === 1 ? '' : 's'} · ${builds?.repos.length ?? 0} build${builds?.repos.length === 1 ? '' : 's'}`} onClose={onClose}>
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => write(!!summary)} disabled={writing || withCode === 0}
          title={withCode === 0 ? 'No builds with code changes in these dates' : 'Writes a technical summary of these builds with the model. Kept for the same builds.'}
          className="px-3 py-1.5 rounded-lg text-sm bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed">
          {writing ? '⏳ Writing…' : summary ? '✨ Write again' : '✨ Write AI summary'}
        </button>
        <button onClick={fetchRepos} disabled={fetching} title="Runs git fetch on every kiosk repo so the newest builds are included. Can take a minute or two."
          className="px-3 py-1.5 rounded-lg text-sm bg-white ring-1 ring-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-60">{fetching ? '⏳ Fetching repos…' : '↻ Fetch latest builds'}</button>
        {fetchNote && <span className="text-xs text-gray-600">{fetchNote}</span>}
      </div>
      {error && <div className="px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200 rounded">❌ {error}</div>}
      {loading && !builds && <p className="text-gray-500">Loading…</p>}

      {summary && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 space-y-3">
          <p className="text-sm text-gray-900">{summary.overview}</p>
          {summary.repos.map(r => (
            <div key={r.repo}>
              <h4 className="text-sm font-semibold text-gray-900">{r.repo}</h4>
              <p className="text-sm text-gray-700">{r.summary}</p>
              <ul className="mt-1 space-y-1">
                {r.changes.map(c => (
                  <li key={c.what} className="text-sm text-gray-800 flex gap-2"><span className="text-gray-400">•</span>
                    <span>{c.what}
                      {c.prs.map(n => { const u = prUrl(r.repo, n); return u ? <a key={n} href={u} target="_blank" rel="noreferrer" className="ml-1.5 text-xs text-gray-700 hover:underline font-medium">PR #{n}</a> : <span key={n} className="ml-1.5 text-xs text-gray-500">PR #{n}</span>; })}
                      {c.tickets.map(k => <a key={k} href={`${JIRA}${k}`} target="_blank" rel="noreferrer" className="ml-1.5 text-xs text-blue-600 hover:underline font-medium">{k}</a>)}
                      {c.tenants.map(t => <span key={t} className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">{t}</span>)}
                    </span></li>
                ))}
              </ul>
              {r.risks && <p className="text-xs text-amber-800 mt-1">⚠ {r.risks}</p>}
            </div>
          ))}
          <p className="text-[11px] text-gray-500">Written by {summary.model}{summary.at ? ` · ${new Date(summary.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}{summary.cached ? ' · saved' : ''}. Check the tickets before relying on it.</p>
        </div>
      )}
      {!summary && !loading && withCode > 0 && <p className="text-sm text-gray-500">No AI summary for these builds yet. Press “Write AI summary”.</p>}

      {builds && builds.missingDays.length > 0 && (
        <p className="text-xs px-3 py-2 rounded bg-amber-50 text-amber-900 border border-amber-200">No PR data was captured for {builds.missingDays.map(dayLabel).join(', ')}. For those days the summary can only use commits from builds. Run the report or “Fetch PRs” to fill them in.</p>
      )}
      {prGroups.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Merged PRs</h4>
          <div className="space-y-2">
            {prGroups.map(([repo, list]) => (
              <Fold key={repo} open={open.has(`pr:${repo}`)} onToggle={() => toggle(`pr:${repo}`)} title={repo}
                right={<span className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">{list.length} PR{list.length === 1 ? '' : 's'}</span>}>
                <ul className="divide-y divide-gray-100">
                  {list.map(p => (
                    <li key={p.id} className="py-2">
                      <div className="flex items-start gap-2 flex-wrap">
                        <a href={p.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-blue-700 hover:underline">#{p.number} {p.title.replace(/^[A-Z][A-Z0-9]+-\d+\s*[:-]?\s*/, '')}</a>
                        {p.tenants.map(t => <span key={t} className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">{t}</span>)}
                        {p.risk && p.risk !== 'low' && <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{p.risk} risk</span>}
                        <span className="ml-auto text-xs text-gray-500">{p.files.count} file{p.files.count === 1 ? '' : 's'} · +{p.files.add}/−{p.files.del}{p.builds[0] ? ` · ${p.builds[0]}` : ''}</span>
                      </div>
                      {p.description && <p className="text-xs text-gray-600 mt-0.5">{p.description}</p>}
                      {p.tickets.length > 0 && <p className="text-xs text-gray-500 mt-0.5">{p.tickets.map(t => <span key={t.key} className="mr-2"><a href={t.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{t.key}</a>{t.title ? ` ${t.title}` : ''}</span>)}</p>}
                    </li>
                  ))}
                </ul>
              </Fold>
            ))}
          </div>
        </div>
      )}
      {builds && groups.length === 0 && <p className="text-gray-500">{builds.prs.length === 0 ? <>No merged PRs or builds in these dates across {builds.repoCount} repos. Try “Fetch latest builds”.</> : null}</p>}
      {groups.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">Builds (tags), for reference</h4>
          <div className="space-y-2">
            {groups.map(([repo, list]) => (
              <Fold key={repo} open={open.has(`repo:${repo}`)} onToggle={() => toggle(`repo:${repo}`)} title={repo}
                right={<span className="text-xs font-medium px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">{list.length} build{list.length === 1 ? '' : 's'}</span>}>
                {list.map(b => <BuildCard key={`${b.repo}-${b.tag}`} b={b} open={open} onToggle={toggle} />)}
              </Fold>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
