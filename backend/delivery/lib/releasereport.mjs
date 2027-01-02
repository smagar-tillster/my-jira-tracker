// The Releases tab: one entry per tenant + date + release, with components grouped by kind, software versions, off-track tickets,
// and what a released ticket says should be on S3 but is not (checked against the local copy of the bucket, never the bucket itself).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { groupReleases } from './releases.mjs';

const NAMES = { kiosk: 'Kiosk app', deviceservice: 'Device', 'mobilem8-menu-service': 'Menu service', 'menu-service': 'Menu service', 'mobilem8-web-service': 'Web service', 'portal-admin-app': 'Portal admin', 'configuration-service': 'Config service', 'database-new-schema': 'Database', 'rbi-loyalty-client': 'Loyalty client', 'tillster-loyalty-service': 'Loyalty service' };
const SAME = { 'Kiosk app': ['fe', 'kiosk', 'kioskui'], Device: ['ds', 'deviceservice', 'device'], 'Menu service': ['ms', 'menuservice', 'kioskmenuservice'], 'Web service': ['ws', 'webservice', 'kioskwebservice'], 'Portal admin': ['pa', 'portaladmin', 'kioskportaladmin'], Database: ['db', 'dbschema', 'database', 'databasenewschema', 'mobilem8database'], 'Loyalty client': ['rbiloyalty', 'rbiloyaltyclient', 'loyaltyclient'], 'Loyalty service': ['tillsterloyaltyservice', 'loyaltyservice', 'tillsterloyalty', 'tillsterloyaltyclient'], 'Config service': ['configurationservice', 'configservice'], Recommender: ['recommender', 'tillsterrecommender', 'trsc'], Menu: ['menuversion', 'menu', 'tcemenu'], 'Attract Loop': ['attractloop', 'mediaattractloop'], 'Image override': ['imageoverride', 'medialayoutimageoverrides', 'storeimageoverride'] };
const key = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIAS = new Map(Object.entries(SAME).flatMap(([n, k]) => k.map((x) => [x, n])));
const nice = (n) => NAMES[n.toLowerCase()] || n.replace(/^mobilem8-/i, '').replace(/[-_]/g, ' ');
const short = (v) => (v ? (String(v).match(/v?\d+(\.\d+)+/) || [''])[0].replace(/^v/, '') : '');
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const componentName = (c) => (/config\.json/i.test(c) ? c.replace(/\s*\(.*$/, '').split('/').pop() : c.replace(/\s*\(.*$/, '').trim());
// A SW Version field can list several tenants ("1.2.0 BK-US, 1.3.0 BK-CA"): take this tenant's part when it is there.
const versionFor = (raw, tenant) => { const part = String(raw).split(',').find((x) => x.includes(tenant)); return short(part ? part.replace(tenant, '') : String(raw).replace(/\b[A-Z]{2,5}-[A-Z]{2}\b/g, '')); };
const groupOf = (c) => (/config|\.properties|tenant|languageinfo|override\b.*sw|^sw override|desired state|gtm/i.test(c) && !/image/i.test(c) ? 'Configs'
  : /menu(?!.*service)|skumap|coupon/i.test(c) ? 'Menu'
    : /image|attract|screen|banner|media|loop|translation|receipt|asset|theme|lmi|\.xsl/i.test(c) ? 'Content' : 'Software');

const PASSED = new Set(['passed qa', 'in uat', 'ready for uat', 'ready for release', 'ready to release', 'released', 'deployed', 'done', 'closed', 'resolved']);
const passed = (i) => PASSED.has(String(i.status || '').trim().toLowerCase()) || String(i.statusCategory || '').toLowerCase() === 'done';
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nextWorkingDay = (day) => { let d = addDays(day, 1); while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, 1); return d; };

export const MIRROR = process.env.S3_MIRROR_DIR || path.join(os.homedir(), 'Documents/git/data/bk-kiosk-deploy');
const FOLDER = { 'BK-AT': 'BK-Austria', 'BK-DE': 'BK-Germany', 'BK-ES': 'BK-Spain' };
const moduleKey = (n) => key(String(n || '').toLowerCase().replace(/^mobilem8-/, ''));
const older = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
const AREA = { Menu: [/^menu\//i, 'Menu files', /(^|[^a-z ])menu\b(?! service)|skumap/i], Translations: [/^docs\/translations\//i, 'Translation files', /translation/i] };

const canonical = (n) => key(ALIAS.get(key(n)) || n).replace(/^kiosk(?=.{3})(?!app)/, '');
/**
 * The release ticket's Components field decides what a release contains. The description and the SW Version tab only supply versions:
 * one for a component the field does not list is dropped. When the field lists SW (the bundle of services), every service version is SW's.
 */
const listedIn = (components) => {
  const names = new Set(components.map((c) => canonical(componentName(c))));
  return (module) => names.has('sw') || names.has(canonical(nice(module)));
};

/** What released tickets in a group expect on S3 and is not there. `skip` names what could not be checked. */
const s3Checker = (releases, mirror) => {
  const cache = new Map();
  const filesIn = (dir) => {
    if (!cache.has(dir)) {
      const out = [];
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.push([path.relative(dir, f).split(path.sep).join('/'), fs.statSync(f).mtime.toISOString().slice(0, 10)]); } };
      if (fs.existsSync(dir)) walk(dir);
      cache.set(dir, out);
    }
    return cache.get(dir);
  };
  return (g) => {
    const miss = []; const skip = [];
    for (const t of g.tickets) {
      if (!t.done) continue;
      const rec = releases[t.key];
      const listed = listedIn(g.components);
      for (const env of [/UAT|LAB/i.test(rec.env) && 'uat', /PROD/i.test(rec.env) && 'prod'].filter(Boolean)) {
        const dir = path.join(mirror, FOLDER[g.tenant] || g.tenant, env); const label = env === 'prod' ? 'Prod' : 'UAT';
        let dep = null; try { dep = JSON.parse(fs.readFileSync(path.join(dir, 'deploy.json'), 'utf8')).software; } catch { dep = null; }
        const want = {};
        for (const v of rec.versions.filter((x) => listed(x.name))) { const ver = short(env === 'prod' ? v.prod || v.value || v.uat : v.uat || v.value || v.prod); if (ver) want[moduleKey(v.name)] = [nice(v.name), ver]; }
        for (const [n, raw] of Object.entries(rec.sw || {}).filter(([m]) => listed(m))) { const ver = versionFor(raw, g.tenant); if (ver) want[moduleKey(n)] = [nice(n), ver]; }
        if (Object.keys(want).length && !Array.isArray(dep)) skip.push(`${label} software`);
        else for (const [m, [name, ver]] of Object.entries(want)) {
          const have = dep.find((x) => moduleKey(x.module || x.displayName) === m);
          if (have && older(short(have.version), ver)) miss.push({ env: label, name, want: ver, have: short(have.version), ticket: t.key });
        }
        const comps = rec.components.join(' ');
        for (const [, [re, text, wanted]] of Object.entries(AREA)) {
          if (!wanted.test(comps)) continue;
          const found = filesIn(dir).filter(([f]) => re.test(f));
          if (!found.length) { skip.push(`${label} ${text.toLowerCase()}`); continue; }
          const last = found.map((x) => x[1]).sort().pop();
          if (last < addDays(g.date, -3)) miss.push({ env: label, name: text, last, ticket: t.key });
        }
      }
    }
    return { miss, skip };
  };
};

/** Release entries dated `from`..`today`, newest first. */
export const releaseReport = ({ ledger, today, from = addDays(today, -62), mirror = MIRROR }) => {
  const check = s3Checker(ledger.releases, mirror);
  const recs = Object.values(ledger.releases).filter((r) => r.date >= from && r.date <= today);
  const soon = nextWorkingDay(today);
  return groupReleases(recs).map((g) => {
    const open = !g.tickets.every((t) => t.done);
    const keyed = g.items.filter((i) => i.key);
    const late = open && g.date <= soon ? keyed.filter((i) => !passed(i)) : [];
    const list = [...late, ...keyed.filter((i) => !late.includes(i))];
    const shown = Math.max(12, late.length);
    const tix = [...g.tickets].sort((a, b) => Number(/PROD/i.test(ledger.releases[a.key].env)) - Number(/PROD/i.test(ledger.releases[b.key].env)));

    const listed = listedIn(g.components);
    const versions = {};
    for (const v of g.versions.filter((x) => listed(x.name))) { const ver = short(v.prod || v.value); if (ver && !/^(version|unknown|tbd)/i.test(v.name)) versions[nice(v.name)] = { ver, src: `Description table${v.prod ? ' (Prod)' : ''}` }; }
    for (const t of tix) for (const [n, raw] of Object.entries(ledger.releases[t.key].sw || {}).filter(([m]) => listed(m))) { const ver = versionFor(raw, g.tenant); if (ver) versions[nice(n)] = { ver, src: 'SW Version field' }; }

    const groups = { Software: [], Menu: [], Content: [], Configs: [] };
    for (const [n, v] of Object.entries(versions)) groups[/^(tce )?menu( version)?$/i.test(n) ? 'Menu' : 'Software'].push({ name: n, version: v.ver, source: v.src });
    for (const c of [...new Set(g.components.map(componentName).filter(Boolean))]) {
      const k = groupOf(c);
      if (k === 'Software' && /^SW$/i.test(c) && groups.Software.length) continue;
      if (k === 'Menu' && /^menu$/i.test(c) && groups.Menu.some((x) => /menu/i.test(x.name))) continue;
      groups[k].push({ name: c });
    }
    for (const name of Object.keys(groups)) { // one entry per component, whatever it was called; the one with a version wins
      const one = new Map();
      for (const c of groups[name]) { const n = ALIAS.get(key(c.name)) || c.name; const prev = one.get(key(n)); if (!prev || (!prev.version && c.version)) one.set(key(n), { ...c, name: n }); }
      groups[name] = [...one.values()];
    }

    const env = tix.map((t) => ledger.releases[t.key].env).join(' ').toUpperCase();
    const { miss, skip } = check(g);
    return {
      date: g.date, tenant: g.tenant, what: clip(g.what.replace(/\s*\+\s*/g, ', ').replace(/^[-\s]+|[-,\s.]+$/g, ''), 90), groups,
      envs: [/UAT|LAB/.test(env) && 'UAT', /PROD/.test(env) && 'Prod'].filter(Boolean),
      released: !open, releaseTickets: g.tickets.map((t) => ({ key: t.key, status: t.status })), offTrack: late.length,
      items: list.slice(0, shown).map((i) => ({ key: i.key, summary: clip(i.summary || i.label, 80), offTrack: late.includes(i) ? i.status || 'Status unknown' : '' })),
      more: Math.max(0, list.length - shown),
      versionMissing: groups.Software.length > 0 && !groups.Software.some((c) => c.version),
      s3Missing: miss, s3Unchecked: skip.length > 0,
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || a.tenant.localeCompare(b.tenant));
};
