// Release summary: what was deployed, by tenant and day, with software kept apart from content (menu, assets, configs).
// Pure functions (no React), so node --test can run them from backend/delivery/test.

export type ContentGroup = 'Menu' | 'Assets' | 'Configs';
export type ComponentKind = { kind: 'software' } | { kind: 'content'; group: ContentGroup };
export const CONTENT_GROUPS: ContentGroup[] = ['Menu', 'Assets', 'Configs'];

// Order matters: software names win ("Kiosk Menu Service" is software, not menu), assets win over configs ("media/layout/images" is an asset).
const SOFTWARE = /service|client|^(fe|sw|ws)\b/i;
const CONFIG_FILE = /\.(json|properties|xsl|xml|html)$/i;
const MENU =/menu|sku|nutrition/i;
const ASSETS = /image|media[\\/]|asset|theme|style|banner|attract|screensaver|campaign[\\/]/i;
const CONFIGS = /^(occ|lpid)$|config|\.json|\.properties|\.xsl|\.html|translation|language|receipt|coupon|promotion|profanity|layout|localization|metadata/i;

/** Software unless the name looks like menu, asset or config content. A name nobody recognizes counts as software. */
export const classifyComponent = (name: string): ComponentKind => {
  if (SOFTWARE.test(name)) return { kind: 'software' };
  if (CONFIG_FILE.test(name)) return { kind: 'content', group: 'Configs' }; // a config file, whatever its name says ("attract-loop.properties")
  if (MENU.test(name)) return { kind: 'content', group: 'Menu' };
  if (ASSETS.test(name)) return { kind: 'content', group: 'Assets' };
  if (CONFIGS.test(name)) return { kind: 'content', group: 'Configs' };
  return { kind: 'software' };
};

export interface SummaryInput {
  tenant: string; date: string; env: string; released: boolean;
  key?: string | null; url?: string | null; status?: string;
  components: { name: string; version: string }[];
}
export interface ComponentLine { name: string; version: string }
export interface SummaryTicket { key: string; url: string | null; status: string }
export interface SummaryEntry {
  date: string; env: string; released: boolean;
  /** The release tickets behind this entry (one per ticket key). */
  tickets: SummaryTicket[];
  software: ComponentLine[];
  content: Record<ContentGroup, ComponentLine[]>;
}
export interface TenantSummary { tenant: string; entries: SummaryEntry[] }

const addUnique = (list: ComponentLine[], c: ComponentLine) => {
  const hit = list.find(x => x.name === c.name);
  if (!hit) list.push({ ...c });
  else if (!hit.version && c.version) hit.version = c.version;
};

/** One entry per tenant, day and env (release tickets of the same release merge). Tenants A to Z; entries newest day first, PROD before UAT/LAB. */
export const buildReleaseSummary = (rows: SummaryInput[]): TenantSummary[] => {
  const tenants = new Map<string, Map<string, SummaryEntry>>();
  for (const r of rows) {
    const entries = tenants.get(r.tenant) ?? new Map<string, SummaryEntry>();
    tenants.set(r.tenant, entries);
    const k = `${r.date}|${r.env}`;
    const e = entries.get(k) ?? { date: r.date, env: r.env, released: true, tickets: [], software: [], content: { Menu: [], Assets: [], Configs: [] } };
    entries.set(k, e);
    e.released = e.released && r.released;
    if (r.key && !e.tickets.some(t => t.key === r.key)) e.tickets.push({ key: r.key, url: r.url ?? null, status: r.status ?? '' });
    for (const c of r.components) {
      const kind = classifyComponent(c.name);
      addUnique(kind.kind === 'software' ? e.software : e.content[kind.group], c);
    }
  }
  const prodFirst = (a: string, b: string) => Number(/PROD/i.test(b)) - Number(/PROD/i.test(a));
  return [...tenants.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
    .map(([tenant, entries]) => ({
      tenant,
      entries: [...entries.values()].sort((a, b) => b.date.localeCompare(a.date) || prodFirst(a.env, b.env)),
    }));
};

export type ReleaseType = 'Software' | ContentGroup;
export const RELEASE_TYPES: ReleaseType[] = ['Software', ...CONTENT_GROUPS];
export const typeOfComponent = (name: string): ReleaseType => { const k = classifyComponent(name); return k.kind === 'software' ? 'Software' : k.group; };

/** Keep only the components of the chosen types, and drop releases left with none. No types chosen = everything. */
export const filterByType = <R extends { components: { name: string; version: string }[] }>(rows: R[], types: string[]): R[] => {
  if (types.length === 0) return rows;
  return rows
    .map(r => ({ ...r, components: r.components.filter(c => types.includes(typeOfComponent(c.name))) }))
    .filter(r => r.components.length > 0);
};

// ---------------------------------------------------------------- insights: what the releases add up to (not the list again)
export interface InsightInput extends SummaryInput {
  what?: string; notReady?: number;
  tickets?: { key: string | null; url?: string | null; summary?: string; status?: string; component?: string }[];
}
export interface Insights {
  totals: { releases: number; tenants: number; prod: number; uat: number; released: number; pending: number; tickets: number };
  /** Software versions and how many tenants got each, most widespread first. */
  software: { name: string; version: string; tenants: string[] }[];
  /** For each kind of content: the tenants that got it and how many components. */
  content: { group: ContentGroup; tenants: string[]; components: number }[];
  /** What shipped, by kind: one line per ticket (title, tenants), most widespread first. */
  shipped: { type: ReleaseType; items: { key: string; url?: string | null; title: string; tenants: string[] }[] }[];
  /** Things to look at: not released yet, no release ticket, tickets not ready. */
  attention: { text: string; tenant: string; key: string | null; url: string | null }[];
  /** Plain sentences that say what the range was about. */
  highlights: string[];
  /** The tenants with the most deployments. */
  busiest: { tenant: string; releases: number; tickets: number }[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const buildInsights = (rows: InsightInput[]): Insights => {
  const tenantsAll = new Set(rows.map(r => r.tenant));
  const keys = new Set(rows.flatMap(r => [...(r.tickets ?? []).map(t => t.key), ...(r.key ? [r.key] : [])]).filter((k): k is string => !!k));
  const isProd = (e: string) => /PROD/i.test(e);

  const sw = new Map<string, { name: string; version: string; tenants: Set<string> }>();
  const content = new Map<ContentGroup, { tenants: Set<string>; names: Set<string> }>();
  for (const r of rows) for (const c of r.components) {
    const k = classifyComponent(c.name);
    if (k.kind === 'software') {
      const id = `${c.name}|${c.version}`;
      (sw.get(id) ?? sw.set(id, { name: c.name, version: c.version, tenants: new Set() }).get(id)!).tenants.add(r.tenant);
    } else {
      const g = content.get(k.group) ?? { tenants: new Set<string>(), names: new Set<string>() };
      content.set(k.group, g); g.tenants.add(r.tenant); g.names.add(c.name);
    }
  }

  // tickets by the kind of component they touch (first component decides), merged across releases of the same ticket
  const shipped = new Map<ReleaseType, Map<string, { key: string; url?: string | null; title: string; tenants: Set<string> }>>();
  for (const r of rows) for (const t of r.tickets ?? []) {
    if (!t.key) continue;
    const type = typeOfComponent((t.component || '').split(',')[0].trim() || 'unknown');
    const bucket = shipped.get(type) ?? new Map();
    shipped.set(type, bucket);
    const hit = bucket.get(t.key) ?? { key: t.key, url: t.url, title: t.summary || r.what || t.key, tenants: new Set<string>() };
    bucket.set(t.key, hit); hit.tenants.add(r.tenant);
  }

  const attention: Insights['attention'] = [];
  for (const r of rows) {
    if (!r.released) attention.push({ text: `${r.tenant} ${r.env || ''} release of ${dayShort(r.date)} is not released yet`, tenant: r.tenant, key: r.key ?? null, url: r.url ?? null });
    if (!r.key) attention.push({ text: `${r.tenant} ${r.env || ''} ${dayShort(r.date)} has no release ticket`, tenant: r.tenant, key: null, url: null });
    else if ((r.notReady ?? 0) > 0) attention.push({ text: `${r.tenant} ${r.env || ''} ${dayShort(r.date)}: ${plural(r.notReady ?? 0, 'ticket')} not ready`, tenant: r.tenant, key: r.key, url: r.url ?? null });
  }

  const byTenant = new Map<string, { releases: number; tickets: Set<string> }>();
  for (const r of rows) {
    const t = byTenant.get(r.tenant) ?? { releases: 0, tickets: new Set<string>() };
    byTenant.set(r.tenant, t); t.releases += 1; for (const x of r.tickets ?? []) if (x.key) t.tickets.add(x.key);
  }

  const software = [...sw.values()].map(x => ({ name: x.name, version: x.version, tenants: [...x.tenants].sort() })).sort((a, b) => b.tenants.length - a.tenants.length || a.name.localeCompare(b.name));
  const contentOut = CONTENT_GROUPS.filter(g => content.has(g)).map(g => ({ group: g, tenants: [...content.get(g)!.tenants].sort(), components: content.get(g)!.names.size }));
  const shippedOut = RELEASE_TYPES.filter(t => shipped.has(t)).map(type => ({
    type, items: [...shipped.get(type)!.values()].map(i => ({ ...i, tenants: [...i.tenants].sort() })).sort((a, b) => b.tenants.length - a.tenants.length || a.key.localeCompare(b.key)),
  }));
  const busiest = [...byTenant.entries()].map(([tenant, v]) => ({ tenant, releases: v.releases, tickets: v.tickets.size })).sort((a, b) => b.releases - a.releases || b.tickets - a.tickets || a.tenant.localeCompare(b.tenant)).slice(0, 5);

  const totals = {
    releases: rows.length, tenants: tenantsAll.size, prod: rows.filter(r => isProd(r.env)).length, uat: rows.filter(r => !isProd(r.env)).length,
    released: rows.filter(r => r.released).length, pending: rows.filter(r => !r.released).length, tickets: keys.size,
  };

  const highlights: string[] = [];
  if (rows.length) highlights.push(`${plural(totals.releases, 'release')} for ${plural(totals.tenants, 'tenant')}: ${totals.prod} to PROD, ${totals.uat} to UAT/LAB; ${totals.released} released${totals.pending ? `, ${totals.pending} still waiting` : ''}.`);
  const top = software[0];
  if (top && top.tenants.length > 1) highlights.push(`${top.name}${top.version ? ` ${top.version}` : ''} is the most widespread software change, going to ${plural(top.tenants.length, 'tenant')}.`);
  else if (top) highlights.push(`Software changed in ${plural(new Set(software.flatMap(s => s.tenants)).size, 'tenant')} (${software.slice(0, 3).map(s => `${s.name}${s.version ? ` ${s.version}` : ''}`).join(', ')}).`);
  if (contentOut.length) highlights.push(`Content: ${contentOut.map(c => `${c.group.toLowerCase()} in ${plural(c.tenants.length, 'tenant')}`).join(', ')}.`);
  if (!software.length && rows.length) highlights.push('No software versions were released in this range, only content and configuration.');
  if (busiest.length > 1 && busiest[0].releases > 1) highlights.push(`Busiest: ${busiest.slice(0, 3).map(b => `${b.tenant} (${b.releases})`).join(', ')}.`);

  return { totals, software, content: contentOut, shipped: shippedOut, attention, highlights, busiest };
};

const dayShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
