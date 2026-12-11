// Applytic - floating add card (v3.4, extension 1.1.0)
// Loaded after shared.js and before the site adapter.
//
// Renders in a Shadow DOM so site CSS cannot leak in or out, and sits at a
// fixed position so it needs no anchor element on the page - the thing that
// sank the v3.2 in-page button. shared.js decides WHEN to show the card;
// this file only renders it and talks to the background worker.
//
// Page-derived strings (role, company) are only ever set via textContent.

(function () {
  const HOST_ID = 'applytic-card-host';
  const COLLAPSE_MS = 8000;
  const DONE_HIDE_MS = 2500;

  const STATUS_LABELS = {
    applied: 'Applied', screened: 'Screened', interview: 'Interview',
    offer: 'Offer', rejected: 'Rejected', withdrawn: 'Withdrawn',
  };

  const CSS = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .wrap { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; color: #111827; }
    .enter { animation: rise 0.18s ease-out; }
    @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .enter { animation: none; } }
    .card { width: 280px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18); padding: 12px 14px 14px; }
    .head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
    .logo { width: 20px; height: 20px; border-radius: 5px; background: #534ab7; color: #fff;
            display: flex; align-items: center; justify-content: center; font-weight: 700;
            font-size: 12px; flex-shrink: 0; }
    .brand { flex: 1; font-weight: 600; font-size: 13px; color: #26215c; }
    .x { background: none; border: none; color: #9ca3af; font-size: 18px; line-height: 1;
         cursor: pointer; padding: 0 2px; font-family: inherit; }
    .x:hover { color: #4b5563; }
    .role { font-size: 14px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
    .company { font-size: 13px; color: #6b7280; margin-top: 2px; overflow-wrap: anywhere; }
    .note { font-size: 12px; margin-top: 10px; line-height: 1.4; }
    .note-warn { color: #b45309; background: #fffbeb; border: 1px solid #fde68a;
                 border-radius: 6px; padding: 6px 8px; }
    .note-ok { color: #16a34a; }
    .note-err { color: #dc2626; }
    .actions { display: flex; gap: 8px; margin-top: 12px; }
    .btn { flex: 1; padding: 8px 10px; border-radius: 8px; font-size: 13px; font-weight: 500;
           cursor: pointer; font-family: inherit; border: 1px solid transparent; }
    .btn-primary { background: #534ab7; color: #fff; }
    .btn-primary:hover { background: #3c3489; }
    .btn-primary:disabled { opacity: 0.6; cursor: default; }
    .btn-secondary { background: #fff; color: #4b5563; border-color: #e5e7eb; }
    .btn-secondary:hover { background: #f3f4f6; }
    .pill { display: flex; align-items: center; gap: 8px; background: #534ab7; color: #fff;
            border: none; border-radius: 999px; padding: 7px 14px 7px 8px; font-size: 13px;
            font-weight: 500; font-family: inherit; cursor: pointer;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25); }
    .pill:hover { background: #3c3489; }
    .pill .logo { background: #fff; color: #534ab7; }
  `;

  let host = null;
  let root = null;
  let current = null; // { job, hooks, view, dup, pinned, fresh, queued, error, collapseTimer, doneTimer }

  // ── tiny DOM helpers ────────────────────────────────────────────────────────

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function button(label, cls, onClick) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function call(fn) {
    try { Promise.resolve(fn && fn()).catch(() => {}); } catch { /* never break the page */ }
  }

  // ── lifecycle ───────────────────────────────────────────────────────────────

  function ensureRoot(bottom) {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      `all: initial; position: fixed; right: 16px; bottom: ${bottom}px; z-index: 2147483647;`;
    root = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
  }

  function teardown() {
    if (current) {
      clearTimeout(current.collapseTimer);
      clearTimeout(current.doneTimer);
      current = null;
    }
    if (host) {
      host.remove();
      host = null;
      root = null;
    }
  }

  function clearCollapseTimer(s) {
    clearTimeout(s.collapseTimer);
    s.collapseTimer = null;
  }

  function startCollapseTimer(s) {
    if (current !== s || s.pinned || s.view !== 'prompt') return;
    clearCollapseTimer(s);
    s.collapseTimer = setTimeout(() => {
      if (current !== s || s.view !== 'prompt') return;
      s.view = 'collapsed';
      render();
    }, COLLAPSE_MS);
  }

  // ── actions ─────────────────────────────────────────────────────────────────

  function expand() {
    const s = current;
    if (!s) return;
    s.pinned = true; // user engaged - never auto-collapse this card again
    clearCollapseTimer(s);
    s.view = 'prompt';
    render();
  }

  function dismiss() {
    const s = current;
    if (!s || s.view === 'adding') return;
    call(s.hooks && s.hooks.onDismissed);
    teardown();
  }

  async function add() {
    const s = current;
    if (!s || s.view === 'adding') return;
    clearCollapseTimer(s);
    s.view = 'adding';
    render();

    let res = null;
    try {
      res = await chrome.runtime.sendMessage({ type: 'ADD_APPLICATION', payload: s.job });
    } catch {
      res = null;
    }

    const ok = !!(res && res.ok);
    // Record the add even if the user navigated to another job meanwhile,
    // otherwise this job would be prompted again later.
    if (ok) call(s.hooks && s.hooks.onAdded);
    if (current !== s) return;

    if (ok) {
      s.queued = !!res.queued;
      s.view = 'done';
      render();
      s.doneTimer = setTimeout(() => { if (current === s) teardown(); }, DONE_HIDE_MS);
    } else {
      s.error = (res && res.error) || 'Could not add this application.';
      s.view = 'error';
      render();
    }
  }

  async function checkDuplicate(s) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'CHECK_DUPLICATE', payload: s.job });
      if (current !== s || !res || !res.ok || !res.duplicate) return;
      s.dup = STATUS_LABELS[res.duplicate.status] || res.duplicate.status;
      if (s.view === 'prompt') render(); // collapsed/adding views pick it up on next render
    } catch {
      /* fail quiet - the duplicate hint never gates Add */
    }
  }

  // ── rendering ───────────────────────────────────────────────────────────────

  function buildPill() {
    const pill = button('', 'pill', expand);
    pill.setAttribute('aria-label', 'Add this job to Applytic');
    pill.append(el('span', 'logo', 'A'), el('span', null, 'Add to Applytic'));
    return pill;
  }

  function buildCard(s) {
    const card = el('div', 'card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Add this job to Applytic');
    card.addEventListener('mouseenter', () => clearCollapseTimer(s));
    card.addEventListener('mouseleave', () => startCollapseTimer(s));

    const head = el('div', 'head');
    head.append(el('span', 'logo', 'A'), el('span', 'brand', 'applytic'));
    const close = button('\u00d7', 'x', dismiss);
    close.setAttribute('aria-label', 'Dismiss');
    head.append(close);

    card.append(head, el('p', 'role', s.job.role), el('p', 'company', s.job.company));

    const actions = el('div', 'actions');

    if (s.view === 'done') {
      card.append(el('p', 'note note-ok',
        s.queued ? 'Saved - will sync once signed in.' : 'Added to Applytic.'));
      return card;
    }

    if (s.view === 'adding') {
      const b = button('Adding...', 'btn btn-primary', () => {});
      b.disabled = true;
      actions.append(b);
      card.append(actions);
      return card;
    }

    if (s.view === 'error') {
      card.append(el('p', 'note note-err', s.error));
      actions.append(button('Retry', 'btn btn-primary', add), button('Dismiss', 'btn btn-secondary', dismiss));
      card.append(actions);
      return card;
    }

    // view === 'prompt'
    if (s.dup) {
      card.append(el('p', 'note note-warn', `Already tracked - ${s.dup}`));
      actions.append(button('Add anyway', 'btn btn-secondary', add));
    } else {
      actions.append(button('Add to Applytic', 'btn btn-primary', add));
    }
    actions.append(button('Dismiss', 'btn btn-secondary', dismiss));
    card.append(actions);
    return card;
  }

  function render() {
    const s = current;
    if (!s) return;
    ensureRoot(s.bottom);

    const style = document.createElement('style');
    style.textContent = CSS;

    const wrap = el('div', s.fresh ? 'wrap enter' : 'wrap');
    s.fresh = false; // animate on first show only, not on every state change
    wrap.append(s.view === 'collapsed' ? buildPill() : buildCard(s));

    root.replaceChildren(style, wrap);
  }

  // ── public API ──────────────────────────────────────────────────────────────

  // hooks: { onAdded(), onDismissed() } - shared.js owns the seen-jobs store.
  // opts.bottom: distance from the bottom edge in px (default 24). LinkedIn
  // needs more so the card clears its messaging dock.
  function show(job, hooks, opts) {
    teardown();
    current = {
      job, hooks: hooks || {}, bottom: (opts && opts.bottom) || 24,
      view: 'prompt', dup: null, pinned: false, fresh: true,
      queued: false, error: '', collapseTimer: null, doneTimer: null,
    };
    render();
    startCollapseTimer(current);
    checkDuplicate(current);
  }

  window.ApplyticCard = { show, hide: teardown };
})();
