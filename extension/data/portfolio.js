// Portfolio numbers, read from Robinhood pages and calculated by code.
// The model never produces these; it only explains them (Summary, Ask).
// No chrome.* here, so the unit tests can run it in Node.

/** Broad funds, recognised by ticker (pages don't say what a holding is). */
export const KNOWN_ETFS = new Set((
  'VTI VOO SPY IVV SPYM SPLG QQQ QQQM SCHD SCHB SCHX SCHG SCHA SCHF VYM VIG VUG VTV VXUS VEA VWO VT VNQ VGT VHT ' +
  'BND BNDX AGG TLT IEF SHY SGOV BIL ITOT IEFA IEMG IJH IJR IWM IWF IWD DIA RSP MDY JEPI JEPQ DGRO HDV NOBL ' +
  'XLK XLF XLE XLV XLY XLP XLI XLU XLB XLRE XLC SMH SOXX ARKK GLD IAU SLV USO TQQQ SQQQ SPXL UPRO SOXL VOOG VONG'
).split(' '));
const moreFunds = new Set(); // from the all-funds file, once it's loaded

/** Tickers of every fund in the all-funds file (data/funds.js), so none is taken for a company. */
export function setFundTickers(tickers) {
  moreFunds.clear();
  for (const t of tickers) moreFunds.add(t);
}
export const isFund = (symbol) => KNOWN_ETFS.has(symbol) || moreFunds.has(symbol);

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
  const kind = /^\/crypto\//.test(href) ? 'crypto' : isFund(symbol) ? 'etf' : 'stock';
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
