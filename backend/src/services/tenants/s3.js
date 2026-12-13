// Local copy of the bk-kiosk-deploy bucket: scan it, work out what changed since the last scan, and read a few facts
// (POS, payment, kiosk models, menu source and version) out of the prod files. Pure file work; the AWS sync is in s3sync.js.
// Secrets never get in: credential files are skipped, and for config files only the names of changed fields are kept, never their values.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getDb } from '../../db/database.js';

export const DEPLOY_ENVS = ['prod', 'uat'];     // <TENANT>/<env>/...
export const CONFIG_ENVS = ['prod', 'dev'];     // kiosk-configuration/tenant/<TENANT>/tenant-config/<env>/...
const SKIP = /(^\.)|credential|secret|\.pem$|\.key$/i;
const isoNow = () => new Date().toISOString();

const walk = (dir, out = []) => {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (SKIP.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.isFile()) out.push(p);
  }
  return out;
};
const sha = (file) => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');

/** Every tracked file in the mirror: [{ path, tenant, scope, env, hash, size, abs }]. */
export const scanMirror = (root) => {
  const out = [];
  const add = (abs, tenant, scope, env, base) => out.push({ abs, path: path.relative(root, abs).split(path.sep).join('/'), tenant, scope, env, size: fs.statSync(abs).size, mtime: fs.statSync(abs).mtime.toISOString(), hash: sha(abs), base });
  let top = [];
  try { top = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const t of top) {
    if (!t.isDirectory() || SKIP.test(t.name) || t.name === 'kiosk-configuration') continue;
    for (const env of DEPLOY_ENVS) {
      const base = path.join(root, t.name, env);
      for (const f of walk(base)) add(f, t.name, 'deploy', env, base);
    }
  }
  const cfg = path.join(root, 'kiosk-configuration', 'tenant');
  let tenants = [];
  try { tenants = fs.readdirSync(cfg, { withFileTypes: true }); } catch { /* no config copy */ }
  for (const t of tenants) {
    if (!t.isDirectory() || SKIP.test(t.name)) continue;
    for (const env of CONFIG_ENVS) {
      const base = path.join(cfg, t.name, 'tenant-config', env);
      for (const f of walk(base)) add(f, t.name, 'config', env, base);
    }
  }
  return out;
};

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** deploy.json is a list of software modules; compares two copies module by module. */
export const diffDeploy = (before, after) => {
  const index = (d) => new Map((Array.isArray(d?.software) ? d.software : []).map((m) => [m.module || m.displayName, m]));
  const a = index(before); const b = index(after);
  const lines = [];
  for (const [k, m] of b) {
    if (!a.has(k)) lines.push(`${m.displayName || k} added at ${m.version}`);
    else if (a.get(k).version !== m.version) lines.push(`${m.displayName || k}: ${a.get(k).version} → ${m.version}`);
  }
  for (const [k, m] of a) if (!b.has(k)) lines.push(`${m.displayName || k} removed (was ${m.version})`);
  return lines;
};

const fileName = (p) => p.split('/').pop();
const rel = (f) => f.path.slice(f.path.indexOf(f.env) + f.env.length + 1);

/**
 * Compares the files now in the mirror with the stored list from the last scan and records what changed.
 * The first scan only stores the list (a baseline), so nothing is reported as changed.
 */
export const recordChanges = (files, { now = isoNow() } = {}) => {
  const db = getDb();
  const prev = new Map(db.prepare('SELECT path, hash, size FROM s3_files').all().map((r) => [r.path, r]));
  const baseline = prev.size === 0;
  const oldDeploy = new Map(db.prepare('SELECT path, body FROM s3_deploy').all().map((r) => [r.path, JSON.parse(r.body)]));
  const insert = db.prepare('INSERT INTO tenant_changes (tenant, at, scope, env, kind, path, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  let count = 0;
  const note = (f, kind, summary, detail) => { insert.run(f.tenant, f.mtime && kind !== 'removed' ? f.mtime : now, f.scope, f.env, kind, f.path, summary, detail ? JSON.stringify(detail) : null); count += 1; };

  db.transaction(() => {
    const seen = new Set();
    for (const f of files) {
      seen.add(f.path);
      const old = prev.get(f.path);
      if (baseline || (old && old.hash === f.hash)) continue;
      const name = fileName(f.path);
      if (!old) { note(f, 'added', `${rel(f)} added`); continue; }
      if (name === 'deploy.json') {
        const lines = diffDeploy(oldDeploy.get(f.path), readJson(f.abs));
        note(f, 'changed', lines.length ? `deploy.json: ${lines.length} module change${lines.length > 1 ? 's' : ''}` : 'deploy.json changed', { lines });
      } else {
        note(f, 'changed', `${rel(f)} changed (${old.size} → ${f.size} bytes)`);
      }
    }
    if (!baseline) for (const [p, old] of prev) if (!seen.has(p)) {
      const row = db.prepare('SELECT tenant, scope, env FROM s3_files WHERE path = ?').get(p);
      note({ ...row, path: p }, 'removed', `${p.split('/').slice(row.scope === 'deploy' ? 2 : 5).join('/')} removed`);
    }
    // write only what differs from the stored list: thousands of rewritten rows in one transaction was what failed with "disk I/O error" on a synced folder
    const put = db.prepare('INSERT INTO s3_files (path, tenant, scope, env, hash, size) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET tenant = excluded.tenant, scope = excluded.scope, env = excluded.env, hash = excluded.hash, size = excluded.size');
    const putBody = db.prepare('INSERT OR REPLACE INTO s3_deploy (path, body) VALUES (?, ?)');
    for (const f of files) {
      const old = prev.get(f.path);
      if (!old || old.hash !== f.hash) put.run(f.path, f.tenant, f.scope, f.env, f.hash, f.size);
      if (fileName(f.path) === 'deploy.json' && (!old || old.hash !== f.hash || !oldDeploy.has(f.path))) { const d = readJson(f.abs); if (d) putBody.run(f.path, JSON.stringify(d)); }
    }
    const gone = [...prev.keys()].filter((p) => !seen.has(p));
    const del = db.prepare('DELETE FROM s3_files WHERE path = ?'); const delBody = db.prepare('DELETE FROM s3_deploy WHERE path = ?');
    for (const p of gone) { del.run(p); delBody.run(p); }
  })();
  return { baseline, changes: count, files: files.length };
};

/** POS, payment, kiosk models, menu source and menu version, read from the tenant's prod files. */
export const readFacts = (root, tenant) => {
  const facts = {};
  const cfg = readJson(path.join(root, 'kiosk-configuration', 'tenant', tenant, 'tenant-config', 'prod', 'tenant-config.json'));
  const ov = cfg && (cfg[tenant] || Object.values(cfg)[0])?.overrides;
  const opts = (k) => { const o = ov?.[k]?.find?.((x) => Array.isArray(x.options))?.options; return Array.isArray(o) ? o.join(', ') : null; };
  if (ov) { facts.pos = opts('pos'); facts.payment = opts('payment'); facts.kioskModel = opts('kioskModel'); }
  const menuDir = path.join(root, tenant, 'prod', 'menu');
  try {
    const src = fs.readdirSync(menuDir, { withFileTypes: true }).find((e) => e.isDirectory());
    if (src) {
      facts.menuSource = src.name;
      const props = fs.readFileSync(path.join(menuDir, src.name, 'menu.properties'), 'utf8').match(/^version_label=(.*)$/m);
      if (props) facts.menuVersion = props[1].trim();
    }
  } catch { /* no prod menu yet */ }
  return facts;
};

export const storeFacts = (root, tenants) => {
  const db = getDb();
  const put = db.prepare('INSERT INTO tenant_facts (tenant, key, value) VALUES (?, ?, ?) ON CONFLICT(tenant, key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    for (const t of tenants) {
      db.prepare('DELETE FROM tenant_facts WHERE tenant = ?').run(t);
      for (const [k, v] of Object.entries(readFacts(root, t))) if (v) put.run(t, k, v);
    }
  })();
};

export const factsFor = (tenant) => Object.fromEntries(getDb().prepare('SELECT key, value FROM tenant_facts WHERE tenant = ?').all(tenant).map((r) => [r.key, r.value]));
export const changesFor = (tenant, limit = 100) => getDb().prepare('SELECT id, at, scope, env, kind, path, summary, detail FROM tenant_changes WHERE tenant = ? ORDER BY at DESC, id DESC LIMIT ?').all(tenant, limit)
  .map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));

/** UAT and prod running different module versions: a release that has not reached prod yet (or the other way round). */
export const uatProdDrift = (root, tenant) => {
  const a = readJson(path.join(root, tenant, 'uat', 'deploy.json'));
  const b = readJson(path.join(root, tenant, 'prod', 'deploy.json'));
  return a && b ? diffDeploy(b, a) : [];
};

/** What a changed file is: software (deploy.json), menu, assets, content (docs/translations), promos, loyalty, or config. */
export const categoryOf = (c) => {
  if (c.scope === 'config') return 'config';
  const p = c.path.slice(c.path.indexOf(`/${c.env}/`) + c.env.length + 2);
  if (p === 'deploy.json') return 'software';
  const top = p.split('/')[0];
  return ({ menu: 'menu', media: 'assets', docs: 'content', promos: 'promos', loyalty: 'loyalty' })[top] || 'config';
};

/** Change rows (UAT and PROD only) between two local days, each with its category. */
export const changesBetween = ({ from, to, envs = [], tenants = [] }) => {
  const day = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const rows = getDb().prepare('SELECT id, tenant, at, scope, env, kind, path, summary, detail FROM tenant_changes ORDER BY at DESC, id DESC').all();
  return rows.filter((r) => day(r.at) >= from && day(r.at) <= to && r.env !== 'dev'
    && (!envs.length || envs.includes(r.env.toUpperCase())) && (!tenants.length || tenants.includes(r.tenant)))
    .map((r) => ({ ...r, day: day(r.at), category: categoryOf(r), detail: r.detail ? JSON.parse(r.detail) : null }));
};
