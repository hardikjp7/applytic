// Applytic - shared content-script helper (v3.4, extension 1.1.0)
//
// Two jobs:
//   1. Answer the toolbar popup's GET_CURRENT_JOB request (unchanged from v3.2).
//   2. NEW in 3.4: notice when a supported job posting is on screen and show
//      the floating add card (card.js) once per job.
//
// Why the watcher is safe this time (v3.2 Issues 49-50): it does not hunt for
// an injection anchor and it does not rely on a debounced body observer.
//   - It observes only the <title> element, which changes rarely.
//   - A 1.5s poll compares a job key and does not depend on the page going
//     quiet, so LinkedIn's constant background mutation cannot starve it.
//   - The card is fixed-position, so no per-site DOM anchor is needed.
//
// Job key = jobDescUrl + "|" + role. A job is prompted once per key; Add and
// Dismiss are remembered in chrome.storage.local (applytic_seen_jobs, capped).

window.ApplyticContent = (function () {
  const POLL_MS = 1500;
  const SEEN_KEY = 'applytic_seen_jobs';
  const SEEN_CAP = 200;
  const MODE_KEY = 'promptMode'; // 'always' (default) | 'off'; set on the options page

  // Distance of the card from the bottom edge, per site (default 24px).
  // LinkedIn's messaging dock sits bottom-right and would sit under the card.
  const CARD_BOTTOM = { linkedin: 80 };

  // After an extension reload/update the old content script keeps running in
  // the page but chrome.runtime.id is gone. Detect that and stop quietly.
  function alive() {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; }
  }

  function send(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && p.catch) p.catch(() => {});
    } catch { /* orphaned context or worker asleep - ignore */ }
  }

  function jobKey(data) {
    return `${data.jobDescUrl}|${data.role}`;
  }

  async function getMode() {
    const r = await chrome.storage.local.get(MODE_KEY);
    return r[MODE_KEY] === 'off' ? 'off' : 'always';
  }

  async function getSeen() {
    const r = await chrome.storage.local.get(SEEN_KEY);
    return r[SEEN_KEY] || [];
  }

  async function markSeen(key, state) {
    const list = (await getSeen()).filter((e) => e.key !== key);
    list.push({ key, state, at: Date.now() });
    while (list.length > SEEN_CAP) list.shift(); // oldest first
    await chrome.storage.local.set({ [SEEN_KEY]: list });
  }

  function startWatcher(getJobData, source) {
    const card = window.ApplyticCard;
    if (!card) {
      console.warn('[Applytic] card.js not loaded - auto-prompt disabled');
      return;
    }

    let lastKey = null; // key of the job currently on screen (null = none)
    let ticking = false;
    let titleEl = null;
    let observer = null;
    let timer = null;

    function extract() {
      try {
        return getJobData();
      } catch (err) {
        console.warn('[Applytic] extraction failed', err);
        return null;
      }
    }

    function clearScreen() {
      if (lastKey === null) return;
      lastKey = null;
      card.hide();
      send({ type: 'JOB_CLEARED' });
    }

    async function tick() {
      if (ticking) return;
      if (!alive()) { stop(); return; }
      ticking = true;
      try {
        if ((await getMode()) === 'off') { clearScreen(); return; }

        const data = extract();
        // No job (or page still rendering): leave lastKey null so the next
        // tick simply tries again.
        if (!data) { clearScreen(); return; }

        const key = jobKey(data);
        if (key === lastKey) return;
        lastKey = key;

        send({ type: 'JOB_DETECTED' }); // badge, whether or not the card shows

        const seen = await getSeen();
        if (seen.some((e) => e.key === key)) { card.hide(); return; }

        card.show(data, {
          onAdded: () => markSeen(key, 'added'),
          onDismissed: () => markSeen(key, 'dismissed'),
        }, { bottom: CARD_BOTTOM[source] });
      } catch (err) {
        console.warn('[Applytic] watcher tick failed', err);
      } finally {
        ticking = false;
      }
    }

    function observeTitle() {
      const t = document.querySelector('title');
      if (t === titleEl) return;
      if (observer) observer.disconnect();
      titleEl = t;
      if (!t) return;
      observer = new MutationObserver(() => tick());
      observer.observe(t, { childList: true, characterData: true, subtree: true });
    }

    function stop() {
      if (timer) clearInterval(timer);
      if (observer) observer.disconnect();
      timer = null;
      observer = null;
      try { card.hide(); } catch { /* ignore */ }
    }

    try {
      // React to the mode being changed from the options page.
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[MODE_KEY]) tick();
      });
    } catch { /* ignore */ }

    observeTitle();
    timer = setInterval(() => { observeTitle(); tick(); }, POLL_MS);
    tick();
  }

  // getJobData: () => jobData object, or null if this isn't a ready job
  // posting page right now.
  function registerJobDataProvider(getJobData, source) {
    console.log(`[Applytic] ${source} content script loaded on`, window.location.href);

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message.type !== 'GET_CURRENT_JOB') return false;

      let data = null;
      try {
        data = getJobData();
      } catch (err) {
        console.warn('[Applytic] extraction failed', err);
      }

      console.log('[Applytic] extraction result:', data);
      sendResponse({ ok: true, data });
      return true;
    });

    startWatcher(getJobData, source);
  }

  return { registerJobDataProvider };
})();
