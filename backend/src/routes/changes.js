import express from 'express';
import * as service from '../services/changes/service.js';
import * as repoSummary from '../services/changes/repoSummary.js';
import { sameMachineOnly } from './reviews.js';

// Changes tab: repo builds and S3 changes over a date range. Reads are open to the app; Refresh runs git fetch and the AWS sync, so it is from the Mac running it.
export const createChangesRouter = ({ svc = service, ai = repoSummary } = {}) => {
  const router = express.Router();
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

  router.get('/changes', async (req, res) => {
    try {
      const from = isDay(req.query.from) ? req.query.from : svc.yesterday();
      const to = isDay(req.query.to) ? req.query.to : from;
      if (to < from) return res.status(400).json({ success: false, error: 'The end date is before the start date.' });
      res.json({ success: true, data: await svc.report({ from, to, envs: list(req.query.env).map((e) => e.toUpperCase()), tenants: list(req.query.tenant) }) });
    } catch (e) { console.error('Changes report failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
  });
  const range = (req) => {
    const from = isDay(req.query.from ?? req.body?.from) ? (req.query.from ?? req.body.from) : svc.yesterday();
    const to = isDay(req.query.to ?? req.body?.to) ? (req.query.to ?? req.body.to) : from;
    return { from, to };
  };
  // Repo builds (tags) in the range, for the PR section's "Repo updates"
  router.get('/changes/repos', async (req, res) => {
    try { const { from, to } = range(req); res.json({ success: true, data: await svc.reposReport({ from, to }) }); }
    catch (e) { console.error('Repo builds failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
  });
  // git fetch on every kiosk repo so the newest tags are there; can take a minute or two
  router.post('/changes/repos/fetch', sameMachineOnly, async (req, res) => {
    try { res.json({ success: true, data: { errors: await svc.fetchRepos() } }); }
    catch (e) { console.error('Repo fetch failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
  });
  // The saved AI summary for the range, or null. Never calls the model.
  router.get('/changes/repos/summary', async (req, res) => {
    try { const { from, to } = range(req); res.json({ success: true, data: await ai.cachedSummary({ from, to }) }); }
    catch (e) { console.error('Repo summary lookup failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
  });
  // Asks the model for the summary (one at a time)
  router.post('/changes/repos/summary', sameMachineOnly, async (req, res) => {
    try {
      const { from, to } = range(req);
      const r = await ai.generateSummary({ from, to, force: req.body?.force === true });
      if (r.busy) return res.status(409).json({ success: false, error: r.reason });
      if (!r.ok) return res.status(502).json({ success: false, error: r.reason });
      const { ok, ...data } = r; res.json({ success: true, data });
    } catch (e) { console.error('Repo summary failed:', e.message); res.status(500).json({ success: false, error: 'Internal server error' }); }
  });
  router.get('/changes/status', (req, res) => res.json({ success: true, data: svc.status() }));
  router.post('/changes/refresh', sameMachineOnly, (req, res) => res.status(202).json({ success: true, data: svc.startRefresh() }));
  return router;
};

export default createChangesRouter();
