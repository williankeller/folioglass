// Portfolio numbers, read from Robinhood pages and calculated by code.
// The model never produces these; it only explains them (Summary, Ask).
// No chrome.* here, so the unit tests can run it in Node.

import { ABBREVIATIONS, COMMON_WORDS } from './tickers.js';

/** Broad funds, recognised by ticker (pages don't say what a holding is). */
export const KNOWN_ETFS = new Set((
  'VTI VOO SPY IVV SPLG QQQ QQQM SCHD SCHB SCHX SCHG SCHA SCHF VYM VIG VUG VTV VXUS VEA VWO VT VNQ VGT VHT ' +
  'BND BNDX AGG TLT IEF SHY SGOV BIL ITOT IEFA IEMG IJH IJR IWM IWF IWD DIA RSP MDY JEPI JEPQ DGRO HDV NOBL ' +
  'XLK XLF XLE XLV XLY XLP XLI XLU XLB XLRE XLC SMH SOXX ARKK GLD IAU SLV USO TQQQ SQQQ SPXL UPRO SOXL VOOG VONG'
).split(' '));

export const GROUP_ORDER = ['ETFs', 'Stocks', 'Crypto', 'Cash'];

export function parseMoney(text) {
  if (text == null) return null;
  const m = String(text).replace(/\s/g, '').match(/(-)?\$?(-)?([\d,]*\.?\d+)/);
  if (!m) return null;
  const n = Number(m[3].replace(/,/g, ''));
  return m[1] || m[2] ? -n : n;
}

const parsePct = (text) => {
  const m = String(text ?? '').match(/([-+−]?)\s*(\d+(?:\.\d+)?)\s*%/);
  if (!m) return null;
  return (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2]);
};

/** One holdings row, e.g. "AAA\n4 shares\n$100.00\n-1.00%". */
export function parseRow({ href, text }) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 4) return null;
  const symbol = lines[0].toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(symbol)) return null;
  const quantity = Number(lines[1].replace(/,/g, '').replace(/\s*shares?$/i, ''));
  const price = parseMoney(lines[2]);
  const changePct = parsePct(lines[3]);
  if (!Number.isFinite(quantity) || price == null) return null;
  const kind = /^\/crypto\//.test(href) ? 'crypto' : KNOWN_ETFS.has(symbol) ? 'etf' : 'stock';
  return { symbol, kind, quantity, price, changePct, value: quantity * price };
}

/**
 * Whether the home page has finished rendering its holdings: the value is there
 * and the row count held steady between two reads. (The crypto list renders
 * separately, after the stocks, so "some rows" isn't enough.)
 */
export function rowsSettled(prev, raw) {
  return !!(raw?.value && raw.rows?.length && prev?.rows && prev.rows.length === raw.rows.length);
}

/**
 * Checks that the home page still looks the way Folioglass expects. Returns
 * warnings (empty if fine): with them, numbers may be missing or partial
 * because Robinhood changed its layout, and callers say so instead of
 * presenting them as complete.
 */
export function homeWarnings(raw, snap) {
  const w = [];
  if (!raw) return ['Could not read the Robinhood home page.'];
  if (!raw.value) w.push('The account value was not found on the home page; Robinhood’s layout may have changed.');
  if (!raw.rows?.length) w.push('No holdings rows were found on the home page; Robinhood’s layout may have changed.');
  else if (snap && snap.positions.length < raw.rows.filter((r) => /\n/.test(r.text)).length) {
    w.push(`Only ${snap.positions.length} of ${raw.rows.length} holdings rows could be read; Robinhood’s layout may have changed.`);
  }
  if (raw.today == null) w.push('Today’s change was not found on the home page.');
  if (snap?.coverage != null && Math.abs(1 - snap.coverage) > 0.1) {
    w.push(`The holdings read add up to ${Math.round(snap.coverage * 100)}% of the account value, so some may be missing.`);
  }
  return w;
}

/** The home page's extracted data -> numbers. Returns null if it isn't a holdings page. */
export function parseHome(raw) {
  if (!raw) return null;
  const positions = [];
  const seen = new Set();
  for (const row of raw.rows ?? []) {
    const p = parseRow(row);
    if (p && !seen.has(`${p.kind}:${p.symbol}`)) {
      seen.add(`${p.kind}:${p.symbol}`);
      positions.push(p);
    }
  }
  const accountValue = parseMoney(raw.value);
  if (accountValue == null && !positions.length) return null;

  let today = null;
  const m = String(raw.today ?? '').match(/(\$[\d,]+\.\d{2})\s*\(([\d.]+)%\)/);
  if (m) {
    // The direction comes from the arrow icon; if that's unclear, from the holdings.
    let sign = raw.todayDirection === 'down' ? -1 : raw.todayDirection === 'up' ? 1 : 0;
    if (!sign) sign = Math.sign(moveOf(positions) ?? 0) || 1;
    today = { amount: sign * parseMoney(m[1]), pct: sign * Number(m[2]) };
  }
  const buyingPower = parseMoney(raw.buyingPower);
  // How much of Robinhood's account value the holdings list (plus cash) explains.
  const listed = positions.reduce((n, p) => n + p.value, 0) + Math.max(0, buyingPower ?? 0);
  const coverage = accountValue > 0 ? listed / accountValue : null;
  return {
    accountValue,
    today,
    buyingPower,
    positions,
    coverage,
    readAt: Date.now(),
    url: raw.url,
  };
}

/** Value-weighted move today of some positions, in percent of yesterday's value. */
export function moveOf(positions) {
  let now = 0;
  let before = 0;
  for (const p of positions) {
    if (p.changePct == null) continue;
    now += p.value;
    before += p.value / (1 + p.changePct / 100);
  }
  return before > 0 ? ((now - before) / before) * 100 : null;
}

const groupOf = (p) => ({ etf: 'ETFs', stock: 'Stocks', crypto: 'Crypto' })[p.kind];

/** Allocation, concentration and the biggest group move. */
export function analyze(snap) {
  if (!snap?.positions?.length) return null;
  const cash = Math.max(0, snap.buyingPower ?? 0);
  const invested = snap.positions.reduce((n, p) => n + p.value, 0);
  const total = invested + cash;
  if (!(total > 0)) return null;

  const positions = snap.positions
    .map((p) => ({ ...p, pct: (p.value / total) * 100 }))
    .sort((a, b) => b.value - a.value);

  const groups = GROUP_ORDER.map((name) => {
    const members = name === 'Cash' ? [] : positions.filter((p) => groupOf(p) === name);
    const value = name === 'Cash' ? cash : members.reduce((n, p) => n + p.value, 0);
    return { name, value, pct: (value / total) * 100, changePct: name === 'Cash' ? 0 : moveOf(members), count: members.length };
  }).filter((g) => g.value > 0);

  const moved = groups.filter((g) => g.name !== 'Cash' && g.changePct != null)
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))[0] ?? null;

  return {
    total,
    invested,
    cash,
    positions,
    groups,
    largest: positions[0],
    topTwo: positions.length >= 2 ? { symbols: [positions[0].symbol, positions[1].symbol], pct: positions[0].pct + positions[1].pct } : null,
    biggestGroupMove: moved,
  };
}

const f1 = (n) => `${Math.abs(n).toFixed(1)}%`;

/**
 * Things worth a look, by fixed rules (not the model). Each flag:
 * { level: 'warn' | 'info', title, text }.
 */
export function flagsFor(a) {
  if (!a) return [];
  const out = [];
  const { largest, topTwo, positions, groups } = a;
  if (largest && largest.pct >= 25) {
    out.push({ id: `concentration:${largest.symbol}`, symbol: largest.symbol, measure: largest.pct, level: 'warn', title: `${largest.symbol} is ${f1(largest.pct)} of your portfolio`,
      text: `A 10% move in ${largest.symbol} alone would move your whole account by about ${f1(largest.pct / 10)}.` });
  }
  if (topTwo && topTwo.pct >= 50) {
    out.push({ id: 'top-two', symbols: topTwo.symbols, measure: topTwo.pct, level: 'warn', title: `Two holdings make up ${f1(topTwo.pct)}`,
      text: `${topTwo.symbols.join(' and ')} together are more than half of your portfolio.` });
  }
  for (const g of groups) {
    if (g.name !== 'Cash' && g.changePct != null && g.changePct <= -3) {
      out.push({ id: `group-drop:${g.name}`, group: g.name, measure: Math.abs(g.changePct), level: 'warn', title: `${g.name} down ${f1(g.changePct)} today`,
        text: `Your ${g.name.toLowerCase()} (${f1(g.pct)} of the portfolio) fell together today.` });
    }
  }
  for (const p of positions) {
    if (p.changePct != null && p.changePct <= -5) {
      out.push({ id: `drop:${p.symbol}`, symbol: p.symbol, measure: Math.abs(p.changePct), level: 'warn', title: `${p.symbol} down ${f1(p.changePct)} today`,
        text: `It is ${f1(p.pct)} of your portfolio. Check its page for news before deciding anything.` });
    }
  }
  const crypto = groups.find((g) => g.name === 'Crypto');
  if (crypto && crypto.pct >= 15) {
    out.push({ id: 'crypto-share', group: 'Crypto', measure: crypto.pct, level: 'info', title: `Crypto is ${f1(crypto.pct)} of your portfolio`,
      text: 'Crypto often swings much more than stocks, so this share can change quickly.' });
  }
  const tiny = positions.filter((p) => p.pct < 1);
  if (tiny.length >= 3) {
    out.push({ id: 'tiny-positions', symbols: tiny.map((p) => p.symbol), measure: tiny.length, level: 'info', title: `${tiny.length} positions are under 1% each`,
      text: `${tiny.slice(0, 4).map((p) => p.symbol).join(', ')}${tiny.length > 4 ? '…' : ''}: small enough that they barely move your total.` });
  }
  if (a.total > 0 && a.cash / a.total < 0.01) {
    out.push({ id: 'low-cash', group: 'Cash', measure: 100 - (a.cash / a.total) * 100, level: 'info', title: 'Almost no cash on hand',
      text: `Buying power is ${f1((a.cash / a.total) * 100)} of the account, so new buys need a deposit first.` });
  }
  return out;
}

// ---- News (from a stock page's text) ------------------------------------------

const NEWS_HEAD = /^(.{2,40}?)\s?(\d{1,2}[smhdw]|\d+ (?:mins?|minutes?|hours?|hrs?|days?) ago|Yesterday|Just now|[A-Z][a-z]{2} \d{1,2}(?:, \d{4})?)$/;
const NEWS_END = /^(Trading Trends|Analyst ratings|Short interest|Earnings|History|People also own|Related lists|Key statistics)$/;
const TICKER = /^[A-Z][A-Z.]{0,6}$/;
const PCT = /^[-+−]?\d+(\.\d+)?%$/;

/**
 * Headlines from a Robinhood stock page's text. The block looks like:
 *   News / Show more / "CNBC20m" / headline / [blurb] / KO / 0.86% / [BRK.A / 1.53%] / ...
 */
export function parseNews(text, limit = 3) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const start = lines.indexOf('News');
  if (start < 0) return [];
  const items = [];
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (NEWS_END.test(line)) break;
    if (line === 'Show more') continue;
    const head = line.match(NEWS_HEAD);
    if (head && i + 1 < lines.length && !TICKER.test(lines[i + 1])) {
      if (cur) items.push(cur);
      cur = { source: head[1].trim(), time: head[2], headline: lines[++i], tickers: [] };
      continue;
    }
    if (cur && TICKER.test(line) && PCT.test(lines[i + 1] ?? '')) {
      cur.tickers.push(line);
      i++;
    }
  }
  if (cur) items.push(cur);
  return items.filter((n) => n.headline && n.headline.length > 8).slice(0, limit);
}

// ---- Formatting -------------------------------------------------------------------

export const fmtMoney = (n) => (n == null ? '—' : `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const fmtPct = (n, signed = false, digits = 1) => (n == null ? '—' : `${signed ? (n < 0 ? '−' : '+') : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}%`);

// ---- Summary: facts written by code, checked after the model rewords them ------------

const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/**
 * The summary's facts as short sentences with exact numbers. The model only
 * rewords these; if its wording doesn't check out, these are shown instead.
 */
export function summaryPoints(snap, a) {
  const pts = [];
  const n = a.positions.length;
  pts.push(`You hold ${n} position${n === 1 ? '' : 's'} worth ${fmtMoney(a.invested)}, plus ${fmtMoney(a.cash)} in cash.`);
  pts.push(`By group: ${list(a.groups.slice().sort((x, y) => y.pct - x.pct).map((g) => `${g.name} ${fmtPct(g.pct)}`))}.`);
  const top = a.positions.slice(0, 3);
  pts.push(`Your largest holdings are ${list(top.map((p) => `${p.symbol} (${fmtPct(p.pct)})`))}.`);
  if (a.topTwo && a.topTwo.pct >= 40) pts.push(`${a.topTwo.symbols.join(' and ')} together are ${fmtPct(a.topTwo.pct)} of the portfolio.`);
  if (snap.today) {
    pts.push(`Today your account is ${snap.today.amount < 0 ? 'down' : 'up'} ${fmtMoney(Math.abs(snap.today.amount))} (${fmtPct(Math.abs(snap.today.pct), false, 2)}).`);
  }
  const movers = a.positions.filter((p) => p.changePct != null && p.changePct !== 0)
    .sort((x, y) => Math.abs(y.changePct) - Math.abs(x.changePct)).slice(0, 3);
  if (movers.length) pts.push(`Biggest moves today: ${list(movers.map((p) => `${p.symbol} ${fmtPct(p.changePct, true)}`))}.`);
  const gm = a.groups.filter((g) => g.name !== 'Cash' && g.changePct != null);
  if (gm.length) pts.push(`By group today: ${list(gm.map((g) => `${g.name} ${fmtPct(g.changePct, true)}`))}.`);
  return pts;
}

// Numbers as written in prose: "$1,925.36", "−2.05%", "38.1%", "3".
const NUM = /([−+-])?\s?\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(%)?/g;
const numKey = (whole, frac) => Number(`${whole.replace(/,/g, '')}${frac ?? ''}`);
// Equal at the precision the text uses: "1.5%" matches 1.47, "38%" matches 38.1.
const sameNum = (x, y, tol) => Math.abs(x - y) <= tol + 1e-9;

// Numbers are matched by kind, so a quantity of 4 shares can't vouch for "4%".
const kindOf = (m) => (m[4] ? 'pct' : m[0].includes('$') ? 'money' : 'plain');
const emptyKinds = () => ({ pct: [], money: [], plain: [] });
const norm = (x) => Math.abs(+x.toFixed(2));

/** Names a number in the summary can belong to, with the numbers (by kind) each may use. */
function numberIndex(snap, a) {
  const entities = new Map(); // lower-case name -> { pct, money, plain }
  const add = (names, kinds) => {
    for (const name of names) {
      const e = entities.get(name) ?? emptyKinds();
      for (const k of Object.keys(kinds)) e[k].push(...kinds[k].filter((x) => x != null).map(norm));
      entities.set(name, e);
    }
  };
  for (const p of a.positions) {
    add([p.symbol.toLowerCase()], {
      pct: [p.pct, p.changePct, a.topTwo?.symbols.includes(p.symbol) ? a.topTwo.pct : null],
      money: [p.price, p.value],
      plain: [p.quantity],
    });
  }
  const aliases = { ETFs: ['etfs', 'etf'], Stocks: ['stocks', 'stock'], Crypto: ['crypto', 'cryptocurrency', 'cryptocurrencies'], Cash: ['cash', 'buying power'] };
  for (const g of a.groups) add(aliases[g.name], { pct: [g.pct, g.changePct], money: [g.value], plain: [g.count] });
  // Account-level numbers: allowed anywhere.
  const general = {
    pct: [snap.today?.pct, a.topTwo?.pct].filter((x) => x != null).map(norm),
    money: [snap.accountValue, snap.today?.amount, a.total, a.invested, a.cash].filter((x) => x != null).map(norm),
    plain: [a.positions.length, a.groups.length].map(norm),
  };
  return { entities, general };
}

/**
 * Checks every number in the model's summary against the data. A number next
 * to a holding or group (closest name before it in the same sentence) must be
 * one of that name's own numbers or an account-level number; any other number
 * must appear somewhere in the data. Returns { ok, problems: [{ number, near }] }.
 */
export function checkSummary(text, snap, a) {
  const { entities, general } = numberIndex(snap, a);
  const names = [...entities.keys()].sort((x, y) => y.length - x.length);
  const problems = [];
  for (const sentence of String(text).split(/(?<=[.!?])\s+|\n+/)) {
    NUM.lastIndex = 0;
    let m;
    while ((m = NUM.exec(sentence))) {
      const value = numKey(m[2], m[3]);
      const tol = 0.5 * 10 ** -(m[3] ? m[3].length - 1 : 0);
      const kind = kindOf(m);
      const before = sentence.slice(0, m.index).toLowerCase();
      let near = null;
      let at = -1;
      for (const name of names) {
        const re = new RegExp(`(^|[^a-z0-9.])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g');
        let hit;
        while ((hit = re.exec(before))) if (hit.index > at) { at = hit.index; near = name; }
      }
      const has = (nums) => nums.some((x) => sameNum(x, value, tol));
      let ok;
      if (near && kind !== 'plain') {
        ok = has(entities.get(near)[kind]) || has(general[kind]);
      } else {
        ok = has(general[kind]) || [...entities.values()].some((e) => has(e[kind]))
          || (kind === 'plain' && value <= 2); // "two paragraphs", "one holding"
      }
      if (!ok) problems.push({ number: m[0].trim(), near });
    }
  }
  return { ok: problems.length === 0, problems };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The name (from `names`, lower-case) mentioned last in `before`, or null. */
function nearestName(before, names) {
  let near = null;
  let at = -1;
  for (const name of names) {
    const re = new RegExp(`(^|[^a-z0-9.])${escapeRe(name)}(?![a-z0-9])`, 'g');
    let hit;
    while ((hit = re.exec(before))) if (hit.index > at) { at = hit.index; near = name; }
  }
  return near;
}

const sentencesOf = (text) => String(text).split(/(?<=[.!?])\s+|\n+/);

/** Every number in some text, with its kind and the name mentioned just before it. */
function numbersIn(text, names) {
  const out = [];
  for (const sentence of sentencesOf(text)) {
    NUM.lastIndex = 0;
    let m;
    while ((m = NUM.exec(sentence))) {
      out.push({
        raw: m[0].trim(),
        value: numKey(m[2], m[3]),
        tol: 0.5 * 10 ** -(m[3] ? m[3].length - 1 : 0),
        kind: kindOf(m),
        near: nearestName(sentence.slice(0, m.index).toLowerCase(), names),
      });
    }
  }
  return out;
}

export const GROUP_ALIASES = ['etfs', 'etf', 'stocks', 'stock', 'crypto', 'cryptocurrency', 'cryptocurrencies', 'cash', 'buying power'];

/**
 * Checks text written by the model against facts written by code: every number
 * the model uses must appear in the facts, as the same kind (percent, dollars,
 * count), and when it follows a holding or group name it must be a number the
 * facts give for that name (or one the facts give without a name). `names` are
 * the holdings' symbols. Returns { ok, problems: [{ number, near }] }.
 */
export function checkAgainstFacts(text, facts, symbols) {
  const names = [...new Set([...symbols.map((s) => s.toLowerCase()), ...GROUP_ALIASES])].sort((x, y) => y.length - x.length);
  const byName = new Map();
  const general = emptyKinds();
  const anywhere = emptyKinds();
  for (const n of numbersIn(facts.join('\n'), names)) {
    const v = Math.abs(n.value);
    anywhere[n.kind].push(v);
    if (n.near) {
      const e = byName.get(n.near) ?? emptyKinds();
      e[n.kind].push(v);
      byName.set(n.near, e);
    } else {
      general[n.kind].push(v);
    }
  }
  const problems = [];
  for (const n of numbersIn(text, names)) {
    const has = (nums) => nums.some((x) => sameNum(x, n.value, n.tol));
    let ok;
    if (n.near && n.kind !== 'plain') ok = has(byName.get(n.near)?.[n.kind] ?? []) || has(general[n.kind]);
    else ok = has(anywhere[n.kind]) || (n.kind === 'plain' && n.value <= 2);
    if (!ok) problems.push({ number: n.raw, near: n.near });
  }
  return { ok: problems.length === 0, problems };
}

// ---- Ask: whose number is it? -------------------------------------------------------

const TICKER_LIKE = /(?<![A-Za-z0-9.&/'’-])[A-Z]{2,5}(?:\.[A-Z])?(?![A-Za-z0-9&])/g;
// "Holdings plus cash" is the whole account, not the Cash group.
const GROUP_WORDS = [['ETFs', /\bETFs\b/g], ['Stocks', /\bstocks\b/gi], ['Crypto', /\bcrypto(?:currenc(?:y|ies))?\b/gi], ['Cash', /(?<!\b(?:plus|and) |\+ )\bcash\b|\bbuying power\b/gi]];
// Digits that aren't a figure from the account: dates, times, index names, "52-week", "3 months", "1.5x", list markers.
const NOT_FIGURES = [
  /^\s*(?:[-*•]\s*)?\d+[.)]\s/g, /\b\d{4}-\d{2}-\d{2}\b/g, /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?![\d%])/g, /\b\d{1,2}:\d{2}\b/g,
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?\b(?:,? \d{4}\b)?/g, /\b\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g,
  /(?<![$\d,.])\b(?:19|20)\d{2}\b(?![\d,%]|\.\d| shares?)/g, /\b(?:S&P|S and P|Nasdaq|NASDAQ|Russell|Dow)[- ]\d+\b/g, /\b401\(?k\)?/gi,
  /(?<![$\d.,])\b\d+(?:\.\d+)?[- ]?(?:weeks?|months?|years?|hours?|minutes?)\b/gi, /\b\d+(?:\.\d+)?\s?(?:x|×|times)(?![a-z])/gi, /\b\d+(?:st|nd|rd|th)\b/g,
  /(?<![$\d.,])\b\d+ days (?:from now|from today|away|ago|left|to go|until|before|after)\b/gi,
];
const FIGURE = /([−+-])?\s?(\$)?\s?(?<![\d.,A-Za-z])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:\s?(k|K|M|thousand|million)\b)?(\s?%|\s?percent(?:age points?)?\b|\s?points?\b)?/g;
const APPROX = /(?:\b(?:about|around|roughly|approximately|approx\.?|nearly|almost|close to|some|just (?:over|under)|a little (?:over|under)|over|under|more than|less than)|~|≈)\s*[−+-]?\s*$/i;
const MORE = /\b(?:over|above|more than|at least|exceeds?|exceeding|greater than|higher than|beyond)\s*$/i;
const LESS = /\b(?:under|below|less than|at most|up to|lower than|smaller than|fewer than)\s*$/i;
const LIST_GAP = /^\s*(?:,|and|&|\+|\/|or|vs|versus|both|the|your)?(?:\s*(?:and|&|or))?\s*$/i;
// A name after one of these is what the subject is compared with: "NVDA is bigger than AAPL at 16%".
const COMPARED_WITH = /\b(?:than|as|ahead of|behind|unlike|like|versus|vs|compared (?:to|with)|relative to|next to|besides|above|below|over|beats?|after|before|excluding|except(?: for)?|without)\s+(?:your\s+)?$/i;
// Words that end the reach of a number towards a name after it.
const BREAK = /[,;:()|]|\b(?:and|while|but|whereas|with|then|so|versus|vs|compared|than|followed|after|before|ahead|behind|above|below|more|less|larger|bigger|smaller|higher|lower|unlike|like|as|which|to)\b/i;
const LINKED = /(?:^\s*|\b(?:in|from|of|for|on|is|are|was|were|by|into|owned|held)\s+(?:your\s+|the\s+|just\s+)?)$/i;

/** The figures in a line, with what precedes them deciding how exactly they must match. */
function figuresIn(line) {
  let text = line;
  for (const re of NOT_FIGURES) text = text.replace(re, (m) => ' '.repeat(m.length));
  const out = [];
  for (const m of text.matchAll(FIGURE)) {
    const scale = !m[5] ? 1 : /^k|^t/i.test(m[5]) ? 1e3 : 1e6;
    const value = numKey(m[3], m[4]) * scale;
    const before = text.slice(0, m.index);
    let tol = 0.5 * 10 ** -(m[4] ? m[4].length - 1 : 0) * scale;
    if (APPROX.test(before) && !m[4]) tol = Math.max(tol, Math.min(0.5 * 10 ** (m[3].length - m[3].replace(/[0,]+$/, '').length), 0.05 * value));
    const unit = text.slice(m.index + m[0].length).match(/^\s*(?:[A-Z][A-Z.]{0,5}\s+)?(?:shares?|coins?|units?)\b/);
    out.push({
      raw: m[0].trim(), value, tol: tol * 1.001 + 1e-9, start: m.index + m[0].search(/\S/), end: m.index + m[0].length,
      kind: m[6] ? 'pct' : m[2] ? 'money' : 'plain', shares: !!unit,
      round: value >= 1 && String(value).replace(/0+$/, '').length <= (value % 5 ? 1 : 2),
      target: /^\s*(?:[A-Za-z]+\s+)?target\b/i.test(text.slice(m.index + m[0].length)),
      ofAccount: /^\s*of (?:your |the |my )?(?:whole |total |entire )?(?:portfolio|account|money|holdings)\b/i.test(text.slice(m.index + m[0].length)) && !/\bnot\s*$/i.test(before),
      limit: MORE.test(before) ? 1 : LESS.test(before) ? -1 : 0,
    });
  }
  return out;
}

/** The holdings, groups and other tickers a line names, in order. Repeats in a row ("Apple (AAPL)") count once. */
function mentionsIn(line, symbols, names) {
  const hits = [];
  const add = (re, name, held) => { for (const m of line.matchAll(re)) hits.push({ name: name ?? m[0], start: m.index, end: m.index + m[0].length, held }); };
  for (const s of symbols) add(new RegExp(`(?<![A-Za-z0-9.])${escapeRe(s)}(?![A-Za-z0-9]|\\.[A-Z])`, 'g'), s, true);
  for (const [s, n] of Object.entries(names)) if (n?.length >= 3 && symbols.includes(s)) add(new RegExp(`\\b${escapeRe(n)}\\b`, 'gi'), s, true);
  for (const m of line.matchAll(TICKER_LIKE)) {
    if (!symbols.includes(m[0]) && !COMMON_WORDS.has(m[0]) && !ABBREVIATIONS.has(m[0])) hits.push({ name: m[0], start: m.index, end: m.index + m[0].length, held: false });
  }
  for (const [g, re] of GROUP_WORDS) add(re, g, false);
  hits.sort((x, y) => x.start - y.start || y.end - x.end);
  const out = [];
  for (const h of hits) {
    const last = out.at(-1);
    if (last && h.start < last.end) continue;
    if (last && last.name === h.name && /^[\s(,]*$/.test(line.slice(last.end, h.start))) last.end = h.end + (line[h.end] === ')' ? 1 : 0);
    else out.push({ ...h, group: GROUP_WORDS.some(([g]) => g === h.name) });
  }
  return out;
}

/** What each holding's own numbers are: { SYM: { pct, value, day, ... } }, from code's read, not from text. */
function holdingFigures(analysis, details) {
  const out = new Map();
  for (const p of analysis?.positions ?? []) {
    const group = analysis.groups.find((g) => g.name === groupOf(p));
    const d = details?.holdings?.[p.symbol] ?? {};
    const pos = d.position ?? {};
    out.set(p.symbol, {
      pct: { share: p.pct, today: p.changePct, ofGroup: group ? (p.value / group.value) * 100 : null, ofInvested: (p.value / analysis.invested) * 100, total: pos.totalReturn?.pct, yield: d.dividendYield, yieldOnCost: pos.averageCost ? ((d.dividendYield ?? 0) * p.price) / pos.averageCost : null, toCost: pos.averageCost ? (pos.averageCost / p.price - 1) * 100 : null },
      money: {
        value: p.value, day: p.changePct == null ? null : p.value - p.value / (1 + p.changePct / 100), price: p.price,
        averageCost: pos.averageCost, cost: pos.averageCost != null && pos.shares != null ? pos.averageCost * pos.shares : null,
        total: pos.totalReturn?.amount, perShare: pos.averageCost != null ? p.price - pos.averageCost : null, income: d.incomeThisYear,
      },
      plain: { shares: p.quantity },
    });
  }
  return out;
}

/**
 * Checks an Ask answer against what was read for it (`facts`, text) and code's
 * own numbers (`analysis`, `details`). Two kinds of problem:
 * - a number that belongs to another holding: "AAPL is 16%" when that is NVDA;
 * - a number that isn't in the data at all.
 * Each number is tied to a name only where the sentence is clear about it
 * ("16% in NVDA", "NVDA and AAPL are 16% and 13%", table rows and columns,
 * bullets under a heading), and sums and differences of the holdings named are
 * fine, so that a correct answer isn't called wrong. `names`: { SYM: company }.
 * Returns { ok, problems: [{ number, near, owner }] }, owner being whose number it is, or null.
 */
export function checkAnswer(text, facts, { analysis = null, details = null, names = {} } = {}) {
  const held = holdingFigures(analysis, details);
  const symbols = [...held.keys()];
  const owned = new Map(); // name -> numbers by kind
  const general = emptyKinds();
  const anywhere = emptyKinds();
  const put = (name, kind, x) => {
    if (x == null || !Number.isFinite(x)) return;
    const v = Math.abs(x);
    anywhere[kind].push(v);
    if (!name) return void general[kind].push(v);
    if (!owned.has(name)) owned.set(name, emptyKinds());
    owned.get(name)[kind].push(v);
  };
  for (const [s, f] of held) for (const kind of Object.keys(f)) for (const x of Object.values(f[kind])) put(s, kind, x);
  if (analysis) {
    for (const g of analysis.groups) { put(g.name, 'pct', g.pct); put(g.name, 'pct', g.changePct); put(g.name, 'money', g.value); put(g.name, 'plain', g.count); }
    for (const x of [analysis.total, analysis.invested, analysis.cash]) put(null, 'money', x);
    put(null, 'plain', analysis.positions.length);
  }
  for (const a of details?.activity ?? []) { put(a.symbol, 'money', a.amount); put(a.symbol, 'money', a.price); put(a.symbol, 'plain', a.shares); }
  // The facts name the holding first ("- VOO (etf): 24.9%; 24; $612.40", "NVDA $5,993.52 (+161.8%); VOO ...").
  for (const fact of facts) {
    // A stock page's numbers are that stock's unless the line names another.
    const page = String(fact).slice(0, 400).match(/robinhood\.com\/(?:stocks|crypto)\/([A-Z0-9.]+)/)?.[1] ?? null;
    for (const line of String(fact).split('\n')) {
      const row = line.match(/^- ([A-Z0-9.]+) \((?:etf|stock|crypto)\):/)?.[1];
      for (const part of row ? [line] : line.split(/;\s|(?<=[.!?])\s+/)) {
        const at = mentionsIn(part, symbols, names);
        for (const n of figuresIn(part)) put(row ?? at.findLast((m) => m.end <= n.start)?.name ?? page, n.kind, n.value);
      }
    }
  }

  const near = (xs, n, slack = 0) => xs.some((x) => Math.abs(x - n.value) <= n.tol + slack);
  const has = (name, n) => near(owned.get(name)?.[n.kind] ?? [], n);
  const metric = (names_, kind, key) => names_.map((s) => held.get(s)?.[kind][key]);
  /** A sum of the named holdings, or a difference of two, in one measure. Allows for adding rounded figures. */
  const combined = (names_, n) => {
    const syms = [...new Set(names_)].filter((s) => held.has(s));
    if (syms.length < 2) return false;
    return Object.keys(held.get(syms[0])[n.kind]).filter((k) => !['ofGroup', 'price', 'averageCost', 'perShare', 'yield', 'yieldOnCost', 'toCost'].includes(k)).some((k) => {
      const xs = metric(syms, n.kind, k);
      if (xs.some((x) => x == null)) return false;
      const sums = k === 'today' || (k === 'total' && n.kind === 'pct') ? [] : [Math.abs(xs.reduce((a, b) => a + b, 0))];
      const gaps = xs.flatMap((x, i) => xs.slice(i + 1).map((y) => Math.abs(x - y)));
      return near([...sums, ...gaps], n, n.tol * xs.length);
    });
  };
  /** "Your top three are 54%": the largest holdings together. */
  const largest = (n) => analysis?.positions.slice(0, 10).some((p, i, all) => near([all.slice(0, i + 1).reduce((t, x) => t + (n.kind === 'pct' ? x.pct : x.value), 0)], n, n.tol * i)) ?? false;

  const problems = [];
  /** who: names the number may belong to (any will do). around: names a sum may be of. */
  const check = (n, { who = [], around = [], sumOnly = false, sentence = '', all = [] }) => {
    if (n.target) who = []; // "over the 5% crypto target": a group's number, whatever the sentence is about
    const mine = who.filter((w) => owned.has(w));
    if (n.kind === 'plain' && !(n.shares && mine.length)) {
      if (near(anywhere.plain, n) || n.value <= 2 || combined(around, n)) return;
      return void problems.push({ number: n.raw, near: null, owner: null });
    }
    const hypothetical = /\b(?:if|would|were to)\b/i.test(sentence);
    // "16% of your portfolio" can only be a share, so another measure that happens to be 16% doesn't vouch for it.
    if (n.kind === 'pct' && n.ofAccount && !hypothetical && who.length && who.every((w) => held.has(w)) && !combined(who, n) && !combined(around, n)) {
      const isShare = (w) => near([held.get(w).pct.share, held.get(w).pct.ofInvested], n);
      const owner = who.some(isShare) ? null : symbols.find(isShare);
      if (owner) return void problems.push({ number: n.raw, near: who[0], owner });
    }
    if (near(general[n.kind], n) || combined(around, n) || combined(who, n)) return;
    if (!sumOnly && mine.some((w) => has(w, n))) return;
    // "Over 10%", when that is true.
    if (n.limit && n.round && (mine.length ? mine.flatMap((w) => owned.get(w)[n.kind]) : anywhere[n.kind]).some((x) => (x - n.value) * n.limit >= 0)) return;
    // "If NVDA fell 10%, you would lose about $970 (1.6%)."
    if (hypothetical) {
      if (n.kind === 'pct' && n.round) return;
      const moves = all.filter((x) => x.kind === 'pct' && x.round).map((x) => x.value / 100);
      const own = [...new Set([...who, ...around])].filter((s) => held.has(s)).map((s) => (n.kind === 'pct' ? held.get(s).pct.share : held.get(s).money.value));
      const bases = own.concat(own.reduce((t, x) => t + x, 0), n.kind === 'money' && analysis ? [analysis.total, analysis.invested] : []);
      if (near(moves.flatMap((f) => bases.map((b) => b * f)), n, n.tol)) return;
    }
    // "$22.95 a quarter, so about $92 a year."
    if (n.kind === 'money' && /\b(?:a|per|each) year\b|\bannual|\byearly\b/i.test(sentence) && near(mine.flatMap((w) => owned.get(w).money.flatMap((x) => [x * 2, x * 4, x * 12])), n)) return;
    if (/\b(?:top|largest|biggest|together|combined)\b/i.test(sentence) && n.kind !== 'plain' && largest(n)) return;
    const known = near(anywhere[n.kind], n);
    // Tied to a holding, and only another holding has it: that's a swap.
    const one = mine.find((w) => held.has(w));
    const owner = one ? symbols.find((s) => !who.includes(s) && has(s, n)) ?? null : null;
    if (known && !(one && owner)) return;
    problems.push({ number: n.raw, near: one ?? null, owner });
  };

  /** Ties each number in one sentence to names. carry: { names, group } from the sentence or heading before. */
  const sentence = (s, carry) => {
    const all = figuresIn(s);
    const at = mentionsIn(s, symbols, names).map((m) => ({ ...m, compared: COMPARED_WITH.test(s.slice(0, m.start)) }));
    // Names listed one after another ("NVDA, AAPL and MSFT") form a run.
    const runs = [];
    for (const m of at) {
      const last = runs.at(-1);
      const gap = last && s.slice(last.at(-1).end, m.start);
      const comparedFirst = last?.length === 1 && last[0].compared && /^\s*,\s*$/.test(gap); // "Unlike AAPL, NVDA..."
      if (last && LIST_GAP.test(gap) && !comparedFirst && !all.some((n) => n.start >= last.at(-1).end && n.end <= m.start)) last.push(m);
      else runs.push([m]);
    }
    const around = at.length ? at.map((m) => m.name) : carry;
    const ctx = { sentence: s, around, all };
    const used = new Set();
    const together = /\b(?:together|combined)\b/i.test(s);

    /** Numbers for several names: in order if they pair up, otherwise about the names as a whole. */
    const share = (list, nums, last = null) => {
      for (const kind of ['pct', 'money', 'plain']) {
        const ks = nums.filter((n) => n.kind === kind);
        ks.forEach((n, i) => {
          const k = list.length;
          let who = list;
          let sumOnly = false;
          if (ks.length >= k && ks.length % k === 0) who = [list[i % k], list[Math.floor(i / (ks.length / k))]];
          else if (ks.length === 1 && together) sumOnly = true;
          else if (ks.length === 1 && last && n.start - last.end <= 2 && s[n.start - 1] === '(') who = [last.name];
          used.add(n);
          check(n, { ...ctx, who, sumOnly });
        });
      }
    };

    // "16% and 13% are in NVDA and AAPL".
    const first = runs[0];
    if (first?.length > 1) {
      const lead = all.filter((n) => n.end <= first[0].start);
      const listed = lead.length === first.length && lead.every((n, i) => !i || LIST_GAP.test(s.slice(lead[i - 1].end, n.start)));
      if (listed) share(first.map((m) => m.name), lead);
    }
    if (!at.length && carry.length > 1) share(carry, all);

    for (const n of all) {
      if (used.has(n)) continue;
      const prev = at.findLast((m) => m.end <= n.start);
      const next = at.find((m) => m.start >= n.end);
      const lastNum = all.findLast((x) => x.end <= n.start);
      const nextNum = all.find((x) => x.start >= n.end);
      const gap = next && s.slice(n.end, next.start).replace(/^\s*(?:shares?|coins?|units?)\b/i, '');
      const between = prev && (!lastNum || lastNum.end <= prev.start); // no number between the name and this one
      const run = prev && runs.find((x) => x.includes(prev));
      const beside = between && run.length === 1 && /^[\s:(–—=-]*$/.test(s.slice(prev.end, n.start)) && !prev.group; // "NVDA 16%", "NVDA (16%"
      const reaches = next && !(nextNum && nextNum.end <= next.start) && !BREAK.test(gap) && LINKED.test(gap);
      const strong = reaches && /^\s*(?:worth\s+)?(?:(?:of|in|from)\s+(?:your\s+)?)?$/i.test(gap); // "52 shares of NVDA", "16% in NVDA"
      // "With 52 shares, NVDA is..." and "at 16%, NVDA is...": a phrase about the name that follows.
      const opens = next && /^\s*,\s*(?:your\s+)?$/.test(gap) && /(?:^|[,;:(–—]|\b(?:and|while|but|whereas))\s*(?:with|at|holding|worth)\s+(?:about\s+|around\s+|roughly\s+)?$/i.test(s.slice(0, n.start));
      // Another clause has started since the name before.
      const apart = between && /[,;]|\b(?:and|while|but|whereas|then)\b/i.test(s.slice(prev.end, n.start));
      let who;
      if (opens) who = between && /^\s*,\s*\w+\s*$/.test(s.slice(prev.end, n.start)) ? [next.name, prev.name] : [next.name];
      else if (beside) who = [prev.name];
      else if (reaches && !next.group && (!between || strong || apart || prev.group)) who = between && !strong && !apart ? [next.name, prev.name] : [next.name];
      else if (!prev) who = next?.group && reaches ? [next.name] : carry.length === 1 ? carry : [];
      else {
        if (run.length > 1) {
          share(run.map((m) => m.name), all.filter((x) => !used.has(x) && x.start >= prev.end && !(at.find((m) => m.start >= prev.end)?.start <= x.start)), prev);
          continue;
        }
        // A holding named only for comparison, or a group word ("your largest of the stocks"), leaves it open whose number it is.
        who = [prev.name];
        const against = /\b(?:versus|vs|against|compared (?:to|with))\s*$/i.test(s.slice(0, n.start)); // "NVDA ($5,993 versus $658)"
        if (prev.compared || prev.group || against) who.push(...at.filter((m) => m.end <= prev.start).map((m) => m.name));
        if (prev.group && !at.some((m) => m.held && m.end <= n.start) && carry.length === 1) who.push(...carry);
      }
      check(n, { ...ctx, who: [...new Set(who)] });
    }
    return at;
  };

  const lines = String(text).replace(/\*\*|__|`/g, '').replace(/\b(vs|approx)\./g, '$1').split('\n');
  let head = null; // the holding a list belongs to: { name, indent, bullet }
  let carry = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if ((line.match(/\|/g) ?? []).length >= 2) {
      // A table: each cell belongs to its row's or its column's holding.
      let end = i;
      while (end < lines.length && lines[end].includes('|')) end++;
      const cells = lines.slice(i, end).map((l) => l.replace(/^\s*\||\|\s*$/g, '').split('|'));
      const top = cells[0].map((c) => mentionsIn(c, symbols, names));
      const byColumn = top.filter((x) => x.some((m) => !m.group)).length >= 2;
      const inTable = [...new Set(cells.flat().flatMap((c) => mentionsIn(c, symbols, names).map((m) => m.name)))];
      for (const row of cells) {
        const own = byColumn ? null : row.map((c) => mentionsIn(c, symbols, names)[0]).find(Boolean)?.name;
        row.forEach((c, k) => {
          const who = byColumn ? top[k]?.[0]?.name : own;
          const shares = byColumn ? /shares|quantity|units/i.test(row[0]) : /shares|quantity|units/i.test(cells[0][k] ?? '');
          for (const n of figuresIn(c)) check({ ...n, shares: n.shares || (shares && n.kind === 'plain') }, { who: who ? [who] : [], around: inTable, sentence: c });
        });
      }
      i = end - 1;
      head = null;
      carry = [];
      continue;
    }
    if (!line.trim()) { carry = []; continue; }
    const indent = line.match(/^\s*/)[0].length;
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s/.test(line);
    const named = [...new Set(mentionsIn(line, symbols, names).filter((m) => m.held).map((m) => m.name))];
    const under = head && !named.length && (bullet || /^\s*[A-Za-z' ]+:/.test(line)) && (!head.bullet || indent > head.indent);
    if (named.length) head = named.length === 1 ? { name: named[0], indent, bullet } : null;
    else if (!under) head = null;
    for (const s of line.split(/(?<=[.!?])\s+/)) {
      const it = /^\W*(?:it|its|it's|that|that's|this)\b/i.test(s) && carry.length === 1;
      const they = /^\W*(?:they|their|these|those|together|combined|both|in total)\b/i.test(s) && carry.length > 1;
      const at = sentence(s, under ? [head.name] : it || they ? carry : []);
      const now = [...new Set(at.filter((m) => m.held).map((m) => m.name))];
      if (now.length || !(it || they)) carry = now;
    }
  }
  return { ok: problems.length === 0, problems };
}

/** The note shown under an answer with problems, or null. */
export function answerNote(problems) {
  const swapped = problems.filter((p) => p.owner).map((p) => `${p.number} next to ${p.near} (that number is ${p.owner}’s)`);
  const unknown = [...new Set(problems.filter((p) => !p.owner).map((p) => p.number))].slice(0, 6);
  const out = [];
  if (swapped.length) out.push(`Doesn’t match your data: ${[...new Set(swapped)].slice(0, 4).join('; ')}.`);
  if (unknown.length) out.push(`Not in the data Folioglass read: ${unknown.join(', ')}. Treat ${unknown.length === 1 ? 'it' : 'them'} as unverified.`);
  return out.join(' ') || null;
}

/** The numbers the Summary model gets: computed figures only, no page text. */
export function summaryFacts(snap, a) {
  return {
    account_value: snap.accountValue,
    today: snap.today,
    cash: a.cash,
    allocation: a.groups.map((g) => ({ group: g.name, percent: +g.pct.toFixed(1), today_percent: g.changePct == null ? null : +g.changePct.toFixed(2) })),
    holdings: a.positions.slice(0, 8).map((p) => ({ symbol: p.symbol, type: p.kind, percent: +p.pct.toFixed(1), today_percent: p.changePct })),
    other_holdings: Math.max(0, a.positions.length - 8),
  };
}
