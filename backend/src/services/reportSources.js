import fs from 'fs/promises';
import path from 'path';

// Where report-writing jobs drop HTML. Each subfolder of the reports root is one report source (one tab in the tracker).
// Folders that predate the root keep working: a built-in source reads its folder under the root when that folder has
// reports in it, and falls back to its old folder otherwise.

const REPORT_EXTS = new Set(['.html', '.htm', '.md', '.markdown']);
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** True when `dir` holds at least one report file (looks up to `depth` folders down, stops at the first hit). */
export async function hasReports(dir, depth = 3) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    if (e.isFile() && REPORT_EXTS.has(path.extname(e.name).toLowerCase())) return true;
  }
  if (depth <= 0) return false;
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || !e.isDirectory()) continue;
    if (await hasReports(path.join(dir, e.name), depth - 1)) return true;
  }
  return false;
}

/** "sprint-grooming" -> "Sprint Grooming", "uiTester" -> "Ui Tester". */
export const prettyLabel = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_.]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Builds the id -> source map.
 * `builtIn`: { id: { label, dir, folder?, hideCss? } }. `folder` is the name under the reports root that replaces `dir`
 * once it has reports. Every other subfolder of `reportsRoot` becomes a source of its own, flagged `dynamic`.
 */
export async function resolveSources({ reportsRoot, builtIn }) {
  const out = {};
  const claimed = new Set();

  for (const [id, def] of Object.entries(builtIn)) {
    let dir = def.dir;
    if (def.folder && reportsRoot) {
      claimed.add(def.folder);
      const candidate = path.join(reportsRoot, def.folder);
      if (await hasReports(candidate)) dir = candidate;
    }
    out[id] = { ...def, dir, dynamic: false };
  }

  if (reportsRoot) {
    let entries = [];
    try {
      entries = await fs.readdir(reportsRoot, { withFileTypes: true });
    } catch {
      /* root missing or not reachable: only the built-in sources are offered */
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || claimed.has(e.name) || !SAFE_ID.test(e.name) || Object.hasOwn(out, e.name)) continue;
      out[e.name] = { label: prettyLabel(e.name), dir: path.join(reportsRoot, e.name), dynamic: true };
    }
  }
  return out;
}
