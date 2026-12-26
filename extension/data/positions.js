// Robinhood stock pages ("Your position", key statistics, earnings, the
// holding's own history) and the account History page (dividends, lending
// payments, trades, deposits): parsed from page text by code. Pure functions;
// each parse also reports layout warnings, so a Robinhood redesign shows up as
// "the page layout changed" instead of silently missing numbers.

import { parseMoney } from './portfolio.js';

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const linesOf = (text) => String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const pctOf = (s) => {
  const m = String(s ?? '').match(/([-+−]?)\s*(\d+(?:\.\d+)?)\s*%/);
  return m ? (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2]) : null;
};

/** "Dec 9" / "Jan 4, 2027" -> local timestamp; a date without a year is the latest one not after `now` (+1 day). */
export function parseDay(text, now = Date.now()) {
  const m = String(text).match(/\b([A-Z][a-z]{2})\s+(\d{1,2})(?:,\s*(\d{4}))?/);
  if (!m || MONTHS[m[1]] == null) return null;
  const year = m[3] ? Number(m[3]) : new Date(now).getFullYear();
  let t = new Date(year, MONTHS[m[1]], Number(m[2])).getTime();
  if (!m[3] && t > now + 86400e3) t = new Date(year - 1, MONTHS[m[1]], Number(m[2])).getTime();
  return t;
}

/** A future date ("Expected Feb 4"): the next such day on or after today. */
function upcomingDay(text, now) {
  const m = String(text).match(/\b([A-Z][a-z]{2})\s+(\d{1,2})(?:,\s*(\d{4}))?/);
  if (!m || MONTHS[m[1]] == null) return null;
  if (m[3]) return new Date(Number(m[3]), MONTHS[m[1]], Number(m[2])).getTime();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  let t = new Date(today.getFullYear(), MONTHS[m[1]], Number(m[2])).getTime();
  if (t < today.getTime()) t = new Date(today.getFullYear() + 1, MONTHS[m[1]], Number(m[2])).getTime();
  return t;
}

/** The value for a label: on the same line after the label, or on the next line. */
function valueAfter(lines, label, from = 0) {
  for (let i = from; i < lines.length; i++) {
    if (lines[i] === label) return lines[i + 1] ?? null;
    if (lines[i].startsWith(`${label}\t`) || lines[i].startsWith(`${label} `)) {
      const rest = lines[i].slice(label.length).trim();
      if (rest) return rest;
    }
  }
  return null;
}

const returnOf = (s) => {
  if (!s) return null;
  const amount = parseMoney(String(s).split('(')[0]);
  return amount == null ? null : { amount, pct: pctOf(s.slice(s.indexOf('('))) };
};

// ---- Activity items (account History page and a stock page's History) ---------

const ACCOUNT_LINE = /^(.+?)\s+·\s+([A-Z][a-z]{2}\s+\d{1,2}(?:,\s*\d{4})?)(?:\s+·\s+(\w+))?$/;
const AMOUNT_LINE = /^[+−-]?\$[\d,]+\.\d{2}$/;
const SHARES_LINE = /^([\d,.]+)\s+shares?\s+at\s+\$([\d,.]+)$/;
const STATUS = new Set(['Pending', 'Expired', 'Canceled', 'Cancelled', 'Failed', 'Rejected', 'Queued']);

export function kindOf(title) {
  let m;
  if ((m = title.match(/^(?:Early\s+)?Dividends?\s+from\s+(.+)$/i))) return { kind: 'dividend', name: m[1] };
  if ((m = title.match(/^(.+?)\s+Stock Lending Payment$/i))) return { kind: 'lending', name: m[1] };
  if ((m = title.match(/^(.+?)\s+(?:market|limit|stop limit|stop|recurring|trailing stop)?\s*(buy|sell)$/i))) return { kind: m[2].toLowerCase(), name: m[1] };
  if (/withdraw/i.test(title)) return { kind: 'withdrawal', name: null };
  if (/deposit/i.test(title)) return { kind: 'deposit', name: null };
  if (/interest/i.test(title)) return { kind: 'interest', name: null };
  return { kind: 'other', name: null };
}

/**
 * Activity items from History-style text:
 *   [Pending|Recent|Older]  title  "Individual · Dec 9[ · Expired]"  amount  [N shares at $P]  [Pending]
 * Returns [{ title, kind, name, account, date, amount, shares, price, status }].
 */
export function parseActivity(text, now = Date.now()) {
  const lines = linesOf(text);
  const items = [];
  let section = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === 'Pending' || l === 'Recent' || l === 'Older') {
      section = l;
      continue;
    }
    const acc = l.match(ACCOUNT_LINE);
    if (!acc || i === 0) continue;
    const title = lines[i - 1];
    if (AMOUNT_LINE.test(title) || ACCOUNT_LINE.test(title)) continue;
    let j = i + 1;
    let status = acc[3] ?? null;
    if (lines[j] && /^·\s*\w+$/.test(lines[j])) status = lines[j++].replace(/^·\s*/, ''); // "·  Expired" on its own line
    if (!AMOUNT_LINE.test(lines[j] ?? '')) continue;
    const amount = parseMoney(lines[j]);
    let shares = null;
    let price = null;
    const sh = (lines[j + 1] ?? '').match(SHARES_LINE);
    if (sh) {
      shares = Number(sh[1].replace(/,/g, ''));
      price = Number(sh[2].replace(/,/g, ''));
    }
    if (!status && section === 'Pending') status = 'Pending';
    if (!status && STATUS.has(lines[j + (sh ? 2 : 1)] ?? '') && section !== 'Recent' && section !== 'Older') status = lines[j + (sh ? 2 : 1)];
    const { kind, name } = kindOf(title);
    items.push({ title, kind, name, account: acc[1], date: parseDay(acc[2], now), amount, shares, price, status: status ?? 'done' });
  }
  return items;
}

const isIncome = (i) => ['dividend', 'lending', 'interest'].includes(i.kind);
const counted = (i) => i.status === 'done';

/** Income and trades from activity items: this month, this year, pending dividends, recent trades. */
export function summarizeActivity(items, now = Date.now()) {
  const d = new Date(now);
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const yearStart = new Date(d.getFullYear(), 0, 1).getTime();
  const sum = (xs) => Math.round(xs.reduce((n, i) => n + i.amount, 0) * 100) / 100;
  const income = items.filter((i) => isIncome(i) && counted(i));
  return {
    dividendsThisMonth: sum(income.filter((i) => i.kind === 'dividend' && i.date >= monthStart)),
    dividendsThisYear: sum(income.filter((i) => i.kind === 'dividend' && i.date >= yearStart)),
    lendingThisYear: sum(income.filter((i) => i.kind === 'lending' && i.date >= yearStart)),
    interestThisYear: sum(income.filter((i) => i.kind === 'interest' && i.date >= yearStart)),
    pending: items.filter((i) => i.status === 'Pending' && i.kind === 'dividend').map((i) => ({ name: i.name, date: i.date, amount: i.amount })),
    trades: items.filter((i) => (i.kind === 'buy' || i.kind === 'sell') && counted(i)).slice(0, 10),
    deposits: items.filter((i) => i.kind === 'deposit' && counted(i)).slice(0, 5),
    oldest: items.length ? Math.min(...items.map((i) => i.date).filter(Boolean)) : null,
    count: items.length,
  };
}

// ---- Stock page -----------------------------------------------------------------

const STAT_LABELS = {
  'Market cap': 'marketCap',
  'Price-Earnings ratio': 'peRatio',
  'Dividend yield': 'dividendYield',
  '52 Week high': 'high52',
  '52 Week low': 'low52',
  'Average volume': 'avgVolume',
};

/**
 * A Robinhood stock (or crypto) page's text -> { position, stats, earnings, activity, warnings }.
 * `owned`: whether the user holds it (then a missing position block is a layout warning).
 */
export function parseStockPage(text, { now = Date.now(), owned = true } = {}) {
  const lines = linesOf(text);
  const warnings = [];

  let position = null;
  const mvAt = lines.findIndex((l) => l === 'Your market value' || l.startsWith('Your market value'));
  if (mvAt >= 0) {
    const shares = valueAfter(lines, 'Shares', mvAt) ?? valueAfter(lines, 'Quantity', mvAt);
    position = {
      marketValue: parseMoney(valueAfter(lines, 'Your market value', mvAt)),
      todayReturn: returnOf(valueAfter(lines, "Today's return", mvAt)),
      totalReturn: returnOf(valueAfter(lines, 'Total return', mvAt)),
      averageCost: parseMoney(valueAfter(lines, 'Your average cost', mvAt) ?? valueAfter(lines, 'Average cost', mvAt)),
      shares: shares == null ? null : Number(String(shares).replace(/,/g, '')),
      diversity: pctOf(valueAfter(lines, 'Portfolio diversity', mvAt)),
    };
    if (position.totalReturn == null || position.averageCost == null) warnings.push('The position section is there but its total return or average cost could not be read.');
  } else if (owned) {
    warnings.push('No "Your market value" section on this page; Robinhood’s layout may have changed.');
  }

  const stats = {};
  for (const [label, key] of Object.entries(STAT_LABELS)) {
    const v = valueAfter(lines, label);
    if (v != null) stats[key] = key === 'dividendYield' ? pctOf(v) : /^\$/.test(v) ? parseMoney(v) : v;
  }

  // Ex-dividend and pay dates, where the page shows them (labels vary; often absent).
  const dateAfter = (labels) => {
    for (const label of labels) {
      const v = valueAfter(lines, label);
      if (v && /\b[A-Z][a-z]{2}\s+\d{1,2}\b/.test(v)) return upcomingDay(v, now);
    }
    return null;
  };
  const dividendDates = {
    exDate: dateAfter(['Ex-dividend date', 'Ex-Dividend Date', 'Ex-dividend', 'Ex-date']),
    payDate: dateAfter(['Dividend pay date', 'Pay date', 'Payable date', 'Payment date', 'Next dividend']),
  };

  let earnings = null;
  const exp = lines.find((l) => /^Expected\s+[A-Z][a-z]{2}\s+\d{1,2}/.test(l));
  if (exp) {
    const est = lines.find((l) => /per share$/.test(l));
    earnings = { date: upcomingDay(exp, now), timing: (exp.match(/,\s*([A-Za-z-]+(?:\s[A-Za-z-]+)?)$/) || [])[1] ?? null, estimatePerShare: est ? parseMoney(est) : null };
  }

  // The holding's own History section (until "People also own").
  let activity = [];
  const h = lines.indexOf('History');
  if (h >= 0) {
    const end = lines.findIndex((l, i) => i > h && /^People also own|^Related lists$|^Buy [A-Z.]+$/.test(l));
    activity = parseActivity(lines.slice(h + 1, end > h ? end : undefined).join('\n'), now);
  }
  return { position, stats, earnings, dividendDates, activity, warnings };
}

// ---- Account History page --------------------------------------------------------

/**
 * How far back a read of the History list is complete. The list loads as it
 * scrolls, so its oldest day may be cut off partway: it's complete from the day
 * after. ended: scrolling to the bottom several times loaded nothing more. The
 * page doesn't say "this is the beginning", so that only counts as the account's
 * beginning when the oldest item is a deposit, which is how accounts start.
 * Returns { completeSince (local midnight or null), reachedStart }.
 */
export function historyCoverage(items, { ended = false } = {}) {
  const listed = items.filter((i) => i.date && i.status !== 'Pending'); // pending items sit on top, whatever their date
  if (!listed.length) return { completeSince: null, reachedStart: false };
  const oldest = Math.min(...listed.map((i) => i.date));
  const reachedStart = ended && listed.findLast((i) => i.date === oldest).kind === 'deposit';
  const d = new Date(oldest);
  return { completeSince: new Date(d.getFullYear(), d.getMonth(), d.getDate() + (reachedStart ? 0 : 1)).getTime(), reachedStart };
}

/** The account History page's text -> { items, summary, warnings }. */
export function parseAccountHistory(text, now = Date.now()) {
  const items = parseActivity(text, now);
  const warnings = [];
  const lines = linesOf(text);
  if (!items.length && lines.some((l) => l === 'Recent' || l === 'Older')) {
    warnings.push('The History page has sections but no items could be read; Robinhood’s layout may have changed.');
  }
  return { items, summary: summarizeActivity(items, now), warnings };
}

// ---- Returns across holdings -----------------------------------------------------

/**
 * Per-holding and total returns from stock-page positions (details: { SYMBOL: parseStockPage result }).
 * Cost = average cost x shares; total return as Robinhood reports it.
 */
export function returnsSummary(details) {
  const rows = [];
  for (const [symbol, d] of Object.entries(details)) {
    const p = d?.position;
    if (!p || p.totalReturn == null || p.marketValue == null) continue;
    const cost = p.averageCost != null && p.shares != null ? p.averageCost * p.shares : p.marketValue - p.totalReturn.amount;
    rows.push({ symbol, value: p.marketValue, cost: Math.round(cost * 100) / 100, totalReturn: p.totalReturn.amount, totalReturnPct: p.totalReturn.pct, averageCost: p.averageCost, shares: p.shares });
  }
  rows.sort((a, b) => b.totalReturn - a.totalReturn);
  const value = rows.reduce((n, r) => n + r.value, 0);
  const cost = rows.reduce((n, r) => n + r.cost, 0);
  const ret = rows.reduce((n, r) => n + r.totalReturn, 0);
  return {
    rows,
    value: Math.round(value * 100) / 100,
    cost: Math.round(cost * 100) / 100,
    totalReturn: Math.round(ret * 100) / 100,
    totalReturnPct: cost > 0 ? (ret / cost) * 100 : null,
  };
}

// ---- Chart periods (a stock page's 1D / 1W / ... / MAX buttons) -------------------

/** The period buttons and the label Robinhood shows under the price for each. */
export const CHART_PERIODS = {
  '1D': 'Today', '1W': 'Past week', '1M': 'Past month', '3M': 'Past 3 months',
  YTD: 'Year to date', '1Y': 'Past year', '5Y': 'Past 5 years', MAX: 'Max time',
};

/**
 * The price change line under a stock's price: "+$0.08 (+3.02%)" then "Today" (or
 * "Past year"...). Returns { period, label, amount, pct } or null.
 */
export function parseChartChange(text) {
  const lines = linesOf(text);
  const byLabel = Object.fromEntries(Object.entries(CHART_PERIODS).map(([k, v]) => [v, k]));
  for (let i = 1; i < lines.length; i++) {
    const period = byLabel[lines[i]];
    if (!period) continue;
    const r = returnOf(lines[i - 1]);
    if (r && r.pct != null && /\(\s*[-+−]?[\d.,]+%\)$/.test(lines[i - 1])) return { period, label: lines[i], ...r };
  }
  return null;
}

/** The chart period a question asks about ("this year", "past month"...), or null. */
export function periodInQuestion(question) {
  const q = String(question).toLowerCase();
  if (/\b(year to date|ytd|this year|so far this year)\b/.test(q)) return 'YTD';
  if (/\b(past|last) (12 months|year)\b|\b1 ?y(ear)?\b|\bover the year\b|\byear over year\b/.test(q)) return '1Y';
  if (/\b(5|five) years?\b|\b5 ?y\b/.test(q)) return '5Y';
  if (/\b(3|three) months?\b|\bquarter\b|\b3 ?m\b/.test(q)) return '3M';
  if (/\b(past|last|this) month\b|\b1 ?m\b|\b30 days\b/.test(q)) return '1M';
  if (/\b(past|last|this) week\b|\b1 ?w\b|\b7 days\b/.test(q)) return '1W';
  if (/\b(all[- ]time|since (it )?(listed|ipo)|max(imum)? (time|period))\b/.test(q)) return 'MAX';
  return null;
}

/**
 * Folioglass's exact numbers from a stock page, as a block the model reads before
 * the page text. Total return is since the user bought: never a period return.
 */
export function stockFactsBlock(symbol, parsed, change = null) {
  const p = parsed?.position;
  const money = (n) => (n == null ? null : `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const pct = (n) => (n == null ? null : `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}%`);
  const lines = [];
  if (p) {
    if (p.marketValue != null) lines.push(`Your ${symbol} is worth ${money(p.marketValue)}${p.shares != null ? ` (${p.shares} shares)` : ''}.`);
    if (p.averageCost != null) lines.push(`Your average cost is ${money(p.averageCost)} per share${p.shares != null ? `, ${money(p.averageCost * p.shares)} in total` : ''}.`);
    if (p.totalReturn) lines.push(`Total return since you bought: ${money(p.totalReturn.amount)} (${pct(p.totalReturn.pct)}). This is since purchase, not over any calendar period.`);
    if (p.todayReturn) lines.push(`Today's return on your shares: ${money(p.todayReturn.amount)} (${pct(p.todayReturn.pct)}).`);
    if (p.diversity != null) lines.push(`It is ${p.diversity}% of your portfolio.`);
  }
  if (change) lines.push(`${symbol}'s price change, ${change.label.toLowerCase()} (${change.period} on its chart): ${money(change.amount)} per share (${pct(change.pct)}).`);
  const st = parsed?.stats ?? {};
  if (st.low52 != null && st.high52 != null) lines.push(`52-week range: ${money(st.low52)} to ${money(st.high52)}.`);
  if (st.dividendYield != null) lines.push(`Dividend yield: ${st.dividendYield}%.`);
  if (parsed?.earnings?.date) lines.push(`Next earnings: ${new Date(parsed.earnings.date).toISOString().slice(0, 10)}${parsed.earnings.timing ? `, ${parsed.earnings.timing}` : ''}.`);
  return lines.length ? `[Folioglass's exact numbers from this page. Use these rather than re-reading the text below.]\n${lines.map((l) => `- ${l}`).join('\n')}` : '';
}
