import express from 'express';
import { quickService } from '../services/quick/service.js';
import { sameMachineOnly } from './reviews.js';
import { isTicketKey } from '../services/quick/work.js';

// Quick Analysis: the last report, the run state, Run now, marking new tickets read, who has what, and Start work.
export const createQuickRouter = ({ service = quickService } = {}) => {
  const router = express.Router();

  // GET /api/quick/status  — cheap; the bell polls it
  router.get('/quick/status', (req, res) => res.json({ success: true, data: service.status() }));

  // GET /api/quick/report  — the stored report (null before the first run) and the run state
  router.get('/quick/report', (req, res) => res.json({ success: true, data: { report: service.currentReport(), status: service.status() } }));

  // GET /api/quick/team[?fresh=1]  — who has what, from the sprint (kept up to 2 minutes; fresh=1 reads it again): { team, fetchedAt }
  router.get('/quick/team', async (req, res) => {
    try { res.json({ success: true, data: await service.team({ fresh: req.query.fresh === '1' }) }); }
    catch (e) { res.status(502).json({ success: false, error: String(e?.message || e).split('\n')[0].slice(0, 200) }); }
  });

  // GET /api/quick/work  — the tickets that have a session in the Claude app, with the link that opens it
  router.get('/quick/work', async (req, res) => {
    try { res.json({ success: true, data: await service.workList() }); }
    catch (e) { res.status(500).json({ success: false, error: String(e?.message || e).split('\n')[0].slice(0, 200) }); }
  });

  // POST /api/quick/work/:key  — Start work: returns the claude:// link: the ticket's existing session in the Claude app, or a new one with /mydev ready to send
  router.post('/quick/work/:key', sameMachineOnly, async (req, res) => {
    const key = String(req.params.key || '').toUpperCase();
    if (!isTicketKey(key)) return res.status(400).json({ success: false, error: 'Not a ticket key' });
    try { res.status(201).json({ success: true, data: await service.startWork(key) }); }
    catch (e) { res.status(502).json({ success: false, error: String(e?.message || e).split('\n')[0].slice(0, 200) }); }
  });

  // POST /api/quick/run  — Run now. 202 when it started, 409 when a run is already going.
  router.post('/quick/run', sameMachineOnly, (req, res) => {
    if (!service.runNow()) return res.status(409).json({ success: false, error: 'A run is already in progress', data: service.status() });
    res.status(202).json({ success: true, data: service.status() });
  });

  // PUT /api/quick/new/:key/read  {"read": true|false}  — a ticket marked read is skipped from then on
  router.put('/quick/new/:key/read', (req, res) => {
    const key = String(req.params.key || '').toUpperCase();
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(key)) return res.status(400).json({ success: false, error: 'Not a ticket key' });
    if (!service.markRead(key, req.body?.read !== false)) return res.status(404).json({ success: false, error: `${key} is not in the new tickets` });
    res.json({ success: true, data: service.status() });
  });

  // POST /api/quick/viewed  — the page was opened: the bell clears until the next run finds something new
  router.post('/quick/viewed', (req, res) => { service.markViewed(); res.json({ success: true, data: service.status() }); });

  return router;
};

export default createQuickRouter();
