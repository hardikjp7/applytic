// background.js: offline queue (lock, dedupe, persistence), local dateApplied,
// duplicate detection, error handling, token refresh, toolbar badge.
//
// Tests in this file run one after another and each loads a fresh copy of the
// module, so nothing leaks between them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBackground, job, localDate, sleep } from './harness.mjs';

const json = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });

// ── queue basics ────────────────────────────────────────────────────────────

test('signed out: Add is queued, not posted', async () => {
  const bg = await loadBackground();
  const res = await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.deepEqual(res, { ok: true, queued: true });
  assert.equal(bg.posts().length, 0);
  assert.equal((await bg.queue()).length, 1);
});

test('queue: the same jobDescUrl is only queued once', async () => {
  const bg = await loadBackground();
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  await bg.send({ type: 'ADD_APPLICATION', payload: job(2) });
  const q = await bg.queue();
  assert.deepEqual(q.map((i) => i.role), ['Engineer 1', 'Engineer 2']);
});

test('queue: items without a url are never treated as duplicates of each other', async () => {
  const bg = await loadBackground();
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1, { jobDescUrl: '' }) });
  await bg.send({ type: 'ADD_APPLICATION', payload: job(2, { jobDescUrl: '' }) });
  assert.equal((await bg.queue()).length, 2);
});

// ── local date ──────────────────────────────────────────────────────────────

test('date: Add stamps the local date at click time, even when queued', async () => {
  const bg = await loadBackground();
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.equal((await bg.queue())[0].dateApplied, localDate());
});

test('date: a live POST carries dateApplied', async () => {
  const bg = await loadBackground();
  bg.signIn();
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  const [body] = bg.postedBodies();
  assert.equal(body.dateApplied, localDate());
  assert.equal(body.status, 'applied');
  assert.equal(body.company, 'Acme');
});

test('date: a queued item keeps its click-day date when it syncs later', async () => {
  const bg = await loadBackground();
  bg.store.applytic_pending_queue = [{ ...job(1), dateApplied: '2026-01-05', queuedAt: 1 }];
  bg.signIn();
  await bg.send({ type: 'FLUSH_QUEUE_NOW' });
  assert.equal(bg.postedBodies()[0].dateApplied, '2026-01-05');
});

test('date: a 1.0.x queued item with no dateApplied falls back to the local day it was queued', async () => {
  const bg = await loadBackground();
  const queuedAt = new Date(2026, 10, 3, 1, 30).getTime(); // 01:30 local, the early-morning case
  bg.store.applytic_pending_queue = [{ ...job(1), queuedAt }];
  bg.signIn();
  await bg.send({ type: 'FLUSH_QUEUE_NOW' });
  assert.equal(bg.postedBodies()[0].dateApplied, '2026-11-03');
});

// ── concurrency / persistence ───────────────────────────────────────────────

test('flush: three concurrent flushes post each queued item exactly once', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => { if (c.method === 'POST') await sleep(20); },
  });
  bg.store.applytic_pending_queue = [{ ...job(1), queuedAt: 1 }, { ...job(2), queuedAt: 2 }];
  bg.signIn();
  await Promise.all([1, 2, 3].map(() => bg.send({ type: 'FLUSH_QUEUE_NOW' })));
  assert.equal(bg.posts().length, 2);
  assert.equal((await bg.queue()).length, 0);
});

test('flush: an item added while a flush is running is not lost', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => { if (c.method === 'POST') await sleep(30); },
  });
  bg.store.applytic_pending_queue = [{ ...job(10), queuedAt: 1 }, { ...job(11), queuedAt: 2 }];
  bg.signIn();
  const flushing = bg.send({ type: 'FLUSH_QUEUE_NOW' });
  await sleep(15);
  const adding = bg.send({ type: 'ADD_APPLICATION', payload: job(12) });
  await Promise.all([flushing, adding]);
  const posted = bg.postedBodies().map((b) => b.role);
  const left = (await bg.queue()).map((i) => i.role);
  assert.ok(posted.includes('Engineer 12') || left.includes('Engineer 12'));
  for (const r of ['Engineer 10', 'Engineer 11']) {
    assert.equal(posted.filter((x) => x === r).length, 1, `${r} posted once`);
  }
});

test('flush: persists after every item, so a stop mid-flush leaves only the unsent ones', async () => {
  let n = 0;
  const bg = await loadBackground({
    fetchHandler: async (c) => {
      if (c.method === 'POST' && ++n === 2) throw new Error('offline'); // second post fails
    },
  });
  bg.store.applytic_pending_queue = [
    { ...job(1), queuedAt: 1 }, { ...job(2), queuedAt: 2 }, { ...job(3), queuedAt: 3 },
  ];
  bg.signIn();
  await bg.send({ type: 'FLUSH_QUEUE_NOW' });
  assert.deepEqual((await bg.queue()).map((i) => i.role), ['Engineer 2', 'Engineer 3']);
});

test('flush: a non-retryable item is dropped and the rest still sync', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => {
      if (c.method === 'POST' && JSON.parse(c.body).role === 'Engineer 1') {
        return json(400, { error: 'Validation error' });
      }
    },
  });
  bg.store.applytic_pending_queue = [{ ...job(1), queuedAt: 1 }, { ...job(2), queuedAt: 2 }];
  bg.signIn();
  await bg.send({ type: 'FLUSH_QUEUE_NOW' });
  assert.equal((await bg.queue()).length, 0);
  assert.deepEqual(bg.postedBodies().map((b) => b.role), ['Engineer 1', 'Engineer 2']);
});

test('remove: by queuedAt hits the right item even if the index is stale', async () => {
  const bg = await loadBackground();
  bg.store.applytic_pending_queue = [
    { ...job(1), queuedAt: 100 }, { ...job(2), queuedAt: 200 }, { ...job(3), queuedAt: 300 },
  ];
  const res = await bg.send({ type: 'REMOVE_QUEUE_ITEM', index: 0, queuedAt: 300 });
  assert.deepEqual(res.queue.map((i) => i.queuedAt), [100, 200]);
});

test('remove: falls back to index when queuedAt is not given', async () => {
  const bg = await loadBackground();
  bg.store.applytic_pending_queue = [{ ...job(1), queuedAt: 100 }, { ...job(2), queuedAt: 200 }];
  const res = await bg.send({ type: 'REMOVE_QUEUE_ITEM', index: 0 });
  assert.deepEqual(res.queue.map((i) => i.queuedAt), [200]);
});

// ── live add: error handling ────────────────────────────────────────────────

test('add: a 4xx surfaces the real API message and is NOT queued', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => (c.method === 'POST' ? json(400, { error: 'Validation error: jobDescUrl must be http(s)' }) : undefined),
  });
  bg.signIn();
  const res = await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.equal(res.ok, false);
  assert.match(res.error, /jobDescUrl must be http/);
  assert.equal((await bg.queue()).length, 0);
});

test('add: 5xx, 401 and network errors are queued for retry', async () => {
  for (const handler of [
    async (c) => (c.method === 'POST' ? json(503) : undefined),
    async (c) => (c.method === 'POST' ? json(401) : undefined),
    async (c) => { if (c.method === 'POST') throw new Error('offline'); },
  ]) {
    const bg = await loadBackground({ fetchHandler: handler });
    bg.signIn();
    const res = await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
    assert.deepEqual(res, { ok: true, queued: true });
    assert.equal((await bg.queue()).length, 1);
  }
});

// ── auth ────────────────────────────────────────────────────────────────────

test('auth: an expired token is refreshed before posting', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => (c.url.includes('/oauth2/token')
      ? json(200, { id_token: 'fresh', access_token: 'a', expires_in: 3600 })
      : undefined),
  });
  bg.store.applytic_auth = { idToken: 'stale', refreshToken: 'ref', expiresAt: Date.now() - 1000 };
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.equal(bg.posts()[0].headers.Authorization, 'fresh');
  assert.equal(bg.store.applytic_auth.idToken, 'fresh');
  assert.equal(bg.store.applytic_auth.refreshToken, 'ref'); // Cognito does not rotate it
});

test('auth: a failed refresh signs the user out and the add is queued', async () => {
  const bg = await loadBackground({
    fetchHandler: async (c) => (c.url.includes('/oauth2/token') ? json(400) : undefined),
  });
  bg.store.applytic_auth = { idToken: 'stale', refreshToken: 'dead', expiresAt: Date.now() - 1000 };
  const res = await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.equal(res.queued, true);
  assert.equal(bg.store.applytic_auth, undefined);
  assert.deepEqual(await bg.send({ type: 'GET_AUTH_STATE' }), { ok: true, signedIn: false });
});

test('auth: the raw ID token is sent in Authorization with no Bearer prefix', async () => {
  const bg = await loadBackground();
  bg.signIn();
  await bg.send({ type: 'ADD_APPLICATION', payload: job(1) });
  assert.equal(bg.posts()[0].headers.Authorization, 'tok');
});

// ── duplicate detection ─────────────────────────────────────────────────────

const existing = [
  { appId: 'a1', company: 'Acme', role: 'Engineer 1', status: 'interview', jobDescUrl: 'https://www.linkedin.com/jobs/view/1/' },
  { appId: 'a2', company: 'Globex', role: 'Data Engineer', status: 'applied', jobDescUrl: 'https://example.com/other' },
];
const withApps = (apps) => async (c) => (c.method === 'GET' ? json(200, { applications: apps }) : undefined);

test('duplicate: signed out returns null without calling the API', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  const res = await bg.send({ type: 'CHECK_DUPLICATE', payload: job(1) });
  assert.deepEqual(res, { ok: true, duplicate: null });
  assert.equal(bg.calls.length, 0);
});

test('duplicate: matches by job url first', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  bg.signIn();
  const res = await bg.send({ type: 'CHECK_DUPLICATE', payload: job(1, { company: 'Different', role: 'Different' }) });
  assert.equal(res.duplicate.appId, 'a1');
  assert.equal(res.duplicate.status, 'interview');
});

test('duplicate: falls back to company + role, case-insensitively', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  bg.signIn();
  const res = await bg.send({
    type: 'CHECK_DUPLICATE',
    payload: { company: ' GLOBEX ', role: 'data engineer', jobDescUrl: 'https://elsewhere/1' },
  });
  assert.equal(res.duplicate.appId, 'a2');
});

test('duplicate: no match returns null', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  bg.signIn();
  assert.equal((await bg.send({ type: 'CHECK_DUPLICATE', payload: job(99) })).duplicate, null);
});

test('duplicate: an API failure fails quiet', async () => {
  const bg = await loadBackground({ fetchHandler: async (c) => (c.method === 'GET' ? json(500) : undefined) });
  bg.signIn();
  assert.deepEqual(await bg.send({ type: 'CHECK_DUPLICATE', payload: job(1) }), { ok: true, duplicate: null });
});

test('duplicate: the application list is cached, and the cache is dropped after a successful add', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  bg.signIn();
  const gets = () => bg.calls.filter((c) => c.method === 'GET').length;
  await bg.send({ type: 'CHECK_DUPLICATE', payload: job(1) });
  await bg.send({ type: 'CHECK_DUPLICATE', payload: job(2) });
  assert.equal(gets(), 1, 'second check served from cache');
  await bg.send({ type: 'ADD_APPLICATION', payload: job(5) });
  await bg.send({ type: 'CHECK_DUPLICATE', payload: job(5) });
  assert.equal(gets(), 2, 'refetched after the add');
});

test('duplicate: a queue item that syncs also drops the cache', async () => {
  const bg = await loadBackground({ fetchHandler: withApps(existing) });
  bg.signIn();
  const gets = () => bg.calls.filter((c) => c.method === 'GET').length;
  await bg.send({ type: 'CHECK_DUPLICATE', payload: job(1) });
  bg.store.applytic_pending_queue = [{ ...job(7), queuedAt: 1 }];
  await bg.send({ type: 'FLUSH_QUEUE_NOW' });
  await bg.send({ type: 'CHECK_DUPLICATE', payload: job(7) });
  assert.equal(gets(), 2);
});

// ── badge and unknown messages ──────────────────────────────────────────────

test('badge: set and cleared for the sender tab only', async () => {
  const bg = await loadBackground();
  await bg.send({ type: 'JOB_DETECTED' }, { tab: { id: 7 } });
  await bg.send({ type: 'JOB_CLEARED' }, { tab: { id: 7 } });
  assert.deepEqual(bg.badge.map((b) => [b.tabId, b.text]), [[7, '+'], [7, '']]);
});

test('badge: a message with no tab is accepted and does nothing', async () => {
  const bg = await loadBackground();
  assert.equal((await bg.send({ type: 'JOB_DETECTED' }, {})).ok, true);
  assert.equal(bg.badge.length, 0);
});

test('unknown message types get a clear error', async () => {
  const bg = await loadBackground();
  const res = await bg.send({ type: 'NOPE' });
  assert.equal(res.ok, false);
  assert.match(res.error, /Unknown message type: NOPE/);
});
