// "Repo updates": an AI-written, technical summary of what changed in the kiosk repos over a date range. The unit of change is the merged PR
// (its description, files and size, and the analysis the PR tab already has); Jira ticket titles, the commit messages and the build (tag) are context.
// Repos with builds but no PR data in the range are summarized from their commits and marked so. Text is scrubbed of secret-like strings and carries
// no author names. The checked answer is kept by a hash of what was sent, so the same data never costs a second call.
import crypto from 'node:crypto';
import { redactSecrets } from '../../../delivery/lib/reviews.mjs';
import { runClaude, parseModelJson } from '../../../delivery/lib/reviewgen.mjs';
import * as store from '../trends/store.js';
import { reposReport } from './service.js';

export const MODEL = 'sonnet';
const TIMEOUT_MS = 300000;
const PROMPT_VERSION = 2;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const safe = (s, n) => redactSecrets(clip(s, n)).text;

export const PROMPT = `You write the "what changed in the code" update for an engineering lead of a restaurant kiosk and ordering platform. On stdin is a JSON object: the date range and, per repo, the merged pull requests ("prs") in it. The pull request is the unit of change. Each has its number, title, description, a plain-language meaning, files (count, lines added and removed, the biggest files), risk, an analysis summary, the tenants named, and context: the Jira tickets it belongs to (key and title), commit messages, and the build (tag) it shipped in. Use the ticket titles and commit messages only to understand the pull request, never as the subject. A repo can also have "buildsWithoutPrs": builds (tags) in the range with no pull request data; for those only, work from the commit messages and say so. Answer with ONE JSON object and nothing else (no prose, no code fence): {"overview","repos":[{"repo","summary","changes":[{"what","prs","tickets","tenants"}],"risks"}]}.

- overview: two or three sentences on the main technical themes across all repos in this range.
- repos: one item per repo given, in the order given.
- summary: one or two sentences, technical: what the repo's pull requests changed together (components, behavior, fixes, refactors, dependencies).
- changes: the three to seven most important changes, most important first. Merge pull requests that are parts of one change. what: one sentence, at most 35 words, saying what changed technically (what code or behavior, and the effect). prs: the pull request numbers it comes from (numbers only; empty only for a change taken from buildsWithoutPrs). tickets: the ticket keys. tenants: the tenants it affects, only those named on stdin.
- risks: at most one short sentence on anything to verify (large change, many files, touching shared or payment code, a revert, a dependency bump), or an empty string.
Rules: use only what is on stdin; never invent a pull request, ticket, tenant, cause or number. Never quote a secret, token, password, card number or personal data. Do not name any person.`;

/** What is sent: per repo, the PRs with their context, and the builds that have no PR data. */
export const buildPacket = ({ from, to, repos, prs }) => {
  const names = [...new Set([...prs.map((p) => p.repo), ...repos.filter((b) => !b.buildOnly).map((b) => b.repo)])].sort();
  return {
    from, to,
    repos: names.map((repo) => {
      const mine = prs.filter((p) => p.repo === repo);
      const covered = new Set(mine.flatMap((p) => p.builds));
      return {
        repo,
        prs: mine.slice(0, 30).map((p) => ({
          number: p.number, title: safe(p.title, 160), description: safe(p.description, 300), meaning: safe(p.meaning, 240), risk: p.risk, tenants: p.tenants,
          files: p.files, analysis: p.analysis ? { summary: safe(p.analysis.summary, 240), how: p.analysis.how.map((x) => safe(x, 140)) } : null,
          tickets: p.tickets.map((t) => ({ key: t.key, title: safe(t.title, 120) })), commits: p.commits.slice(0, 5).map((c) => safe(c, 120)), build: p.builds[0] || null,
        })),
        buildsWithoutPrs: repos.filter((b) => b.repo === repo && !b.buildOnly && !covered.has(b.tag)).slice(0, 8).map((b) => ({
          tag: b.tag, day: b.day, tickets: b.tickets.slice(0, 10).map((t) => ({ key: t.key, title: safe(t.title, 100), tenants: t.tenants, commits: t.changes.slice(0, 4).map((c) => safe(c, 120)) })),
          otherCommits: b.other.slice(0, 4).map((c) => safe(c.subject, 120)),
        })).filter((b) => !mine.length || b.tickets.length || b.otherCommits.length),
      };
    }).filter((r) => r.prs.length || r.buildsWithoutPrs.length),
  };
};

export const packetHash = (packet, model = MODEL) => crypto.createHash('sha256').update(JSON.stringify({ v: PROMPT_VERSION, model, packet })).digest('hex');
const list = (v, n, len) => (Array.isArray(v) ? v : []).map((x) => safe(x, len)).filter(Boolean).slice(0, n);

/** The checked answer, or null when no repo has a usable summary. Unknown keys are dropped, texts are clipped, and PRs, tickets or tenants not on stdin are removed. */
export const parseSummary = (json, packet) => {
  const known = new Map(packet.repos.map((r) => [r.repo, r]));
  const out = (Array.isArray(json?.repos) ? json.repos : []).filter((r) => known.has(r?.repo)).map((r) => {
    const src = known.get(r.repo);
    const nums = new Set(src.prs.map((p) => p.number));
    const keys = new Set([...src.prs.flatMap((p) => p.tickets.map((t) => t.key)), ...src.buildsWithoutPrs.flatMap((b) => b.tickets.map((t) => t.key))]);
    const tenants = new Set([...src.prs.flatMap((p) => p.tenants), ...src.buildsWithoutPrs.flatMap((b) => b.tickets.flatMap((t) => t.tenants))]);
    return {
      repo: r.repo, summary: safe(r.summary, 320), risks: safe(r.risks, 200),
      changes: (Array.isArray(r.changes) ? r.changes : []).map((c) => ({
        what: safe(c?.what, 260),
        prs: (Array.isArray(c?.prs) ? c.prs : []).map((n) => Number(n)).filter((n) => nums.has(n)).slice(0, 8),
        tickets: list(c?.tickets, 6, 20).filter((k) => keys.has(k)), tenants: list(c?.tenants, 6, 30).filter((t) => tenants.has(t)),
      })).filter((c) => c.what).slice(0, 7),
    };
  }).filter((r) => r.summary);
  if (!out.length) return null;
  return { overview: safe(json?.overview, 500), repos: out };
};

const packetFor = async ({ from, to }) => {
  const rep = await reposReport({ from, to });
  return { packet: buildPacket({ from, to, repos: rep.repos, prs: rep.prs }), rep };
};

export const cachedSummary = async ({ from, to }) => {
  const { packet } = await packetFor({ from, to });
  if (!packet.repos.length) return null;
  const hit = store.getAi(packetHash(packet));
  return hit ? { ...hit.value, cached: true, model: hit.model, at: hit.createdAt } : null;
};

let busy = false;
/** Asks the model (unless this data was answered before) and keeps the checked answer. `claude` is replaced in tests. */
export const generateSummary = async ({ from, to, force = false, claude = runClaude, model = MODEL, now = () => new Date() }) => {
  const { packet } = await packetFor({ from, to });
  if (!packet.repos.length) return { ok: false, reason: 'No merged PRs or builds with code changes in these dates. Fetch the repos or the PRs first if you expect some.' };
  const hash = packetHash(packet, model);
  if (!force) { const hit = store.getAi(hash); if (hit) return { ok: true, ...hit.value, cached: true, model: hit.model, at: hit.createdAt }; }
  if (busy) return { ok: false, busy: true, reason: 'A summary is already being written.' };
  busy = true;
  try {
    const r = await claude({ prompt: PROMPT, input: JSON.stringify(packet), model, timeoutMs: TIMEOUT_MS });
    if (!r.ok) {
      const why = safe(r.reason || 'the model could not be reached', 200);
      return { ok: false, reason: /OAuth|authenticate|session expired|log ?in/i.test(why) ? 'The Claude CLI login on this Mac has expired. Open a terminal, run claude, type /login, then press Write AI summary again.' : why };
    }
    const parsed = parseSummary(parseModelJson(r.text), packet);
    if (!parsed) return { ok: false, reason: 'The model answered, but not in a usable form. Try again.' };
    const at = now().toISOString();
    store.putAi({ hash, kind: 'repo-updates', model, value: parsed, at });
    return { ok: true, ...parsed, cached: false, model, at };
  } finally { busy = false; }
};
