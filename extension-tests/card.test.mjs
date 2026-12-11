// The floating add card (card.js) and the watcher that decides when to show it
// (shared.js): once-per-job, seen store, modes, SPA navigation, orphaned context.

import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, openFixture, waitFor, job } from './harness.mjs';

const LI_TITLE = 'Backend Engineer | Acme in Bengaluru | LinkedIn';
const liPage = (id, opts = {}) =>
  openPage({
    url: `https://www.linkedin.com/jobs/view/${id}/`,
    html: `<!doctype html><html><head><title>${LI_TITLE}</title></head><body></body></html>`,
    ...opts,
  });

// ── card.js, driven directly ────────────────────────────────────────────────

test('card: role and company are rendered as text, never as markup', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(
      { ...job(1), role: '<img src=x onerror=alert(1)>Eng', company: '<b>Evil</b>' }, {}
    );
    const root = page.card();
    assert.equal(root.querySelector('img'), null);
    assert.equal(root.querySelector('b'), null);
    assert.match(root.textContent, /<img src=x onerror=alert\(1\)>Eng/);
  } finally { page.close(); }
});

test('card: prompt shows Add and Dismiss, and exactly one card host exists after show() twice', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(job(1), {});
    page.window.ApplyticCard.show(job(2), {});
    assert.equal(page.document.querySelectorAll('#applytic-card-host').length, 1);
    assert.ok(page.button('Add to Applytic'));
    assert.ok(page.button('Dismiss'));
    assert.match(page.text(), /Engineer 2/);
  } finally { page.close(); }
});

test('card: Add sends the job, records it, shows Added, then hides after 2.5s', async () => {
  const page = openPage();
  let added = 0;
  try {
    page.window.ApplyticCard.show(job(1), { onAdded: () => { added++; } });
    page.click('Add to Applytic');
    await waitFor(() => /Added to Applytic/.test(page.text()));
    const msg = page.sent.find((m) => m.type === 'ADD_APPLICATION');
    assert.deepEqual(msg.payload, job(1));
    assert.equal(added, 1);
    assert.equal(page.timers.count(2500), 1);
    page.timers.fire(2500);
    assert.equal(page.card(), null);
  } finally { page.close(); }
});

test('card: a queued result says it will sync later', async () => {
  const page = openPage({ addResult: { ok: true, queued: true } });
  try {
    page.window.ApplyticCard.show(job(1), {});
    page.click('Add to Applytic');
    await waitFor(() => /will sync once signed in/.test(page.text()));
  } finally { page.close(); }
});

test('card: double-clicking Add sends one request', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(job(1), {});
    const add = page.button('Add to Applytic');
    add.click(); add.click();
    await waitFor(() => /Added to Applytic/.test(page.text()));
    assert.equal(page.count('ADD_APPLICATION'), 1);
  } finally { page.close(); }
});

test('card: an API error shows the real message, offers Retry, and does not record the job', async () => {
  let call = 0;
  const page = openPage({
    addResult: () => (++call === 1 ? { ok: false, error: 'Validation error: bad url' } : { ok: true }),
  });
  let added = 0;
  try {
    page.window.ApplyticCard.show(job(1), { onAdded: () => { added++; } });
    page.click('Add to Applytic');
    await waitFor(() => /Validation error: bad url/.test(page.text()));
    assert.equal(added, 0);
    page.click('Retry');
    await waitFor(() => /Added to Applytic/.test(page.text()));
    assert.equal(added, 1);
    assert.equal(page.count('ADD_APPLICATION'), 2);
  } finally { page.close(); }
});

test('card: Dismiss records and hides; the close button does the same', async () => {
  for (const control of ['Dismiss', '\u00d7']) {
    const page = openPage();
    let dismissed = 0;
    try {
      page.window.ApplyticCard.show(job(1), { onDismissed: () => { dismissed++; } });
      page.click(control);
      assert.equal(page.card(), null, control);
      assert.equal(dismissed, 1, control);
    } finally { page.close(); }
  }
});

test('card: an already-tracked job shows its status and "Add anyway"', async () => {
  const page = openPage({ dup: { status: 'interview' } });
  try {
    page.window.ApplyticCard.show(job(1), {});
    await waitFor(() => /Already tracked - Interview/.test(page.text()));
    assert.ok(page.button('Add anyway'));
    assert.ok(!page.button('Add to Applytic'));
    page.click('Add anyway');
    await waitFor(() => /Added to Applytic/.test(page.text()));
  } finally { page.close(); }
});

test('card: collapses to a pill after 8s, and the pill expands it again for good', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(job(1), {});
    assert.equal(page.timers.count(8000), 1);
    page.timers.fire(8000);
    assert.ok(page.card().querySelector('.pill') && !page.button('Dismiss'), 'pill only');
    page.card().querySelector('.pill').click();
    assert.ok(page.button('Dismiss'), 'expanded');
    assert.equal(page.timers.count(8000), 0, 'user engaged: no further auto-collapse');
  } finally { page.close(); }
});

test('card: hovering pauses the collapse timer, leaving restarts it', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(job(1), {});
    const card = page.card().querySelector('.card');
    card.dispatchEvent(new page.window.Event('mouseenter'));
    assert.equal(page.timers.count(8000), 0);
    card.dispatchEvent(new page.window.Event('mouseleave'));
    assert.equal(page.timers.count(8000), 1);
  } finally { page.close(); }
});

test('card: bottom offset defaults to 24px and can be overridden', async () => {
  const page = openPage();
  try {
    page.window.ApplyticCard.show(job(1), {});
    assert.match(page.cardHost().style.cssText, /bottom: 24px/);
    page.window.ApplyticCard.show(job(1), {}, { bottom: 80 });
    assert.match(page.cardHost().style.cssText, /bottom: 80px/);
  } finally { page.close(); }
});

// ── watcher (shared.js) ─────────────────────────────────────────────────────

test('watcher: prompts on a job page, sends the badge message, checks for duplicates', async () => {
  const page = liPage(456);
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    assert.match(page.text(), /Backend Engineer/);
    assert.match(page.text(), /Acme/);
    assert.equal(page.count('JOB_DETECTED'), 1);
    assert.ok(page.count('CHECK_DUPLICATE') >= 1);
  } finally { page.close(); }
});

test('watcher: LinkedIn card is raised to clear the messaging dock; other sites keep 24px', async () => {
  const li = liPage(1);
  const indeed = openFixture('indeed-viewjob.html', { url: 'https://www.indeed.com/viewjob?jk=1' });
  try {
    li.loadAdapter('linkedin.js');
    indeed.loadAdapter('indeed.js');
    await waitFor(() => li.card() && indeed.card());
    assert.match(li.cardHost().style.cssText, /bottom: 80px/);
    assert.match(indeed.cardHost().style.cssText, /bottom: 24px/);
  } finally { li.close(); indeed.close(); }
});

test('watcher: an added job is remembered and not prompted again', async () => {
  const store = {};
  const first = liPage(456, { store });
  try {
    first.loadAdapter('linkedin.js');
    await waitFor(() => first.card());
    first.click('Add to Applytic');
    await waitFor(() => (store.applytic_seen_jobs || []).some((e) => e.state === 'added'));
  } finally { first.close(); }

  const second = liPage(456, { store });
  try {
    second.loadAdapter('linkedin.js');
    await waitFor(() => second.count('JOB_DETECTED') === 1); // badge still fires
    assert.equal(second.card(), null);
  } finally { second.close(); }
});

test('watcher: a dismissed job is remembered as dismissed', async () => {
  const store = {};
  const page = liPage(789, { store });
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    page.click('Dismiss');
    await waitFor(() => (store.applytic_seen_jobs || []).some((e) => e.state === 'dismissed'));
    assert.equal(page.card(), null);
  } finally { page.close(); }
});

test('watcher: the seen list is capped at 200, dropping the oldest', async () => {
  const seen = Array.from({ length: 200 }, (_, i) => ({ key: `old-${i}`, state: 'added', at: i }));
  const store = { applytic_seen_jobs: seen };
  const page = liPage(321, { store });
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    page.click('Dismiss');
    await waitFor(() => store.applytic_seen_jobs.length === 200 && store.applytic_seen_jobs.some((e) => e.state === 'dismissed'));
    assert.equal(store.applytic_seen_jobs.some((e) => e.key === 'old-0'), false);
    assert.equal(store.applytic_seen_jobs.some((e) => e.key === 'old-199'), true);
  } finally { page.close(); }
});

test('watcher: promptMode off shows nothing and sends no badge', async () => {
  const page = liPage(1, { store: { promptMode: 'off' } });
  try {
    page.loadAdapter('linkedin.js');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(page.card(), null);
    assert.equal(page.count('JOB_DETECTED'), 0);
  } finally { page.close(); }
});

test('watcher: switching the prompt off removes a visible card at once, switching on brings it back', async () => {
  const page = liPage(1);
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    page.setStorage({ promptMode: 'off' });
    await waitFor(() => page.card() === null);
    assert.ok(page.count('JOB_CLEARED') >= 1);
    page.setStorage({ promptMode: 'always' });
    await waitFor(() => page.card());
  } finally { page.close(); }
});

test('watcher: unknown promptMode values behave like the default (always)', async () => {
  const page = liPage(1, { store: { promptMode: 'onApply' } });
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
  } finally { page.close(); }
});

test('watcher: SPA navigation to another job swaps the card; leaving the job removes it', async () => {
  const page = openPage({
    url: 'https://www.linkedin.com/jobs/search/?currentJobId=1',
    html: `<!doctype html><html><head><title>${LI_TITLE}</title></head><body></body></html>`,
  });
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    assert.match(page.text(), /Backend Engineer/);

    page.navigate('/jobs/search/?currentJobId=2', 'Data Engineer | Beta in Pune | LinkedIn');
    await waitFor(() => /Data Engineer/.test(page.text()));
    assert.equal(page.document.querySelectorAll('#applytic-card-host').length, 1);

    page.navigate('/jobs/search/', 'Software Engineer jobs in India | LinkedIn');
    await waitFor(() => page.card() === null, 4000);
    assert.ok(page.count('JOB_CLEARED') >= 1);
  } finally { page.close(); }
});

test('watcher: a changing notification count in the title does not re-prompt the same job', async () => {
  const page = liPage(456);
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    page.document.title = '(3) ' + LI_TITLE;
    await new Promise((r) => setTimeout(r, 200));
    page.document.title = '(4) ' + LI_TITLE;
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(page.count('JOB_DETECTED'), 1);
    assert.equal(page.document.querySelectorAll('#applytic-card-host').length, 1);
  } finally { page.close(); }
});

test('watcher: stops quietly when the extension context is gone (reload/update)', async () => {
  const page = liPage(1);
  try {
    page.loadAdapter('linkedin.js');
    await waitFor(() => page.card());
    page.window.chrome.runtime.id = undefined; // what an orphaned content script sees
    // next 1.5s poll must notice, remove the card, and not throw
    await waitFor(() => page.card() === null, 4000);
  } finally { page.close(); }
});

test('watcher: no card on a page that is not a job', async () => {
  const page = openFixture('indeed-list-only.html', { url: 'https://www.indeed.com/jobs?q=data' });
  try {
    page.loadAdapter('indeed.js');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(page.card(), null);
    assert.equal(page.count('JOB_DETECTED'), 0);
  } finally { page.close(); }
});
