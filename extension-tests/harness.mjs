// Test harness for the Applytic extension.
//
// openPage()       - a jsdom window with a mocked `chrome`, controllable
//                    setTimeout, and shared.js + card.js already loaded.
// loadBackground() - background.js imported fresh with a mocked chrome/fetch.
//
// The extension code under test is loaded from ../extension (override with
// APPLYTIC_EXT_DIR). Nothing in the extension is modified or wrapped.

import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const EXT_DIR = process.env.APPLYTIC_EXT_DIR || path.resolve(here, '../extension');

export const read = (rel) => fs.readFileSync(path.join(EXT_DIR, rel), 'utf8');
export const fixture = (name) => fs.readFileSync(path.join(here, 'fixtures', name), 'utf8');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(cond, timeout = 3000, step = 10) {
  const start = Date.now();
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error('waitFor timed out: ' + cond.toString());
    await sleep(step);
  }
}

// Lets a test fire the card's timers (collapse 8000ms, done-hide 2500ms) on demand
// instead of waiting for them. Only window.setTimeout is replaced; setInterval
// (the 1.5s watcher poll) stays real.
function installTimers(window) {
  const pending = new Map();
  let next = 1;
  window.setTimeout = (fn, ms = 0) => {
    const id = next++;
    pending.set(id, { fn, ms });
    return id;
  };
  window.clearTimeout = (id) => { pending.delete(id); };
  return {
    pending,
    count: (ms) => [...pending.values()].filter((t) => t.ms === ms).length,
    fire(ms) {
      for (const [id, t] of [...pending]) {
        if (t.ms === ms) { pending.delete(id); t.fn(); }
      }
    },
  };
}

// ── page (content-script side) ───────────────────────────────────────────────

export function openPage({
  url = 'https://www.linkedin.com/jobs/view/1/',
  html = '<!doctype html><html><head><title>x</title></head><body></body></html>',
  store = {},
  dup = null,
  addResult = { ok: true, queued: false },
} = {}) {
  const dom = new JSDOM(html, {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(), // swallow the extension's console.log noise
  });
  const window = dom.window;
  const timers = installTimers(window);

  const sent = [];
  const onMessage = [];
  const onChanged = [];
  const state = { dup, addResult };

  window.chrome = {
    runtime: {
      id: 'test-extension-id',
      onMessage: { addListener: (fn) => onMessage.push(fn) },
      sendMessage: async (msg) => {
        sent.push(msg);
        if (msg.type === 'ADD_APPLICATION') {
          return typeof state.addResult === 'function' ? state.addResult(msg) : state.addResult;
        }
        if (msg.type === 'CHECK_DUPLICATE') return { ok: true, duplicate: state.dup };
        return { ok: true };
      },
    },
    storage: {
      local: {
        get: async (k) => ({ [k]: store[k] }),
        set: async (o) => { Object.assign(store, o); },
      },
      onChanged: { addListener: (fn) => onChanged.push(fn) },
    },
  };

  window.eval(read('content-scripts/shared.js'));
  window.eval(read('content-scripts/card.js'));

  const page = {
    window,
    document: window.document,
    store,
    sent,
    state,
    timers,
    count: (type) => sent.filter((m) => m.type === type).length,

    loadAdapter(file) {
      window.eval(read(`content-scripts/${file}`));
      return page;
    },

    // The popup's path: ask the content script for the job on this page.
    getCurrentJob() {
      return new Promise((resolve) => {
        for (const fn of onMessage) fn({ type: 'GET_CURRENT_JOB' }, {}, resolve);
      });
    },

    // Simulates the options page changing a setting.
    setStorage(obj) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        changes[k] = { oldValue: store[k], newValue: v };
        store[k] = v;
      }
      for (const fn of onChanged) fn(changes, 'local');
    },

    // SPA navigation: URL and <title> change without a page load.
    navigate(urlPath, title) {
      window.history.pushState({}, '', urlPath);
      if (title != null) window.document.title = title;
    },

    card: () => {
      const host = window.document.getElementById('applytic-card-host');
      return host ? host.shadowRoot : null;
    },
    cardHost: () => window.document.getElementById('applytic-card-host'),
    text: () => { const c = page.card(); return c ? c.textContent : ''; },
    button: (label) => {
      const c = page.card();
      return c ? [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === label) : null;
    },
    click: (label) => {
      const b = page.button(label);
      if (!b) throw new Error(`no "${label}" button; card text: ${page.text()}`);
      b.click();
    },

    close: () => window.close(),
  };
  return page;
}

// Convenience: open a page from a fixture file.
export function openFixture(name, opts = {}) {
  return openPage({ ...opts, html: fixture(name) });
}

// ── background (service worker side) ─────────────────────────────────────────

let loadCount = 0;

// Imports background.js fresh (new module state per call). background.js is an
// ES module but extension/ has no package.json, so it is copied beside a
// {"type":"module"} package.json in a temp dir first.
export async function loadBackground({ store = {}, fetchHandler } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `applytic-bg-${++loadCount}-`));
  fs.mkdirSync(path.join(dir, 'lib'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(EXT_DIR, 'background.js'), path.join(dir, 'background.js'));
  fs.copyFileSync(path.join(EXT_DIR, 'lib/pkce.js'), path.join(dir, 'lib/pkce.js'));

  let listener;
  const badge = [];
  globalThis.chrome = {
    identity: { getRedirectURL: () => 'https://test.chromiumapp.org/' },
    storage: {
      local: {
        get: async (k) => ({ [k]: store[k] }),
        // 1ms delay so overlapping operations can actually interleave
        set: async (o) => { await sleep(1); Object.assign(store, o); },
        remove: async (k) => { delete store[k]; },
      },
    },
    tabs: { onUpdated: { addListener() {} } },
    action: {
      setBadgeText: async (o) => { badge.push(o); },
      setBadgeBackgroundColor: async () => {},
    },
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
  };

  const calls = []; // every fetch the background makes
  globalThis.fetch = async (url, opts = {}) => {
    const call = { url: String(url), method: opts.method || 'GET', body: opts.body, headers: opts.headers };
    calls.push(call);
    if (fetchHandler) {
      const r = await fetchHandler(call);
      if (r) return r;
    }
    if (call.method === 'POST' && call.url.endsWith('/applications')) {
      return { ok: true, status: 201, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({ applications: [] }) };
  };

  await import(pathToFileURL(path.join(dir, 'background.js')).href);

  const api = {
    store,
    badge,
    calls,
    posts: () => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/applications')),
    postedBodies: () => api.posts().map((c) => JSON.parse(c.body)),
    send: (msg, sender = {}) => new Promise((resolve) => listener(msg, sender, resolve)),
    signIn: () => {
      store.applytic_auth = { idToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 3_600_000 };
    },
    queue: async () => (await api.send({ type: 'GET_QUEUE' })).queue,
  };
  return api;
}

export const job = (n, extra = {}) => ({
  company: 'Acme',
  role: `Engineer ${n}`,
  source: 'linkedin',
  jobDescUrl: `https://www.linkedin.com/jobs/view/${n}/`,
  ...extra,
});

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
