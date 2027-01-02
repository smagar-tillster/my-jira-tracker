// POST /reviews/skip-outdated skips only drafts whose PR moved on or closed. Made-up numbers; GitHub is faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NGK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'skip-'));
const { REVIEWS_DIR, SCHEMA, listReviews } = await import('../lib/reviews.mjs');
const { createReviewsRouter } = await import('../../src/routes/reviews.js');
const express = (await import('../../node_modules/express/index.js')).default;

test('skips the drafts that are out of date and keeps the current one', async () => {
  fs.mkdirSync(path.join(REVIEWS_DIR, 'kiosk-ui'), { recursive: true });
  for (const [number, sha] of [[1, 'aaaaaaa1'], [2, 'bbbbbbb2'], [3, 'ccccccc3']]) {
    fs.writeFileSync(path.join(REVIEWS_DIR, 'kiosk-ui', `${number}__${sha.slice(0, 7)}.json`), JSON.stringify({ schema: SCHEMA, repo: 'kiosk-ui', number, headSha: sha, status: 'draft', generatedAt: '2030-01-01T00:00:00Z' }));
  }
  const gh = async (args) => (args.includes('Tillster/kiosk-ui') ? [{ number: 1, headRefOid: 'aaaaaaa1' }, { number: 2, headRefOid: 'newhead9' }] : []);
  const app = express(); app.use(express.json()); app.use('/api', createReviewsRouter({ gh }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/reviews/skip-outdated`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const body = await res.json();
    assert.equal(res.status, 200, body.error);
    assert.deepEqual(body.data.skipped.sort(), ['kiosk-ui#2', 'kiosk-ui#3']);
    assert.deepEqual(listReviews().map((r) => r.number), [1]);
  } finally { server.close(); }
});
