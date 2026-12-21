// "Start work": opens a new Claude Code session in the Claude desktop app with `/mydev <ticket>` ready to send, through the app's own link
// (claude://code/new?q=<prompt>&folder=<path>). The link only prefills the prompt: the app asks to confirm the folder and you press Enter.
// Only the ticket key goes into the prompt; the /mydev skill reads the ticket itself, so ticket text never reaches the prompt from here.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { CONFIG_FILE } from '../../../delivery/lib/paths.mjs';

const KEY = /^[A-Z][A-Z0-9]*-\d+$/;
export const isTicketKey = (k) => KEY.test(String(k || ''));

/** delivery/config.json "quickAnalysis.startWork": { cwd }. cwd is the folder the session opens in (default ~/Documents/git). */
export const workConfig = () => {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).quickAnalysis?.startWork || {}; } catch { /* defaults */ }
  return { cwd: typeof c.cwd === 'string' && c.cwd ? c.cwd.replace(/^~(?=\/|$)/, os.homedir()) : path.join(os.homedir(), 'Documents', 'git') };
};

/** The /mydev skill knows what to do with a ticket (read it, find the repo, propose, implement), so only the key is passed. */
export const promptFor = (key) => `/mydev ${key}`;

/** The link that opens a new session in the Claude app with the prompt ready. */
export const newSessionLink = (key, cfg = workConfig()) => {
  if (!isTicketKey(key)) throw new Error('Not a ticket key');
  return `claude://code/new?q=${encodeURIComponent(promptFor(key))}&folder=${encodeURIComponent(cfg.cwd)}`;
};

/** Where the Claude app keeps one small JSON file per Code session (<root>/<account>/<workspace>/local_<id>.json). */
const APP_SESSIONS = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions');

const HEAD = 4096;
/** The first few KB of a file as text (the session files are large; the fields needed are at the top). */
const head = (file) => {
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(HEAD); const n = fs.readSync(fd, buf, 0, HEAD, 0); return buf.toString('utf8', 0, n); } finally { fs.closeSync(fd); }
};
const field = (text, name, re) => text.match(new RegExp(`"${name}"\\s*:\\s*${re}`))?.[1];

/**
 * The sessions in the Claude app that are about a ticket: those whose title starts with the ticket key (the app titles a session after the first
 * message, so a session started from /mydev NGK-123 is titled NGK-123). Only the id, title, archived flag and last activity are read, from the top of each file.
 * Resolves with a Map: ticket key -> { sessionId, title, link } for the most recently active one that is not archived. Cached for a few seconds.
 */
let cache = { root: '', at: 0, value: new Map() };
// What was read from each file, kept until the file changes (same size and modified time). Old and archived sessions are read once and then only stat-ed.
const parsed = new Map();   // file path -> { sig, info: { key, sessionId, title, at } | null }
const infoOf = (file, st) => {
  const sig = `${st.size}:${st.mtimeMs}`;
  const hit = parsed.get(file);
  if (hit && hit.sig === sig) return hit.info;
  let info = null;
  try {
    const h = head(file);
    const title = field(h, 'title', '"((?:[^"\\\\]|\\\\.)*)"');
    const key = String(title || '').match(/^([A-Z][A-Z0-9]*-\d+)\b/)?.[1];
    const id = field(h, 'sessionId', '"(local_[\\w-]+)"');
    if (key && id && field(h, 'isArchived', '(true|false)') !== 'true') info = { key, sessionId: id, title, at: Number(field(h, 'lastActivityAt', '(\\d+)')) || 0 };
  } catch { /* unreadable: not counted */ }
  parsed.set(file, { sig, info });
  return info;
};
export const appSessions = (root = APP_SESSIONS, { maxAgeMs = 5000 } = {}) => {
  if (cache.root === root && Date.now() - cache.at < maxAgeMs) return cache.value;
  const best = new Map();
  const seen = new Set();
  let accounts = [];
  try { accounts = fs.readdirSync(root); } catch { return best; }
  for (const a of accounts) {
    let spaces = [];
    try { spaces = fs.readdirSync(path.join(root, a)); } catch { continue; }
    for (const w of spaces) {
      let files = [];
      try { files = fs.readdirSync(path.join(root, a, w)).filter((f) => /^local_[\w-]+\.json$/.test(f)); } catch { continue; }
      for (const f of files) {
        const file = path.join(root, a, w, f);
        let st;
        try { st = fs.statSync(file); } catch { continue; }
        seen.add(file);
        const i = infoOf(file, st);
        if (i && (!best.has(i.key) || i.at > best.get(i.key).at)) best.set(i.key, { at: i.at, sessionId: i.sessionId, title: i.title, link: `claude://claude.ai/epitaxy/${i.sessionId}` });
      }
    }
  }
  for (const k of parsed.keys()) if (k.startsWith(root) && !seen.has(k)) parsed.delete(k);   // deleted sessions are forgotten
  const value = new Map([...best].map(([k, v]) => [k, { sessionId: v.sessionId, title: v.title, link: v.link }]));
  cache = { root, at: Date.now(), value };
  return value;
};
