// Injected on demand into pages (isolated world) by the service worker.
// Builds a compact page outline and keeps a ref -> element registry so that
// later tool calls (click, type, ...) can target the same element.
(() => {
  if (globalThis.__folioglass) return;

  const refToEl = new Map(); // ref -> WeakRef<Element>
  const elToRef = new WeakMap(); // Element -> ref
  let nextRef = 1;

  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'treeitem',
  ]);
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH', 'META', 'LINK', 'HEAD']);

  function refFor(el) {
    let r = elToRef.get(el);
    if (!r) {
      r = `e${nextRef++}`;
      elToRef.set(el, r);
      refToEl.set(r, new WeakRef(el));
    }
    return r;
  }

  function getEl(ref) {
    const el = refToEl.get(ref)?.deref();
    if (!el || !el.isConnected) throw new Error(`Element ${ref} is gone. Call read_page or find again.`);
    return el;
  }

  function clean(s, max = 120) {
    s = (s || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    const tag = el.tagName;
    if (tag === 'A' && el.hasAttribute('href')) return 'link';
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'image'].includes(t)) return 'button';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'range') return 'slider';
      if (t === 'hidden') return null;
      if (t === 'search') return 'searchbox';
      return 'textbox';
    }
    if (/^H[1-6]$/.test(tag)) return 'heading';
    if (el.isContentEditable && el.parentElement && !el.parentElement.isContentEditable) return 'textbox';
    return null;
  }

  function isInteractive(el, role) {
    if (role && INTERACTIVE_ROLES.has(role)) return true;
    if (el.hasAttribute('onclick')) return true;
    const ti = el.getAttribute('tabindex');
    return ti != null && Number(ti) >= 0 && el.tagName !== 'BODY';
  }

  function isVisible(el) {
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function inViewport(el) {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }

  function nameOf(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const txt = labelledby.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
      if (clean(txt)) return clean(txt);
    }
    if (el.labels && el.labels.length) return clean(el.labels[0].innerText);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return clean(el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('title') || '');
    }
    if (el.tagName === 'IMG') return clean(el.getAttribute('alt') || '');
    return clean(el.innerText || el.textContent || el.getAttribute('title') || '');
  }

  function describe(el) {
    const role = roleOf(el) || el.tagName.toLowerCase();
    const d = { ref: refFor(el), role, name: nameOf(el), tag: el.tagName.toLowerCase() };
    if ('value' in el && typeof el.value === 'string' && el.type !== 'password' && role !== 'button') d.value = clean(el.value, 80);
    if (el.type === 'password') d.value = el.value ? '••••' : '';
    if (el.tagName === 'A') d.href = el.getAttribute('href');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') d.disabled = true;
    if (el.checked || el.getAttribute('aria-checked') === 'true') d.checked = true;
    if (el.getAttribute('aria-expanded')) d.expanded = el.getAttribute('aria-expanded') === 'true';
    return d;
  }

  function line(d, depth) {
    let s = `${'  '.repeat(Math.min(depth, 8))}[${d.ref}] ${d.role}`;
    if (d.name) s += ` "${d.name}"`;
    if (d.value != null && d.value !== '') s += ` value="${d.value}"`;
    if (d.href) s += ` -> ${d.href}`;
    if (d.disabled) s += ' (disabled)';
    if (d.checked) s += ' (checked)';
    if (d.expanded != null) s += d.expanded ? ' (expanded)' : ' (collapsed)';
    return s;
  }

  function* children(node) {
    if (node.shadowRoot) yield* node.shadowRoot.children;
    yield* node.children;
  }

  function snapshot({ filter = 'all', viewportOnly = false, maxItems = 400 } = {}) {
    const out = [];
    let truncated = false;

    function walk(el, depth) {
      if (out.length >= maxItems) { truncated = true; return; }
      if (SKIP_TAGS.has(el.tagName.toUpperCase())) return;
      if (!isVisible(el) && el.tagName !== 'BODY') {
        // hidden containers can still have fixed-position visible children,
        // but skipping keeps the outline small and matches what users see.
        if (getComputedStyle(el).display === 'none') return;
      }
      const role = roleOf(el);
      const interactive = isInteractive(el, role);
      const visible = isVisible(el) && (!viewportOnly || inViewport(el));

      if (interactive && visible) {
        out.push(line(describe(el), depth));
        // Simple controls: their text is already in the name, so stop here
        // unless they wrap other controls.
        if (!el.querySelector('button, input, select, textarea, a[href], [role=button], [role=link], [role=tab], [role=option]')) return;
      } else if (role === 'heading' && visible && filter === 'all') {
        const level = el.getAttribute('aria-level') || el.tagName.slice(1);
        out.push(`${'  '.repeat(Math.min(depth, 8))}heading${/^\d$/.test(level) ? `(${level})` : ''} "${clean(el.innerText)}"`);
        return;
      } else if (filter === 'all' && visible) {
        // Direct text of this element (not of its children).
        let txt = '';
        for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) txt += n.textContent;
        txt = clean(txt, 200);
        if (txt) out.push(`${'  '.repeat(Math.min(depth, 8))}text "${txt}"`);
      }
      for (const c of children(el)) walk(c, depth + (interactive ? 1 : 0));
    }

    walk(document.body || document.documentElement, 0);
    return {
      url: location.href,
      title: document.title,
      viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY, pageHeight: document.documentElement.scrollHeight },
      truncated,
      frames: document.querySelectorAll('iframe').length,
      outline: out.join('\n'),
    };
  }

  function find({ text, selector, limit = 20 } = {}) {
    const results = [];
    let candidates;
    if (selector) {
      candidates = [...document.querySelectorAll(selector)];
    } else if (text) {
      const needle = text.toLowerCase();
      candidates = [];
      const all = document.querySelectorAll('body *');
      for (const el of all) {
        if (SKIP_TAGS.has(el.tagName.toUpperCase())) continue;
        const hay = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title'),
          el.getAttribute('alt'), roleOf(el) ? nameOf(el) : null].filter(Boolean).join(' ').toLowerCase();
        const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(' ').toLowerCase();
        if (hay.includes(needle) || own.includes(needle)) candidates.push(el);
      }
      // Prefer the closest interactive ancestor so the ref is clickable.
      candidates = candidates.map((el) => el.closest('a[href], button, [role=button], [role=link], input, select, textarea, label, [tabindex]') || el);
      candidates = [...new Set(candidates)];
    } else {
      throw new Error('find needs text or selector');
    }
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      results.push({ ...describe(el), inViewport: inViewport(el), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
      if (results.length >= limit) break;
    }
    return results;
  }

  // Scroll element into view and return the viewport point to click.
  function locate(ref) {
    const el = getEl(ref);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const covered = top && top !== el && !el.contains(top) && !top.contains(el);
    return {
      x, y, width: r.width, height: r.height, visible: isVisible(el),
      covered: covered ? describe(top) : null,
      element: describe(el),
    };
  }

  // Text the guard checks: the element plus its nearest clickable ancestor.
  function guardInfo(ref, x, y) {
    let el = ref ? getEl(ref) : typeof x === 'number' ? document.elementFromPoint(x, y) : document.activeElement;
    if (!el) return null;
    const target = el.closest('a[href], button, [role=button], [role=link], input, label, [tabindex]') || el;
    const form = target.closest('form');
    return {
      element: describe(target),
      text: clean([nameOf(target), target.getAttribute('aria-label'), target.value, target.getAttribute('name')].filter(Boolean).join(' '), 300),
      formText: form ? clean(form.innerText, 300) : '',
      path: location.pathname,
    };
  }

  function prepareType(ref, clear) {
    const el = getEl(ref);
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.focus();
    if (clear) {
      if ('value' in el && typeof el.select === 'function') el.select();
      else if (el.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    return describe(el);
  }

  // Which way a small triangle icon points: 'down', 'up' or null.
  function triangleDirection(d) {
    const nums = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
    const ys = [];
    for (let i = 1; i < nums.length; i += 2) ys.push(nums[i]);
    if (ys.length < 3) return null;
    const min = Math.min(...ys), max = Math.max(...ys);
    const atMax = ys.filter((y) => y === max).length;
    const atMin = ys.filter((y) => y === min).length;
    if (atMax === 1 && atMin > 1) return 'down'; // single point at the bottom
    if (atMin === 1 && atMax > 1) return 'up';
    return null;
  }

  // Structured, read-only data from known page layouts.
  const HOLDING_ROWS = 'a[href*="source=lists_section_position"], a[href^="/crypto/"]';

  const renderedRows = () => [...document.querySelectorAll(HOLDING_ROWS)].map((a) => ({ href: a.getAttribute('href'), text: a.innerText }));

  function holdingsBox() {
    const scrollable = (e) => e.scrollHeight > e.clientHeight + 5 && /(auto|scroll)/.test(getComputedStyle(e).overflowY);
    for (const row of document.querySelectorAll(HOLDING_ROWS)) {
      let e = row.parentElement;
      while (e && e !== document.body && e !== document.documentElement && !scrollable(e)) e = e.parentElement;
      if (e && e !== document.body && e !== document.documentElement) return e;
    }
    return null;
  }

  /**
   * One step through Robinhood's holdings list, which only renders the rows
   * scrolled into view. Returns the rows rendered right now, then (if `top` is
   * given) scrolls the list's own container there and fires its scroll event,
   * so the list renders the next rows even in a background tab, where Chrome
   * doesn't paint. Synchronous on purpose: the extension waits between steps,
   * since page timers are throttled in background tabs. Nothing is clicked.
   */
  function holdingsScroll({ top } = {}) {
    const box = holdingsBox();
    const rows = renderedRows();
    if (!box) return { found: false, rows };
    const info = { found: true, rows, scrollTop: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight };
    if (typeof top === 'number') {
      box.scrollTop = top;
      box.dispatchEvent(new Event('scroll'));
    }
    return info;
  }

  function extract({ kind }) {
    if (kind !== 'robinhood-home') throw new Error(`Unknown extract kind "${kind}"`);
    const labeled = [...document.querySelectorAll('[aria-label]')];
    // The animated number's text is scrambled; its aria-label is clean.
    const value = labeled.map((e) => e.getAttribute('aria-label')).find((t) => /^-?\$[\d,]+\.\d{2}$/.test(t)) ?? null;
    const todayEl = labeled.find((e) => /\bToday$/.test(e.getAttribute('aria-label')));
    const d = todayEl?.querySelector('svg path')?.getAttribute('d');
    const bp = (document.body.innerText.match(/Buying power\s*\n\s*(\$[\d,]+\.\d{2})/) || [])[1] ?? null;
    const rows = renderedRows(); // the extension adds the rest by stepping through the list
    return {
      url: location.href,
      value,
      today: todayEl?.getAttribute('aria-label') ?? null,
      todayDirection: d ? triangleDirection(d) : null,
      buyingPower: bp,
      rows,
    };
  }

  function getText({ ref, maxChars = 20000 } = {}) {
    const el = ref ? getEl(ref) : document.body;
    const t = (el.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
    return { url: location.href, title: document.title, truncated: t.length > maxChars, text: t.slice(0, maxChars) };
  }

  function check({ text, selector }) {
    if (selector) return !!document.querySelector(selector);
    if (text) return (document.body?.innerText || '').toLowerCase().includes(text.toLowerCase());
    return true;
  }

  function scrollPage({ ref, deltaX = 0, deltaY = 0 }) {
    if (ref) getEl(ref).scrollIntoView({ block: 'center', behavior: 'instant' });
    else scrollBy({ left: deltaX, top: deltaY, behavior: 'instant' });
    return { scrollX, scrollY, pageHeight: document.documentElement.scrollHeight };
  }

  // A stock chart's period buttons (1D ... MAX), and nothing else: the button is found
  // by its exact label, so this can never reach an order or transfer control.
  const CHART_PERIOD_LABELS = new Set(['1D', '1W', '1M', '3M', 'YTD', '1Y', '5Y', 'MAX']);
  function chartPeriod(period) {
    const p = String(period ?? '').toUpperCase();
    if (!CHART_PERIOD_LABELS.has(p)) throw new Error(`Unknown chart period "${period}". Use 1D, 1W, 1M, 3M, YTD, 1Y, 5Y or MAX.`);
    const buttons = [...document.querySelectorAll('button')].filter((b) => (b.innerText || '').trim() === p);
    // The chart's row has all eight; pick the button whose row holds the other periods too.
    const btn = buttons.find((b) => {
      const row = b.parentElement?.parentElement ?? b.parentElement;
      const labels = new Set([...(row?.querySelectorAll('button') ?? [])].map((x) => (x.innerText || '').trim()));
      return ['1D', '1W', '1M', '1Y'].every((l) => labels.has(l));
    });
    if (!btn) throw new Error('No chart period buttons on this page.');
    btn.click();
    return { clicked: p };
  }

  // "Folioglass is reading this page": a frame and a pill drawn over the page while
  // Folioglass works in the tab. It sits outside <body> in a closed shadow root, so
  // page reads (body text, outline, find) never see it, and it ignores the mouse.
  let overlay = null;
  function working(on = true) {
    if (!on) {
      overlay?.remove();
      overlay = null;
      return true;
    }
    if (overlay?.isConnected) return true;
    overlay = document.createElement('folioglass-overlay');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
    const root = overlay.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .frame { position: fixed; inset: 0; border: 4px solid #9c7546; box-shadow: inset 0 0 0 1px rgba(244, 236, 223, .55), inset 0 0 24px rgba(111, 84, 51, .35); pointer-events: none; }
      .pill { position: fixed; top: 0; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px;
        padding: 7px 16px 8px; background: #6f5433; color: #fff; border-radius: 0 0 12px 12px; box-shadow: 0 4px 14px rgba(30, 26, 21, .3);
        font: 600 13px/1.2 system-ui, -apple-system, 'Segoe UI', sans-serif; letter-spacing: .01em; pointer-events: none; white-space: nowrap; }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: #f4ecdf; animation: pulse 1.2s ease-in-out infinite; }
      @keyframes pulse { 50% { opacity: .35; } }
      @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    </style><div class="frame"></div><div class="pill"><span class="dot"></span>Folioglass is reading this page</div>`;
    document.documentElement.append(overlay);
    return true;
  }

  globalThis.__folioglass = { snapshot, find, locate, guardInfo, prepareType, getText, check, scrollPage, extract, holdingsScroll, working, chartPeriod };
})();
