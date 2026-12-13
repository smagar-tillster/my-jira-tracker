// Tenant pages rules: what may be saved, the automatic log entries, and the warnings. No HTTP here.
import * as store from './store.js';
import { DEFAULT_CHECKLIST } from './template.js';
import { changesFor, factsFor, uatProdDrift } from './s3.js';
import { MIRROR_DIR } from './s3sync.js';

export const STATUSES = ['Onboarding', 'In UAT', 'In Prod', 'On hold', 'Retired'];
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const FIELD_GROUPS = ['Timeline', 'Integrations', 'Program'];
const TEXT_FIELDS = { brand: 120, pos: 120, payment: 120, menuSource: 120, kioskModel: 120, loyalty: 120, fiscal: 120 };

export class InputError extends Error {}
const bad = (m) => { throw new InputError(m); };
const isoNow = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

const cleanText = (v, max, what) => {
  if (typeof v !== 'string') bad(`${what} must be text`);
  const t = v.trim();
  if (t.length > max) bad(`${what} is at most ${max} characters`);
  return t;
};
const cleanDate = (v, what) => {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) bad(`${what} must be a date like 2026-12-10`);
  return v;
};
const cleanUrl = (v) => {
  const u = cleanText(v, 1000, 'url');
  let parsed;
  try { parsed = new URL(u); } catch { bad('url must be a full web address'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) bad('url must start with http or https');
  return u;
};

const exists = (id) => store.getTenant(id) || bad(`No tenant ${id}`);

const progress = (checklist) => {
  const items = checklist.flatMap((g) => g.items).filter((i) => !i.na);
  return { done: items.filter((i) => i.done).length, total: items.length, notApplicable: checklist.flatMap((g) => g.items).filter((i) => i.na).length };
};

/** Things that need a look. Only what is known from this page's own data; drift, offline and new stores come from later sources. */
export const warningsFor = (tenant, checklist, now = today(), drift = []) => {
  const out = [];
  if (drift.length && ['Onboarding', 'In UAT'].includes(tenant.status)) out.push({ kind: 's3-drift', text: `UAT and prod differ on ${drift.length} module${drift.length > 1 ? 's' : ''}: ${drift.slice(0, 3).join('; ')}${drift.length > 3 ? '…' : ''}` });
  if (tenant.status === 'Onboarding') {
    if (tenant.uatDate && tenant.uatDate < now) out.push({ kind: 'date-passed', text: `UAT date was ${tenant.uatDate} and status is still ${tenant.status}` });
    if (tenant.prodDate && tenant.prodDate < now) out.push({ kind: 'date-passed', text: `PROD date was ${tenant.prodDate} and status is still ${tenant.status}` });
    for (const g of checklist) for (const i of g.items) {
      if (!i.done && !i.na && i.due && i.due < now) out.push({ kind: 'date-passed', text: `Checklist: ${i.title} was due ${i.due}` });
    }
  }
  return out;
};

export const list = (now = today()) => store.listTenants().map((t) => {
  const checklist = store.listChecklist(t.id);
  return { ...t, checklist: progress(checklist), warnings: warningsFor(t, checklist, now, uatProdDrift(MIRROR_DIR, t.id)).length };
});

export const detail = (id, now = today()) => {
  const tenant = exists(id);
  const checklist = store.listChecklist(id);
  return { tenant, fields: store.listFields(id), fieldGroups: FIELD_GROUPS, links: store.listLinks(id), log: store.listLog(id), checklist, progress: progress(checklist), warnings: warningsFor(tenant, checklist, now, uatProdDrift(MIRROR_DIR, id)), statuses: STATUSES,
    facts: factsFor(id), changes: changesFor(id) };
};

const autoLog = (id, text) => store.addLog(id, 'auto', text, isoNow());

const startChecklistIfNeeded = (id) => {
  if (!store.hasChecklist(id)) store.replaceChecklist(id, DEFAULT_CHECKLIST.map((g) => ({ title: g.title, items: [...g.items] })));
};

export const create = ({ id, brand = '', status = 'Onboarding', uatDate = null, prodDate = null }) => {
  if (typeof id !== 'string' || !ID_RE.test(id.trim())) bad('id is letters, digits, dot, dash or underscore, like SAMPLE-PA');
  const tid = id.trim();
  if (store.getTenant(tid)) bad(`Tenant ${tid} already exists`);
  if (!STATUSES.includes(status)) bad(`status is one of ${STATUSES.join(', ')}`);
  store.insertTenant({ id: tid, brand: cleanText(brand, 120, 'brand'), status, uatDate: cleanDate(uatDate, 'uatDate'), prodDate: cleanDate(prodDate, 'prodDate') }, isoNow());
  autoLog(tid, `Tenant added with status ${status}`);
  if (status === 'Onboarding') startChecklistIfNeeded(tid);
  return tid;
};

export const update = (id, body = {}) => {
  const before = exists(id);
  const patch = {};
  for (const [k, max] of Object.entries(TEXT_FIELDS)) if (k in body) patch[k] = body[k] === null ? null : cleanText(body[k], max, k);
  if ('uatDate' in body) patch.uatDate = cleanDate(body.uatDate, 'uatDate');
  if ('prodDate' in body) patch.prodDate = cleanDate(body.prodDate, 'prodDate');
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) bad(`status is one of ${STATUSES.join(', ')}`);
    patch.status = body.status;
  }
  store.updateTenant(id, patch, isoNow());
  if (patch.status && patch.status !== before.status) {
    autoLog(id, `Status changed from ${before.status} to ${patch.status}`);
    if (patch.status === 'Onboarding') startChecklistIfNeeded(id);
  }
};

// ---- extra summary fields
const ownField = (id, fid) => { const f = store.getField(fid); if (!f || f.tenantId !== id) bad('No such field'); return f; };
export const addField = (id, { label, group = 'Program' }) => {
  exists(id);
  if (!FIELD_GROUPS.includes(group)) bad(`group is one of ${FIELD_GROUPS.join(', ')}`);
  return store.addField(id, group, cleanText(label, 60, 'label') || bad('label is needed'));
};
export const updateField = (id, fid, body = {}) => {
  const f = ownField(id, fid);
  store.updateField(fid,
    'label' in body ? (cleanText(body.label, 60, 'label') || bad('label is needed')) : f.label,
    'value' in body ? (body.value === null ? null : cleanText(body.value, 300, 'value')) : f.value);
};
export const deleteField = (id, fid) => { ownField(id, fid); store.deleteField(fid); };

// ---- links
export const addLink = (id, { label, url }) => { exists(id); return store.addLink(id, cleanText(label, 80, 'label') || bad('label is needed'), cleanUrl(url)); };
export const updateLink = (id, linkId, { label, url }) => {
  const l = store.getLink(linkId);
  if (!l || l.tenantId !== id) bad('No such link');
  store.updateLink(linkId, label === undefined ? l.label : (cleanText(label, 80, 'label') || bad('label is needed')), url === undefined ? l.url : cleanUrl(url));
};
export const deleteLink = (id, linkId) => { const l = store.getLink(linkId); if (!l || l.tenantId !== id) bad('No such link'); store.deleteLink(linkId); };

// ---- log
export const addNote = (id, { text }) => { exists(id); return store.addLog(id, 'note', cleanText(text, 2000, 'text') || bad('text is needed'), isoNow()); };
/** Only your own notes can be deleted; automatic entries stay as a record. */
export const deleteNote = (id, logId) => {
  const e = store.getLogEntry(logId);
  if (!e || e.tenantId !== id) bad('No such log entry');
  if (e.kind !== 'note') bad('Automatic entries cannot be deleted');
  store.deleteLog(logId);
};

// ---- checklist
const ownGroup = (id, gid) => { const g = store.getGroup(gid); if (!g || g.tenantId !== id) bad('No such group'); return g; };
const ownItem = (id, iid) => { const i = store.getItem(iid); if (!i || i.tenantId !== id) bad('No such item'); return i; };

export const addGroup = (id, { title }) => { exists(id); return store.addGroup(id, cleanText(title, 80, 'title') || bad('title is needed')); };
export const renameGroup = (id, gid, { title }) => { ownGroup(id, gid); store.renameGroup(gid, cleanText(title, 80, 'title') || bad('title is needed')); };
export const deleteGroup = (id, gid) => { ownGroup(id, gid); store.deleteGroup(gid); };
export const orderGroups = (id, { ids }) => {
  exists(id);
  const have = store.listChecklist(id).map((g) => g.id).sort((a, b) => a - b);
  if (!Array.isArray(ids) || [...ids].sort((a, b) => a - b).join() !== have.join()) bad('ids must list every group of this tenant once');
  store.orderGroups(ids);
};
export const addItem = (id, gid, { title }) => { ownGroup(id, gid); return store.addItem(gid, cleanText(title, 160, 'title') || bad('title is needed'), true); };
export const updateItem = (id, iid, body = {}) => {
  const i = ownItem(id, iid);
  store.updateItem(iid, {
    title: 'title' in body ? (cleanText(body.title, 160, 'title') || bad('title is needed')) : i.title,
    done: 'done' in body ? !!body.done : !!i.done,
    na: 'na' in body ? !!body.na : !!i.na,
    due: 'due' in body ? cleanDate(body.due, 'due') : i.due,
  });
};
export const deleteItem = (id, iid) => { ownItem(id, iid); store.deleteItem(iid); };
export const resetChecklist = (id) => {
  exists(id);
  store.replaceChecklist(id, DEFAULT_CHECKLIST.map((g) => ({ title: g.title, items: [...g.items] })));
  autoLog(id, 'Checklist reset to the default list');
};
