// Skipped, outdated and old posted reviews are cut down to stubs. Made-up repo and numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NGK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
const { REVIEWS_DIR, SCHEMA, listReviews, pruneReviews } = await import('../lib/reviews.mjs');

test('keeps drafts and recent posts; prunes skipped, stale and older posts to a stub', () => {
  const now = Date.parse('2030-01-20T00:00:00Z');
  fs.mkdirSync(path.join(REVIEWS_DIR, 'demo'), { recursive: true });
  const put = (number, status, extra = {}) => fs.writeFileSync(path.join(REVIEWS_DIR, 'demo', `${number}__abcdef1.json`),
    JSON.stringify({ schema: SCHEMA, repo: 'demo', number, headSha: 'abcdef1234', status, body: 'text', generatedAt: '2030-01-01T00:00:00Z', ...extra }));
  put(1, 'draft'); put(2, 'posted', { postedAt: '2030-01-18T00:00:00Z' }); put(3, 'posted', { postedAt: '2030-01-02T00:00:00Z' }); put(4, 'skipped'); put(5, 'stale');
  assert.equal(pruneReviews(now), 3);
  assert.deepEqual(listReviews().map((r) => r.number).sort(), [1, 2]);
  const all = listReviews({ includePruned: true });
  assert.equal(all.length, 5);
  assert.ok(all.filter((r) => r.pruned).every((r) => r.body === undefined));
  assert.equal(pruneReviews(now), 0);
});
