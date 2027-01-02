import axios from 'axios';
import { trendQuery, defectQuery } from '../utils/trendsChart';
import { JiraIssue, Accomplishment, CreateAccomplishmentPayload, JiraSprint } from '../types';

// Default to the backend on whatever host served this page, so the app works from any IP/hostname.
const API_URL =
  import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:3050/api`;

const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const jiraApi = {
  /**
   * Fetch all issues
   * @param useMock - Use mock data if true
   */
  getIssues: async (useMock: boolean = false): Promise<JiraIssue[]> => {
    try {
      const response = await apiClient.get('/issues', {
        params: { 
          useMock: useMock ? 'true' : 'false',
        },
      });
      return response.data.data || [];
    } catch (error) {
      console.error('Error fetching issues:', error);
      throw error;
    }
  },

  /**
   * Fetch issues from a specific filter
   */
  getIssuesFromFilter: async (filterId: string): Promise<JiraIssue[]> => {
    try {
      const response = await apiClient.get(`/issues/filter/${filterId}`);
      return response.data.data || [];
    } catch (error) {
      console.error('Error fetching filter issues:', error);
      throw error;
    }
  },

  /**
   * Get filter IDs configuration
   */
  getFilterConfig: async (): Promise<{ sprint: string; me: string }> => {
    try {
      const response = await apiClient.get('/config/filters');
      return response.data.data || { sprint: '', me: '' };
    } catch (error) {
      console.error('Error fetching filter config:', error);
      return { sprint: '60259', me: '47216' };
    }
  },

  /**
   * Health check
   */
  checkHealth: async (): Promise<boolean> => {
    try {
      const response = await apiClient.get('/health');
      return response.data.success;
    } catch (error) {
      console.error('Health check failed:', error);
      return false;
    }
  },

  /**
   * Get all tags
   */
  getAllTags: async (): Promise<Record<string, string[]>> => {
    try {
      const response = await apiClient.get('/tags');
      return response.data.data || {};
    } catch (error) {
      console.error('Error fetching tags:', error);
      throw error;
    }
  },

  /**
   * Get all unique tags
   */
  getUniqueTags: async (): Promise<string[]> => {
    try {
      const response = await apiClient.get('/tags/unique');
      return response.data.data || [];
    } catch (error) {
      console.error('Error fetching unique tags:', error);
      throw error;
    }
  },

  /**
   * Set tags for an issue
   */
  setIssueTags: async (issueKey: string, tags: string[]): Promise<void> => {
    try {
      await apiClient.put(`/tags/${issueKey}`, { tags });
    } catch (error) {
      console.error('Error setting tags:', error);
      throw error;
    }
  },

  /**
   * Get all important flags
   */
  getAllImportantFlags: async (): Promise<Record<string, boolean>> => {
    try {
      const response = await apiClient.get('/important');
      return response.data.data || {};
    } catch (error) {
      console.error('Error fetching important flags:', error);
      throw error;
    }
  },

  /**
   * Set important flag for an issue
   */
  setIssueImportant: async (issueKey: string, important: boolean): Promise<void> => {
    try {
      await apiClient.put(`/important/${issueKey}`, { important });
    } catch (error) {
      console.error('Error setting important flag:', error);
      throw error;
    }
  },

  getAllMyDayFlags: async (): Promise<Record<string, boolean>> => {
    try {
      const response = await apiClient.get('/myday');
      return response.data.data || {};
    } catch (error) {
      console.error('Error fetching my day flags:', error);
      throw error;
    }
  },

  setIssueMyDay: async (issueKey: string, myDay: boolean): Promise<void> => {
    try {
      await apiClient.put(`/myday/${issueKey}`, { myDay });
    } catch (error) {
      console.error('Error setting my day flag:', error);
      throw error;
    }
  },

  /**
   * Get all FE Team membership flags
   */
  getAllFETeamFlags: async (): Promise<Record<string, boolean>> => {
    try {
      const response = await apiClient.get('/feteam');
      return response.data.data || {};
    } catch (error) {
      console.error('Error fetching FE team flags:', error);
      throw error;
    }
  },

  /**
   * Set FE Team membership for an assignee
   */
  setFETeamMember: async (assignee: string, isMember: boolean): Promise<void> => {
    try {
      await apiClient.put(`/feteam/${encodeURIComponent(assignee)}`, { isMember });
    } catch (error) {
      console.error('Error setting FE team membership:', error);
      throw error;
    }
  },

  /**
   * List active + future sprints (numbered "NGK Sprint ..." track) for the Jira Filter dropdown
   */
  getSprints: async (): Promise<JiraSprint[]> => {
    try {
      const response = await apiClient.get('/sprints');
      return response.data.data || [];
    } catch (error) {
      console.error('Error fetching sprints:', error);
      throw error;
    }
  },

  /**
   * Fetch issues for one or more specific sprints (replaces the default current-sprint filter)
   */
  getIssuesBySprints: async (sprintNames: string[]): Promise<JiraIssue[]> => {
    try {
      const response = await apiClient.get('/issues/by-sprints', {
        params: { sprints: sprintNames.join(',') },
      });
      return response.data.data || [];
    } catch (error) {
      console.error('Error fetching issues by sprints:', error);
      throw error;
    }
  },

  /**
   * Get the client -> region mapping (unmapped clients default to 'Other' on the frontend)
   */
  getClientRegions: async (): Promise<Record<string, string>> => {
    try {
      const response = await apiClient.get('/regions');
      return response.data.data || {};
    } catch (error) {
      console.error('Error fetching client regions:', error);
      throw error;
    }
  },

  /**
   * Set (or clear, with an empty string) the region for a client
   */
  setClientRegion: async (client: string, region: string): Promise<void> => {
    try {
      await apiClient.put(`/regions/${encodeURIComponent(client)}`, { region });
    } catch (error) {
      console.error('Error setting client region:', error);
      throw error;
    }
  },
};

// ── Accomplishments API ───────────────────────────────────────────────────────
export const accomplishmentsApi = {
  getAll: async (filters?: { sprint?: string; category?: string; type?: string }): Promise<Accomplishment[]> => {
    const response = await apiClient.get('/accomplishments', { params: filters || {} });
    return response.data.data || [];
  },

  getSprints: async (): Promise<string[]> => {
    const response = await apiClient.get('/accomplishments/sprints');
    return response.data.data || [];
  },

  create: async (payload: CreateAccomplishmentPayload): Promise<Accomplishment> => {
    const response = await apiClient.post('/accomplishments', payload);
    return response.data.data;
  },

  update: async (id: string, updates: Partial<CreateAccomplishmentPayload>): Promise<Accomplishment> => {
    const response = await apiClient.put(`/accomplishments/${id}`, updates);
    return response.data.data;
  },

  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/accomplishments/${id}`);
  },
};

// ── Release & PRs reports API ────────────────────────────────────────────────
export interface DeliveryTicket {
  key: string | null; url: string | null; label: string | null; summary: string; status: string; statusCategory: string;
  ready: boolean; assignee: string; component: string; version: string; notes: string;
}
export interface DeliveryRelease {
  id: string; key: string | null; url: string | null; title: string; tenant: string; tenants: string[]; date: string; env: string; envFlags: string[];
  status: string; statusCategory: string; released: boolean; assignee: string; what: string; summary: string;
  components: { name: string; version: string }[]; tickets: DeliveryTicket[]; notes: string; notReady: number; ready: boolean; noReleaseTicket?: boolean;
}
export interface DeliveryDependency { type: string; tone: 'ok' | 'warn' | 'info'; text: string; url?: string }
export interface DeliveryPr {
  id: string; repo: string; component: string; number: number; url: string; title: string; line1: string; line2: string; author: string; mergedAt: string | null; day: string | null;
  keys: string[]; tickets: { key: string; summary: string; url: string; type?: string }[]; tenants: string[]; risk: 'low' | 'medium' | 'high' | null;
  analysis: { summary: string; how: string[]; dependencies: string[]; confirm: string[]; risk: string; basis: string; generatedAt: string; ai?: boolean } | null;
  dependsOn: DeliveryDependency[]; files: { name: string; add: number; del: number }[];
  rulesOnly: boolean; aiRecommended: boolean; tier: 'simple' | 'standard' | 'complex' | null; tierWhy: string;
  open: boolean; isDraft: boolean; createdAt: string | null; updatedAt: string | null; reviewDecision: string;
  /** One short line on what changed, and where it came from: an AI-assisted reading, the PR description, the ticket, or just the title. */
  meaning?: string; meaningSource?: 'analysis' | 'pr-description' | 'ticket' | 'title';
  /** The Jira ticket is a Defect, Bug or Incident. */
  defectFix?: boolean;
  /** Release tickets that carry this PR's ticket, newest first, and the furthest they got. */
  shipped?: { key: string; tenant: string; env: string; date: string; released: boolean; status: string }[];
  shippedState?: 'prod' | 'uat' | 'planned' | 'none';
  /** The link is by ticket and the ticket also has PRs in other repos, so this PR may not be in every release listed. */
  shippedApprox?: boolean;
}
export interface AnalyzeJob { id: string; state: 'running' | 'done' | 'queued' | 'failed'; startedAt: string; finishedAt: string | null; message: string }
export interface DeliveryMeta {
  generatedAt: string; day: string; lastReleasedDay: string | null; tenants: string[]; envs: string[];
  window?: { sinceLabel: string; untilLabel: string };
  counts: { releases: number; toRelease: number; prsToday: number; prsPendingAi: number; openPrs: number };
  timing: { totalSec: number; stages: Record<string, number> } | null;
  /** When the PR lists were last fetched on their own ("Fetch latest PRs"); null until then. */
  prsGeneratedAt?: string | null;
  prsTiming?: { totalSec: number } | null;
}
export interface RefreshJob { state: 'idle' | 'running' | 'done' | 'failed'; kind?: 'full' | 'prs' | 'releases' | null; startedAt: string | null; finishedAt: string | null; log: string[] }


export interface ReleaseEntry {
  date: string; tenant: string; what: string; envs: string[]; released: boolean; offTrack: number; more: number; versionMissing: boolean; s3Unchecked: boolean;
  groups: Record<'Software' | 'Menu' | 'Content' | 'Configs', { name: string; version?: string; source?: string }[]>;
  releaseTickets: { key: string; status: string }[];
  items: { key: string; summary: string; offTrack: string }[];
  s3Missing: { env: string; name: string; want?: string; have?: string; last?: string; ticket: string }[];
}
export interface S3SyncState { state: string; done: number; total: number; finishedAt: string | null; mirrorExists: boolean; error: string | null }

export interface RepoUpdate {
  id: string; date: string; repo: string; number: number; url: string; status: 'Merged' | 'Open' | 'Draft'; title: string; tickets: string[]; tenants: string[];
  build?: { tag: string; date: string; sha: string } | 'pending' | 'unknown';
  /** The full PR record, when the last report runs kept one: opens the analysis and code review actions. */
  full: DeliveryPr | null;
}

export const deliveryApi = {
  meta: async (): Promise<DeliveryMeta> => (await apiClient.get('/delivery/meta')).data.data,
  repoUpdates: async (): Promise<{ today: string; fetchedAt: string; rows: RepoUpdate[] }> => (await apiClient.get('/delivery/repo-updates')).data.data,
  releaseReport: async (): Promise<{ today: string; updated: string; rows: ReleaseEntry[] }> => (await apiClient.get('/delivery/release-report')).data.data,
  s3SyncStatus: async (): Promise<S3SyncState> => (await apiClient.get('/delivery/s3-sync')).data.data,
  s3Sync: async (): Promise<S3SyncState> => (await apiClient.post('/delivery/s3-sync', {})).data.data,
  analyzePr: async (repo: string, number: number): Promise<AnalyzeJob> => (await apiClient.post(`/delivery/prs/${repo}/${number}/analyze`)).data.data,
  analyzeStatus: async (): Promise<Record<string, AnalyzeJob>> => (await apiClient.get('/delivery/prs/analyze/status')).data.data,
  refresh: async (): Promise<RefreshJob> => (await apiClient.post('/delivery/refresh')).data.data,
  refreshPrs: async (): Promise<RefreshJob> => (await apiClient.post('/delivery/refresh-prs')).data.data,
  refreshReleases: async (): Promise<RefreshJob> => (await apiClient.post('/delivery/refresh-releases')).data.data,
  refreshStatus: async (): Promise<RefreshJob> => (await apiClient.get('/delivery/refresh/status')).data.data,
};

// ── Report hub (HTML reports from folders on the backend host) ─────────────
export interface HubSource { id: string; label: string; available: boolean; /** A folder under the reports root, not one of the built-in report apps. */ dynamic?: boolean }
export interface HubReportFile { path: string; name: string; size: number; modifiedAt: string }

export interface HubLatest { id: string; label: string; file: string; modifiedAt: string }

export const hubApi = {
  getLatest: async (): Promise<HubLatest[]> => (await apiClient.get('/hub/latest')).data.data,
  getConfig: async (): Promise<{ jiraBase: string }> => (await apiClient.get('/hub/config')).data.data,
  getSources: async (): Promise<HubSource[]> => (await apiClient.get('/hub/sources')).data.data,
  getFiles: async (source: string): Promise<HubReportFile[]> => (await apiClient.get(`/hub/${source}/files`)).data.data,
  /** URL the iframe loads; relative links inside the report resolve under the same prefix. */
  fileUrl: (source: string, filePath: string): string =>
    `${API_URL}/hub/${source}/file/${filePath.split('/').map(encodeURIComponent).join('/')}`,
};

// ── PR review drafts (Claude writes them; the user reviews and presses Post) ──
export type PrReviewStatus = 'draft' | 'posted' | 'skipped' | 'stale';
export interface DiffContextLine { n: number; type: 'add' | 'del' | 'ctx'; text: string; anchor: boolean }
export interface PrReviewComment {
  path: string; line: number; startLine?: number; side: 'LEFT' | 'RIGHT'; body: string;
  severity: 'issue' | 'suggestion' | 'question' | 'nit' | 'note';
  include: boolean; edited?: boolean; diffContext?: DiffContextLine[];
}
export interface PrReview {
  /** Tenants named in the PR title. */
  tenants?: string[];
  repo: string; slug: string; number: number; headSha: string; baseRef: string; title: string; url: string; author: string;
  generatedAt: string; model: string; status: PrReviewStatus; event: 'COMMENT'; marker: string; body: string;
  inline: PrReviewComment[];
  summary: { changes: string; impact: string; risks: string; tests: string };
  risk: 'low' | 'medium' | 'high' | null; components: string[]; files: string[]; tickets: string[];
  flags: { touchesPaymentPaths: boolean; possibleSecrets: boolean; redacted: string[]; confidence: string };
  related: { id: string; kind: 'pr' | 'defect'; why: string }[];
  /** For the user only (never posted): knowledge gaps, docs that may need an update, which checks could not run. */
  internalNotes?: string[];
  edited?: boolean; postedAt?: string; reviewUrl?: string | null; staleReason?: string; alreadyOnGitHub?: boolean; inlineMovedToBody?: boolean;
  /** Is the PR still open at the same head commit? null when unknown (only meaningful for drafts). */
  current: boolean | null;
}
export class ReviewApiError extends Error {
  constructor(message: string, public needsAcknowledge = false) { super(message); }
}
const reviewErr = (e: any): never => {
  throw new ReviewApiError(e?.response?.data?.error || e?.message || 'Request failed', !!e?.response?.data?.needsAcknowledge);
};
const rvPath = (r: Pick<PrReview, 'repo' | 'number' | 'headSha'>) => `/reviews/${r.repo}/${r.number}/${r.headSha.slice(0, 7)}`;

/** One "Initiate Code Review" job. exists = a review for this commit is already saved; queued = the claude CLI is unusable, run /pr-review in Claude. */
export interface GenerateJob {
  id: string; state: 'waiting' | 'running' | 'done' | 'exists' | 'queued' | 'failed'; message: string;
  queuedAt: string; startedAt: string | null; finishedAt: string | null;
}
export const generateBusy = (j?: GenerateJob) => j?.state === 'waiting' || j?.state === 'running';

/** A row proposed for the defects feed (my-rag/datafeeds/defects.csv). The app only proposes; a person appends it and runs the ingest. */
export interface DefectRowProposal {
  repo: string; number: number; key: string; createdAt: string; model: string;
  columns: string[]; row: Record<string, string>; csvLine: string;
  headerFromFeed: boolean; feedFound: boolean; newTags: string[]; unsure: string[]; redacted: string[];
  possibleRepeat: { jira_id: string; title: string; repo: string; sharedFiles: string[]; sharedTags: string[]; score: number }[];
  /** Set instead of the fields above when the feed already has a row for the ticket. */
  existing?: { jira_id: string; title: string; tags: string; fix_summary: string };
}
export interface DefectRowResult { state: 'done' | 'exists'; message: string; data: DefectRowProposal }

export const reviewsApi = {
  /** Initiate Code Review for several PRs at once; the backend runs a few at a time and keeps the rest waiting. */
  generate: async (prs: { repo: string; number: number }[]): Promise<Record<string, GenerateJob>> => {
    try { return (await apiClient.post('/reviews/generate', { prs })).data.data; } catch (e) { return reviewErr(e); }
  },
  generateStatus: async (): Promise<Record<string, GenerateJob>> => (await apiClient.get('/reviews/generate/status')).data.data,
  /** Drafts a defects-feed row from a merged defect-fix PR (one model call, so it can take a minute). Proposes only; nothing is written to the feed. */
  defectRow: async (repo: string, number: number, key?: string): Promise<DefectRowResult> => {
    try { return (await apiClient.post('/reviews/defect-row', { repo, number, ...(key ? { key } : {}) }, { timeout: 330000 })).data; } catch (e) { return reviewErr(e); }
  },
  /** The row drafted earlier for this PR, or null. */
  savedDefectRow: async (repo: string, number: number): Promise<DefectRowProposal | null> => {
    try { return (await apiClient.get(`/reviews/defect-row/${repo}/${number}`)).data.data; } catch (e: any) { if (e?.response?.status === 404) return null; return reviewErr(e); }
  },
  list: async (): Promise<PrReview[]> => (await apiClient.get('/reviews')).data.data,
  summary: async (): Promise<Record<PrReviewStatus, number>> => (await apiClient.get('/reviews/summary')).data.data,
  skipOutdated: async (): Promise<{ skipped: string[] }> => {
    try { return (await apiClient.post('/reviews/skip-outdated', {})).data.data; } catch (e) { return reviewErr(e); }
  },
  /** Edits the overview text and/or, per line comment (matched by position), its text and whether it is included. */
  edit: async (r: PrReview, patch: { body?: string; inline?: { body?: string; include?: boolean }[] }): Promise<PrReview> => {
    try { return (await apiClient.put(rvPath(r), patch)).data.data; } catch (e) { return reviewErr(e); }
  },
  skip: async (r: PrReview): Promise<PrReview> => {
    try { return (await apiClient.post(`${rvPath(r)}/skip`, {})).data.data; } catch (e) { return reviewErr(e); }
  },
  /** Posts to GitHub. Only call from a button the user pressed; sends the explicit confirmation the backend requires. */
  post: async (r: PrReview, opts: { acknowledgeSecrets?: boolean } = {}): Promise<PrReview> => {
    try { return (await apiClient.post(`${rvPath(r)}/post`, { confirm: true, acknowledgeSecrets: !!opts.acknowledgeSecrets })).data.data; } catch (e) { return reviewErr(e); }
  },
};

// ---------------------------------------------------------------- Quick Analysis
/** Where the page loads a Jira issue type icon from: the backend fetches it with its own Jira login, because Jira only serves icons to a logged-in user. */
export const jiraIcon = (iconUrl: string) => `${API_URL}/jira-icon?u=${encodeURIComponent(iconUrl)}`;
export interface QuickTicket {
  key: string; url: string; summary: string; description: string; type: string; /** Jira's own icon URL for the type (shown through jiraIcon), or null. */ typeIcon?: string | null; status: string; bucket: 'blocked' | 'aligned' | 'done';
  assignee: string; client: string; clients: string[]; components: string[]; created: string; updated: string; dueDate: string | null; releaseDate: string | null;
}
export interface QuickNewTicket extends QuickTicket { firstSeenAt: string; read: boolean; fe: boolean }
export interface QuickGroup { title: string; priority: 'high' | 'medium' | 'low'; why: string; action: string; tickets: (QuickTicket & { priority: 'high' | 'medium' | 'low' })[] }
export interface QuickReport {
  generatedAt: string; durationSec: number; baseline: boolean;
  counts: { sprint: number; newUnread: number; myOpen: number };
  newTickets: QuickNewTicket[];
  myTickets: { source: 'ai' | 'rules'; groups: QuickGroup[] };
  notes: string[];
}
export interface QuickTeamWork { key: string; url: string; summary: string; clients: string[]; status: string }
export interface QuickTeamMember { name: string; aligned: number; clients: { name: string; n: number }[]; work: QuickTeamWork[] }
/** A ticket that has a session in the Claude app (titled with the key), or the link Start work returns: the ticket's existing session or a new one. */
export interface QuickWork { key: string; link: string; title?: string; existing?: boolean }
export interface QuickStatus {
  running: boolean; lastRunAt: string | null; lastStatus: 'running' | 'ok' | 'failed' | null; lastError: string | null; lastDurationMs: number | null;
  reportReady: boolean; generatedAt: string | null; nextRunAt: string | null; disabled: boolean;
  schedule: { startHour: number; endHour: number; intervalMinutes: number; weekdaysOnly: boolean };
  /** New tickets found since the page was last opened: the number the bell shows. */
  unviewedNew: number; unreadNew: number;
}

export const quickApi = {
  status: async (): Promise<QuickStatus> => (await apiClient.get('/quick/status')).data.data,
  /** Who has what: aligned tickets only. The backend keeps the sprint read for 2 minutes; fresh reads it again. */
  team: async (fresh = false): Promise<{ team: QuickTeamMember[]; fetchedAt: string }> => (await apiClient.get('/quick/team', { params: fresh ? { fresh: 1 } : {} })).data.data,
  report: async (): Promise<{ report: QuickReport | null; status: QuickStatus }> => (await apiClient.get('/quick/report')).data.data,
  /** The tickets Start work was used for. */
  work: async (): Promise<QuickWork[]> => (await apiClient.get('/quick/work')).data.data,
  /** Start work: remembers it and returns the link that opens a new session for the ticket in the Claude app. */
  startWork: async (key: string): Promise<QuickWork> => {
    try { return (await apiClient.post(`/quick/work/${encodeURIComponent(key)}`, {})).data.data; }
    catch (e: any) { throw new Error(e?.response?.data?.error || e?.message || 'Could not start the session'); }
  },
  /** Run now. Resolves with the new state; a run already going is not an error. */
  run: async (): Promise<QuickStatus> => {
    // An empty JSON body on purpose: in the browser axios drops Content-Type from a POST with no body, and the backend refuses non-JSON (415).
    try { return (await apiClient.post('/quick/run', {})).data.data; }
    catch (e: any) { if (e?.response?.status === 409) return e.response.data.data; throw e; }
  },
  markRead: async (key: string, read: boolean): Promise<QuickStatus> => (await apiClient.put(`/quick/new/${encodeURIComponent(key)}/read`, { read })).data.data,
  viewed: async (): Promise<QuickStatus> => (await apiClient.post('/quick/viewed', {})).data.data,
};

// ---------------------------------------------------------------- Trends
export type TrendBasis = 'sprint' | 'created' | 'resolved';
export type TrendGroup = 'all' | 'type' | 'client' | 'component' | 'assignee';
/** 3 or 6 months, or 'ytd': this year so far (January up to the current month). */
export type TrendMonths = 3 | 6 | 'ytd';
export interface TrendTicket { key: string; summary: string; type: string; assignee: string; clients: string[]; components: string[]; date: string; month: string; url: string; /** Time logged on the ticket, in seconds (null when none or not read yet). */ timeSpent: number | null }
export interface TrendsStatus {
  running: boolean; lastSyncAt: string | null; lastStatus: 'running' | 'ok' | 'failed' | null; lastError: string | null;
  lastDurationMs: number | null; tickets: number; firstLoad: boolean;
}
export interface TrendSeries { name: string; total: number; rank: number }
/** Each of type, client and assignee is a list: a ticket must match one value of every list given. An empty list is no filter. */
export interface TrendFilters { type?: string[]; client?: string[]; assignee?: string[]; component?: string[]; feTeam?: boolean }
export interface SprintTrend {
  basis: TrendBasis; group: TrendGroup; months: string[]; series: TrendSeries[]; counts: Record<string, number[]>;
  /** For the tiles, over the tickets counted in the months shown. */
  summary: { stories: number; defects: number; topClient: { name: string; count: number } | null; /** Time logged on the tickets counted, in seconds. */ timeSpent: number };
  /** Distinct tickets per month (a ticket with two clients is one here although it is under both clients in `counts`). */
  totals: number[];
  options: { types: string[]; clients: string[]; components: string[]; assignees: string[] };
  /** All tickets in the local copy / the ones left after the filters / counted in the months shown / older than the range / in sprints that have not started / with no date of this kind. */
  tickets: number; matching: number; inRange: number; before: number; future: number; noDate: number;
  status: TrendsStatus;
}

export interface DefectCategory {
  name: string; meaning: string; count: number; share: number; changePct: number | null; medianDaysToFix: number | null; advice: string;
  tenants: { name: string; count: number }[]; examples: { key: string; summary: string; url: string }[]; repeats: { phrase: string; count: number; clients: number }[];
  /** Where the fixes were made: the Jira component developers set when the final fix is done (else the PR's), as a share of this category's defects. */
  fixedIn: { name: string; count: number; pct: number }[];
  /** How many of this category's defects were placed on the description or PR title alone (the weakest evidence). */
  weak: number;
}
export interface DefectClient { name: string; defects: number; done: number; per100: number; times: number | null }
export interface DefectRepeat { phrase: string; count: number; clients: number; keys: string[] }
export interface FocusItem { title: string; why: string; actions: string[]; measure: string }
export interface DefectGuidance { headline: string; focus: FocusItem[]; caveats: string[]; cached: boolean; model: string; at: string }
export interface DefectFacts {
  months: string[]; perMonth: number[]; topClients: { name: string; count: number }[]; averagePer100: number; minClientDone: number; typesCounted: string[]; typeFilterIgnored: boolean;
  tiles: { defects: number; ticketsDone: number; shareOfDone: number; medianDaysToFix: number | null; medianDaysRecent: number | null; medianDaysEarlier: number | null; uat: number; uatShare: number; fixedInWeekShare: number };
  categories: DefectCategory[]; clients: DefectClient[]; repeats: DefectRepeat[];
  /** How many of the defects have their merged PR in the app's PR ledger (the PR files help decide the category). */
  prCoverage: { withPr: number; defects: number };
}
/** A group of defects with no pattern that changed the same files: a candidate for a new pattern in the RAG. */
export interface PatternCluster {
  id: string; repo: string; files: string[]; category: string; count: number; tickets: { key: string; title: string; category: string }[]; suggestedName: string;
  /** Set when the model has already said this group is not a pattern worth recording. */
  declined: { reason: string; at: string } | null;
}
/** The RAG's defect patterns against the defects in view (matched through the files each fix changed, from the PR ledger). */
export interface DefectPatterns {
  ragFound: boolean; ragRoot: string; patternCount: number; defects: number; withPr: number; recorded: number; ingest: IngestStatus;
  /** Every pattern in the RAG, so the page can list them: how often each was seen and how many tickets it names. */
  known: { id: string; seen: number; tickets: number; status: string; repos: string[] }[];
  matches: { patternId: string; seen: number; tickets: { key: string; title: string }[] }[]; clusters: PatternCluster[];
}
/** The RAG's ingest, which runs in the background after patterns are added or recorded. */
export interface IngestStatus { state: 'idle' | 'running' | 'done' | 'failed'; startedAt: string | null; finishedAt: string | null; reason: string }
export interface RecordResult { updated: { id: string; added: string[]; seen: number }[]; skipped: { id: string; reason: string }[]; ingest: 'none' | 'queued'; queuedAt?: string; ingestStatus?: IngestStatus }
export interface PatternDraft { id?: string; text?: string; path?: string; problems?: string[]; needsCapability?: boolean; notAPattern?: boolean; reason?: string }
export interface PatternAdded { id: string; path: string; ingest: 'queued'; addedAt: string; ingestStatus?: IngestStatus }
export interface DefectAnalysis { facts: DefectFacts; scope: string; guidance: DefectGuidance | null; patterns: DefectPatterns | null; status: TrendsStatus }

const apiMessage = (e: any, fallback: string) => String(e?.response?.data?.error || (e instanceof Error ? e.message : fallback));

export const trendsApi = {
  status: async (): Promise<TrendsStatus> => (await apiClient.get('/trends/status')).data.data,
  sprintTickets: async (basis: TrendBasis, months: TrendMonths, group: TrendGroup, filters: TrendFilters): Promise<SprintTrend> =>
    (await apiClient.get('/trends/sprint-tickets', { params: trendQuery(basis, months, group, filters) })).data.data,
  /** The tickets behind the chart (the ones counted in the months shown, after the filters), newest first. */
  ticketList: async (basis: TrendBasis, months: TrendMonths, filters: TrendFilters): Promise<TrendTicket[]> =>
    (await apiClient.get('/trends/sprint-tickets/list', { params: trendQuery(basis, months, 'all', filters) })).data.data,
  /** The defect analysis for the page's months and filters. Never asks the model; the saved guidance comes with it when there is one. */
  defects: async (months: TrendMonths, filters: TrendFilters): Promise<DefectAnalysis> =>
    (await apiClient.get('/trends/defects', { params: defectQuery(months, filters) })).data.data,
  /** Asks the model to write the guidance for these numbers (takes a while). Throws with the reason when it cannot. */
  defectGuidance: async (months: TrendMonths, filters: TrendFilters, force = false): Promise<DefectGuidance> => {
    try { return (await apiClient.post('/trends/defects/guidance', { months, client: filters.client ?? [], assignee: filters.assignee ?? [], component: filters.component ?? [], feTeam: !!filters.feTeam, force })).data.data; }
    catch (e: any) { throw new Error(apiMessage(e, 'Could not write the guidance')); }
  },
  /** Where the RAG's background ingest stands: running (queued, done when done), done, failed, or idle. */
  patternIngest: async (): Promise<IngestStatus> => (await apiClient.get('/trends/patterns/ingest')).data.data,
  /** Records the defects in view that repeat an existing RAG pattern (seen + 1, ticket added) and runs the RAG's ingest. Throws with the reason when it cannot. */
  recordRepeats: async (months: TrendMonths, filters: TrendFilters): Promise<RecordResult> => {
    try { return (await apiClient.post('/trends/patterns/record', { months, client: filters.client ?? [], assignee: filters.assignee ?? [], component: filters.component ?? [], feTeam: !!filters.feTeam })).data.data; }
    catch (e: any) { throw new Error(apiMessage(e, 'Could not record the repeats')); }
  },
  /** One model call: a draft pattern for a group of defects, saved for review (never written to the RAG). Throws with the reason when it cannot. */
  draftPattern: async (months: TrendMonths, filters: TrendFilters, cluster: string): Promise<PatternDraft> => {
    try { return (await apiClient.post('/trends/patterns/draft', { months, client: filters.client ?? [], assignee: filters.assignee ?? [], component: filters.component ?? [], feTeam: !!filters.feTeam, cluster })).data.data; }
    catch (e: any) { throw new Error(apiMessage(e, 'Could not draft the pattern')); }
  },
  /** Adds a reviewed pattern to the RAG as docs/defects/<id>.md (checked again, never overwriting) and runs ingest. Throws with the reason when it cannot. */
  addPattern: async (text: string): Promise<PatternAdded> => {
    try { return (await apiClient.post('/trends/patterns/add', { text })).data.data; }
    catch (e: any) { throw new Error(apiMessage(e, 'Could not add the pattern')); }
  },
  /** Reads the done tickets of the last 6 months from Jira now: the only way the copy is updated. A read already running is not an error. An empty JSON body on purpose: the backend refuses non-JSON POSTs. */
  refresh: async (): Promise<TrendsStatus> => {
    try { return (await apiClient.post('/trends/refresh', {})).data.data; }
    catch (e: any) { if (e?.response?.status === 409) return e.response.data.data; throw e; }
  },
};

// ── Tenant pages (summary, onboarding checklist, links, log) ──
export interface TenantSummary {
  id: string; brand: string; status: string; uatDate: string | null; prodDate: string | null; pos: string | null; payment: string | null;
  menuSource: string | null; kioskModel: string | null; loyalty: string | null; fiscal: string | null;
}
export interface TenantListRow extends TenantSummary { checklist: { done: number; total: number; notApplicable: number }; warnings: number }
export interface TenantCheckItem { id: number; groupId: number; title: string; done: boolean; na: boolean; due: string | null; added: boolean }
export interface TenantCheckGroup { id: number; title: string; items: TenantCheckItem[] }
export interface TenantWarning { kind: string; text: string }
export interface TenantField { id: number; group: string; label: string; value: string | null }
export interface TenantChange { id: number; at: string; scope: 'deploy' | 'config'; env: string; kind: 'added' | 'changed' | 'removed'; path: string; summary: string; detail: { lines?: string[] } | null }
export interface TenantRefreshStatus {
  state: 'idle' | 'running' | 'done' | 'error'; phase?: string; done?: number; total?: number; errors?: string[]; error?: string;
  baseline?: boolean; changes?: number; files?: number; mirrorExists: boolean; mirrorDir: string;
}
export interface TenantDetailData {
  tenant: TenantSummary; facts: Record<string, string>; changes: TenantChange[]; fields: TenantField[]; fieldGroups: string[]; links: { id: number; label: string; url: string }[]; log: { id: number; at: string; kind: 'note' | 'auto'; text: string }[];
  checklist: TenantCheckGroup[]; progress: { done: number; total: number; notApplicable: number }; warnings: TenantWarning[]; statuses: string[];
}

const tn = (id: string) => `/tenants/${encodeURIComponent(id)}`;
export const tenantsApi = {
  refreshStatus: async (): Promise<TenantRefreshStatus> => (await apiClient.get('/tenants-refresh/status')).data.data,
  startRefresh: async (sync = true): Promise<TenantRefreshStatus> => (await apiClient.post('/tenants-refresh', { sync })).data.data,
  list: async (): Promise<TenantListRow[]> => (await apiClient.get('/tenants')).data.data,
  detail: async (id: string): Promise<TenantDetailData> => (await apiClient.get(tn(id))).data.data,
  create: async (body: { id: string; brand?: string; status?: string }): Promise<{ id: string }> => (await apiClient.post('/tenants', body)).data.data,
  update: async (id: string, body: Partial<TenantSummary>): Promise<TenantDetailData> => (await apiClient.patch(tn(id), body)).data.data,
  addField: async (id: string, body: { label: string; group: string }) => (await apiClient.post(`${tn(id)}/fields`, body)).data.data,
  updateField: async (id: string, fid: number, body: Partial<Pick<TenantField, 'label' | 'value'>>) => (await apiClient.patch(`${tn(id)}/fields/${fid}`, body)).data.data,
  deleteField: async (id: string, fid: number) => (await apiClient.delete(`${tn(id)}/fields/${fid}`)).data.data,
  addLink: async (id: string, body: { label: string; url: string }) => (await apiClient.post(`${tn(id)}/links`, body)).data.data,
  deleteLink: async (id: string, linkId: number) => (await apiClient.delete(`${tn(id)}/links/${linkId}`)).data.data,
  addNote: async (id: string, text: string) => (await apiClient.post(`${tn(id)}/log`, { text })).data.data,
  deleteNote: async (id: string, logId: number) => (await apiClient.delete(`${tn(id)}/log/${logId}`)).data.data,
  addGroup: async (id: string, title: string) => (await apiClient.post(`${tn(id)}/checklist/groups`, { title })).data.data,
  renameGroup: async (id: string, gid: number, title: string) => (await apiClient.patch(`${tn(id)}/checklist/groups/${gid}`, { title })).data.data,
  deleteGroup: async (id: string, gid: number) => (await apiClient.delete(`${tn(id)}/checklist/groups/${gid}`)).data.data,
  orderGroups: async (id: string, ids: number[]) => (await apiClient.put(`${tn(id)}/checklist/order`, { ids })).data.data,
  addItem: async (id: string, gid: number, title: string) => (await apiClient.post(`${tn(id)}/checklist/groups/${gid}/items`, { title })).data.data,
  updateItem: async (id: string, iid: number, body: Partial<Pick<TenantCheckItem, 'title' | 'done' | 'na' | 'due'>>) => (await apiClient.patch(`${tn(id)}/checklist/items/${iid}`, body)).data.data,
  deleteItem: async (id: string, iid: number) => (await apiClient.delete(`${tn(id)}/checklist/items/${iid}`)).data.data,
  resetChecklist: async (id: string) => (await apiClient.post(`${tn(id)}/checklist/reset`)).data.data,
};

// ── Changes tab (repo builds and S3 changes over a date range) ──
export interface ChangeRelease { key: string; url: string; title: string; date: string; env: string; status: string; released: boolean; tenants: string[] }
export interface RepoCommit { sha: string; at: string; author: string; subject: string; keys: string[]; tenants: string[] }
export interface BuildTicket { key: string; url: string; title: string; what: string; changes: string[]; moreChanges: number; type: 'Fix' | 'Feature' | 'Improvement' | 'Other'; tenants: string[]; commits: { sha: string; subject: string; author: string }[]; releases: ChangeRelease[] }
export interface BuildSummary { headline: string; highlights: string[]; more: number; counts: Record<string, number> }
export interface RepoBuild {
  tickets: BuildTicket[]; other: { sha: string; subject: string; author: string }[]; summary: BuildSummary;
  repo: string; tag: string; prev: string | null; at: string; day: string; commits: RepoCommit[]; commitCount: number;
  buildOnly: boolean; truncated: boolean; tenants: string[]; keys: string[]; note: string | null; releases: ChangeRelease[];
}
export interface S3ChangeItem { id: number; env: string; day: string; at: string; kind: string; summary: string; path: string; lines: string[] }
export interface S3TenantChanges { tenant: string; envs: string[]; count: number; groups: Record<string, S3ChangeItem[]>; releases: ChangeRelease[] }
export interface ChangesReport { from: string; to: string; s3: S3TenantChanges[]; categories: string[]; tenants: string[]; envs: string[] }
export interface ChangesStatus {
  state: 'idle' | 'running' | 'done' | 'error'; phase?: string; startedAt?: string; finishedAt?: string; repoErrors?: string[];
  authError?: boolean; error?: string; detail?: string; baseline?: boolean; changes?: number; s3Errors?: string[];
  s3?: { state: string; phase?: string; done?: number; total?: number };
}
export interface RepoPr {
  id: string; repo: string; number: number; url: string; title: string; day: string; mergedAt: string | null; tenants: string[]; risk: string | null;
  description: string; meaning: string; files: { count: number; add: number; del: number; top: string[] };
  tickets: { key: string; url: string; title: string }[]; commits: string[]; builds: string[];
}
export interface RepoSummaryChange { what: string; prs: number[]; tickets: string[]; tenants: string[] }
export interface RepoSummary { overview: string; repos: { repo: string; summary: string; risks: string; changes: RepoSummaryChange[] }[]; cached?: boolean; model?: string; at?: string }
export interface RepoBuildsReport { from: string; to: string; repos: RepoBuild[]; prs: RepoPr[]; missingDays: string[]; repoCount: number }
export const changesApi = {
  repos: async (from: string, to: string): Promise<RepoBuildsReport> => (await apiClient.get('/changes/repos', { params: { from, to } })).data.data,
  fetchRepos: async (): Promise<{ errors: string[] }> => (await apiClient.post('/changes/repos/fetch', {}, { timeout: 300000 })).data.data,
  repoSummary: async (from: string, to: string): Promise<RepoSummary | null> => (await apiClient.get('/changes/repos/summary', { params: { from, to } })).data.data,
  writeRepoSummary: async (from: string, to: string, force = false): Promise<RepoSummary> => {
    try { return (await apiClient.post('/changes/repos/summary', { from, to, force }, { timeout: 300000 })).data.data; }
    catch (e) { throw new Error(apiMessage(e, 'Could not write the summary')); }
  },
};
