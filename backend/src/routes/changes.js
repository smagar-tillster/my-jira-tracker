import express from 'express';
import * as service from '../services/changes/service.js';
import * as repoSummary from '../services/changes/repoSummary.js';
import { sameMachineOnly } from './reviews.js';

// Repo builds and summaries over a date range. Reads are open to the app; git fetch and the model call are from the Mac running it.
export const createChangesRouter = ({ svc = service, ai = repoSummary } = {}) => {
  const router = express.Router();
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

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
  return router;
};

export default createChangesRouter();
