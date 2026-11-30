// Tenant pages persistence (SQLite, see db/database.js). Plain reads and writes; the rules are in service.js.
import { getDb } from '../../db/database.js';

const tenantRow = (r) => r && ({
  id: r.id, brand: r.brand, status: r.status, uatDate: r.uat_date, prodDate: r.prod_date, pos: r.pos, payment: r.payment,
  menuSource: r.menu_source, kioskModel: r.kiosk_model, loyalty: r.loyalty, fiscal: r.fiscal, createdAt: r.created_at, updatedAt: r.updated_at,
});

export const listTenants = () => getDb().prepare('SELECT * FROM tenants ORDER BY id').all().map(tenantRow);
export const getTenant = (id) => tenantRow(getDb().prepare('SELECT * FROM tenants WHERE id = ?').get(id));

export const insertTenant = (t, now) => getDb().prepare(
  'INSERT INTO tenants (id, brand, status, uat_date, prod_date, created_at, updated_at) VALUES (@id, @brand, @status, @uatDate, @prodDate, @now, @now)',
).run({ uatDate: null, prodDate: null, ...t, now });

const COLUMNS = { brand: 'brand', status: 'status', uatDate: 'uat_date', prodDate: 'prod_date', pos: 'pos', payment: 'payment', menuSource: 'menu_source', kioskModel: 'kiosk_model', loyalty: 'loyalty', fiscal: 'fiscal' };
export const SUMMARY_FIELDS = Object.keys(COLUMNS);

/** `patch` holds only keys of SUMMARY_FIELDS (the service checks them). */
export const updateTenant = (id, patch, now) => {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  const sets = keys.map((k) => `${COLUMNS[k]} = @${k}`).join(', ');
  getDb().prepare(`UPDATE tenants SET ${sets}, updated_at = @now WHERE id = @id`).run({ ...patch, id, now });
};

// ---- links
export const listLinks = (tenantId) => getDb().prepare('SELECT id, label, url FROM tenant_links WHERE tenant_id = ? ORDER BY sort, id').all(tenantId);
export const getLink = (id) => getDb().prepare('SELECT id, tenant_id AS tenantId, label, url FROM tenant_links WHERE id = ?').get(id);
export const addLink = (tenantId, label, url) => {
  const sort = (getDb().prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM tenant_links WHERE tenant_id = ?').get(tenantId)).n;
  return getDb().prepare('INSERT INTO tenant_links (tenant_id, label, url, sort) VALUES (?, ?, ?, ?)').run(tenantId, label, url, sort).lastInsertRowid;
};
export const updateLink = (id, label, url) => getDb().prepare('UPDATE tenant_links SET label = ?, url = ? WHERE id = ?').run(label, url, id);
export const deleteLink = (id) => getDb().prepare('DELETE FROM tenant_links WHERE id = ?').run(id);

// ---- extra summary fields (added by the user, per tenant)
export const listFields = (tenantId) => getDb().prepare('SELECT id, grp AS "group", label, value FROM tenant_fields WHERE tenant_id = ? ORDER BY sort, id').all(tenantId);
export const getField = (id) => getDb().prepare('SELECT id, tenant_id AS tenantId, grp AS "group", label, value FROM tenant_fields WHERE id = ?').get(id);
export const addField = (tenantId, group, label) => {
  const sort = getDb().prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM tenant_fields WHERE tenant_id = ?').get(tenantId).n;
  return getDb().prepare('INSERT INTO tenant_fields (tenant_id, grp, label, value, sort) VALUES (?, ?, ?, NULL, ?)').run(tenantId, group, label, sort).lastInsertRowid;
};
export const updateField = (id, label, value) => getDb().prepare('UPDATE tenant_fields SET label = ?, value = ? WHERE id = ?').run(label, value, id);
export const deleteField = (id) => getDb().prepare('DELETE FROM tenant_fields WHERE id = ?').run(id);

// ---- log
export const listLog = (tenantId, limit = 200) => getDb().prepare('SELECT id, at, kind, text FROM tenant_log WHERE tenant_id = ? ORDER BY at DESC, id DESC LIMIT ?').all(tenantId, limit);
export const getLogEntry = (id) => getDb().prepare('SELECT id, tenant_id AS tenantId, kind FROM tenant_log WHERE id = ?').get(id);
export const addLog = (tenantId, kind, text, at) => getDb().prepare('INSERT INTO tenant_log (tenant_id, at, kind, text) VALUES (?, ?, ?, ?)').run(tenantId, at, kind, text).lastInsertRowid;
export const deleteLog = (id) => getDb().prepare('DELETE FROM tenant_log WHERE id = ?').run(id);

// ---- checklist
export const listChecklist = (tenantId) => {
  const db = getDb();
  const groups = db.prepare('SELECT id, title FROM tenant_check_groups WHERE tenant_id = ? ORDER BY sort, id').all(tenantId);
  const items = db.prepare(
    `SELECT i.id, i.group_id AS groupId, i.title, i.done, i.na, i.due, i.added FROM tenant_check_items i
     JOIN tenant_check_groups g ON g.id = i.group_id WHERE g.tenant_id = ? ORDER BY i.sort, i.id`,
  ).all(tenantId).map((i) => ({ ...i, done: !!i.done, na: !!i.na, added: !!i.added }));
  return groups.map((g) => ({ ...g, items: items.filter((i) => i.groupId === g.id) }));
};
export const hasChecklist = (tenantId) => getDb().prepare('SELECT 1 FROM tenant_check_groups WHERE tenant_id = ? LIMIT 1').get(tenantId) !== undefined;
export const getGroup = (id) => getDb().prepare('SELECT id, tenant_id AS tenantId, title FROM tenant_check_groups WHERE id = ?').get(id);
export const getItem = (id) => getDb().prepare(
  'SELECT i.id, i.group_id AS groupId, g.tenant_id AS tenantId, i.title, i.done, i.na, i.due FROM tenant_check_items i JOIN tenant_check_groups g ON g.id = i.group_id WHERE i.id = ?',
).get(id);
export const addGroup = (tenantId, title) => {
  const sort = getDb().prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM tenant_check_groups WHERE tenant_id = ?').get(tenantId).n;
  return getDb().prepare('INSERT INTO tenant_check_groups (tenant_id, title, sort) VALUES (?, ?, ?)').run(tenantId, title, sort).lastInsertRowid;
};
export const renameGroup = (id, title) => getDb().prepare('UPDATE tenant_check_groups SET title = ? WHERE id = ?').run(title, id);
export const deleteGroup = (id) => getDb().prepare('DELETE FROM tenant_check_groups WHERE id = ?').run(id);
/** `ids` is the new order of the tenant's group ids. */
export const orderGroups = (ids) => {
  const upd = getDb().prepare('UPDATE tenant_check_groups SET sort = ? WHERE id = ?');
  getDb().transaction((list) => list.forEach((id, i) => upd.run(i + 1, id)))(ids);
};
export const addItem = (groupId, title, added) => {
  const sort = getDb().prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM tenant_check_items WHERE group_id = ?').get(groupId).n;
  return getDb().prepare('INSERT INTO tenant_check_items (group_id, title, added, sort) VALUES (?, ?, ?, ?)').run(groupId, title, added ? 1 : 0, sort).lastInsertRowid;
};
export const updateItem = (id, { title, done, na, due }) => getDb().prepare('UPDATE tenant_check_items SET title = ?, done = ?, na = ?, due = ? WHERE id = ?').run(title, done ? 1 : 0, na ? 1 : 0, due, id);
export const deleteItem = (id) => getDb().prepare('DELETE FROM tenant_check_items WHERE id = ?').run(id);

/** Replaces the tenant's whole checklist with `groups` ([{ title, items: [title] }]). */
export const replaceChecklist = (tenantId, groups) => {
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM tenant_check_groups WHERE tenant_id = ?').run(tenantId);
    const g = db.prepare('INSERT INTO tenant_check_groups (tenant_id, title, sort) VALUES (?, ?, ?)');
    const i = db.prepare('INSERT INTO tenant_check_items (group_id, title, sort) VALUES (?, ?, ?)');
    groups.forEach((grp, gi) => {
      const gid = g.run(tenantId, grp.title, gi + 1).lastInsertRowid;
      grp.items.forEach((t, ii) => i.run(gid, t, ii + 1));
    });
  })();
};
