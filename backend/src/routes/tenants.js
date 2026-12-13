import express from 'express';
import * as service from '../services/tenants/service.js';
import { sameMachineOnly } from './reviews.js';
import * as s3 from '../services/tenants/s3sync.js';

// Tenant pages: summary, onboarding checklist, links and log. Reads are open to the app; every write is from the Mac running it.
export const createTenantsRouter = ({ svc = service, sync = s3 } = {}) => {
  const router = express.Router();
  const num = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };

  /** Runs a handler; a rejected input is a 400 with its message, anything else a 500. */
  const h = (fn, status = 200) => (req, res) => {
    try {
      const data = fn(req);
      res.status(status).json({ success: true, data: data === undefined ? null : data });
    } catch (e) {
      if (e instanceof svc.InputError) return res.status(400).json({ success: false, error: e.message });
      console.error('Tenant route failed:', e.message);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  };

  router.get('/tenants', h(() => svc.list()));
  // Refresh from S3 (sync the local copy with the AWS CLI, then scan it); runs in the background, poll the status.
  router.get('/tenants-refresh/status', h(() => sync.status()));
  router.post('/tenants-refresh', sameMachineOnly, h((req) => sync.startRefresh({ sync: req.body?.sync !== false }), 202));
  router.post('/tenants', sameMachineOnly, h((req) => ({ id: svc.create(req.body || {}) }), 201));
  router.get('/tenants/:id', h((req) => svc.detail(req.params.id)));
  router.patch('/tenants/:id', sameMachineOnly, h((req) => { svc.update(req.params.id, req.body || {}); return svc.detail(req.params.id); }));

  router.post('/tenants/:id/fields', sameMachineOnly, h((req) => ({ id: svc.addField(req.params.id, req.body || {}) }), 201));
  router.patch('/tenants/:id/fields/:fid', sameMachineOnly, h((req) => svc.updateField(req.params.id, num(req.params.fid), req.body || {})));
  router.delete('/tenants/:id/fields/:fid', sameMachineOnly, h((req) => svc.deleteField(req.params.id, num(req.params.fid))));

  router.post('/tenants/:id/links', sameMachineOnly, h((req) => ({ id: svc.addLink(req.params.id, req.body || {}) }), 201));
  router.patch('/tenants/:id/links/:linkId', sameMachineOnly, h((req) => svc.updateLink(req.params.id, num(req.params.linkId), req.body || {})));
  router.delete('/tenants/:id/links/:linkId', sameMachineOnly, h((req) => svc.deleteLink(req.params.id, num(req.params.linkId))));

  router.post('/tenants/:id/log', sameMachineOnly, h((req) => ({ id: svc.addNote(req.params.id, req.body || {}) }), 201));
  router.delete('/tenants/:id/log/:logId', sameMachineOnly, h((req) => svc.deleteNote(req.params.id, num(req.params.logId))));

  router.post('/tenants/:id/checklist/groups', sameMachineOnly, h((req) => ({ id: svc.addGroup(req.params.id, req.body || {}) }), 201));
  router.put('/tenants/:id/checklist/order', sameMachineOnly, h((req) => svc.orderGroups(req.params.id, req.body || {})));
  router.post('/tenants/:id/checklist/reset', sameMachineOnly, h((req) => svc.resetChecklist(req.params.id)));
  router.patch('/tenants/:id/checklist/groups/:gid', sameMachineOnly, h((req) => svc.renameGroup(req.params.id, num(req.params.gid), req.body || {})));
  router.delete('/tenants/:id/checklist/groups/:gid', sameMachineOnly, h((req) => svc.deleteGroup(req.params.id, num(req.params.gid))));
  router.post('/tenants/:id/checklist/groups/:gid/items', sameMachineOnly, h((req) => ({ id: svc.addItem(req.params.id, num(req.params.gid), req.body || {}) }), 201));
  router.patch('/tenants/:id/checklist/items/:iid', sameMachineOnly, h((req) => svc.updateItem(req.params.id, num(req.params.iid), req.body || {})));
  router.delete('/tenants/:id/checklist/items/:iid', sameMachineOnly, h((req) => svc.deleteItem(req.params.id, num(req.params.iid))));

  return router;
};

export default createTenantsRouter();
