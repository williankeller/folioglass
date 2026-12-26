// "What moved your money": dollar contributions, market context and trends,
// calculated by code from the current snapshot and the saved history. The
// model only turns these facts into a few sentences (checked against them).
// Pure functions, no browser APIs.

import { compare, fromRecord, splitsBetween, toRecord } from './history.js';
import { fmtMoney, fmtPct } from './portfolio.js';

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = (t) => new Date(t).toDateString();
const when = (t) => new Date(t).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Verdict thresholds shared with conclusions.js: the move a broad fund implies as a share of the
 * stocks-and-ETFs move. Above `less` the fund implies much more than what happened (the mirror of
 * `wide`), so "the market explains all of it" would be wrong.
 */
export const MARKET = { wide: 0.7, partly: 0.3, less: 1 / 0.7 };

/** Broad-market funds, best benchmark first. */
export const BROAD_FUNDS = ['VOO', 'VTI', 'SPY', 'IVV', 'SPLG', 'ITOT', 'SCHB', 'SCHX', 'VT', 'RSP', 'QQQ', 'QQQM', 'DIA', 'IWM'];

/** "Last visit": the latest saved snapshot from before today (local time), or null. */
export function lastVisit(records, now = Date.now()) {
  const today = startOfDay(now);
  let best = null;
  for (const r of records) if (r.readAt < today && (!best || r.readAt > best.readAt)) best = r;
  return best;
}

/**
 * Per-holding dollar impact. mode 'today' uses Robinhood's change today; mode
 * 'since' compares with a baseline record and separates price moves from buys
 * and sells (records: all saved snapshots, to spot a stock split). Returns { mode, from, items: [{ symbol, kind, dollars, pct, shares }],
 * total, split? }, items sorted by |dollars|.
 */
export function contributions(snap, { mode = 'today', base = null, records = [] } = {}) {
  if (mode === 'since' && base) {
    const c = compare(base, toRecord(snap), records);
    return {
      mode,
      from: base.readAt,
      items: c.holdings
        .map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, pct: h.priceChangePct, shares: h.shareEffect, status: h.status }))
        .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars)),
      total: c.priceEffect,
      split: { price: c.priceEffect, shares: c.shareEffect, cash: c.cashChange, change: c.change, changePct: c.changePct },
      compared: c,
    };
  }
  const items = snap.positions
    .filter((p) => p.changePct != null)
    .map((p) => {
      const before = p.value / (1 + p.changePct / 100);
      return { symbol: p.symbol, kind: p.kind, dollars: r2(p.value - before), pct: p.changePct, shares: 0, status: 'same shares', before };
    })
    .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));
  return { mode: 'today', from: null, items, total: r2(items.reduce((n, i) => n + i.dollars, 0)), split: null };
}

/**
 * How much of the stocks-and-ETFs move a broad fund you hold explains:
 * if the whole non-crypto part had moved like the fund, it would have moved
 * `expected`. `share` is expected / actual, and can be above 1. verdict:
 *   'wide' | 'partly'  the fund explains most, or some, of the move
 *   'less'             the holdings moved much less than the fund implies
 *   'not'              the fund explains little of it, or went the other way
 * Null if no broad fund is held (or it didn't move).
 */
export function marketContext(snap, moves) {
  const fund = BROAD_FUNDS.find((s) => moves.items.some((i) => i.symbol === s && i.kind === 'etf' && i.pct != null));
  if (!fund) return null;
  const f = moves.items.find((i) => i.symbol === fund);
  const nonCrypto = moves.items.filter((i) => i.kind !== 'crypto');
  const actual = r2(nonCrypto.reduce((n, i) => n + i.dollars, 0));
  // Value the non-crypto holdings had at the start of the period.
  let startValue = 0;
  if (moves.mode === 'since') {
    for (const h of moves.compared.holdings) {
      if (h.kind !== 'crypto' && h.sharesBefore > 0 && h.priceBefore != null) startValue += h.sharesBefore * h.priceBefore;
    }
  } else {
    for (const i of nonCrypto) startValue += i.before;
  }
  const expected = r2((startValue * f.pct) / 100);
  if (!expected || !actual) return null;
  const sameWay = Math.sign(expected) === Math.sign(actual);
  const share = sameWay ? Math.abs(expected / actual) : 0;
  return {
    fund,
    fundPct: f.pct,
    actual,
    expected,
    share,
    sameWay,
    verdict: share > MARKET.less ? 'less' : share >= MARKET.wide ? 'wide' : share >= MARKET.partly ? 'partly' : 'not',
  };
}

/** Whole calendar days between two times (daylight saving safe). */
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);

/** Whether two saved days follow each other: next day, or with only a weekend between. */
function nextDay(a, b) {
  const gap = daysBetween(a, b);
  for (let i = 1; i < gap; i++) {
    const d = new Date(a);
    d.setDate(d.getDate() + i);
    if (d.getDay() % 6) return false;
  }
  return true;
}

/**
 * Trends from saved history (one point per day: the last read of each day,
 * plus now) over the last `maxDays` calendar days. Snapshots only exist when
 * Folioglass read the account, so `days` is the span they really cover and
 * `saved` how many days have one. Needs at least 3. Returns null or
 * { days, saved, from, start, end, changePct, streak, high, low, movers: [{ symbol, pct, since }] }.
 */
export function trend(records, snap, symbols = [], maxDays = 7) {
  const byDay = new Map();
  for (const r of records) if (r.readAt <= snap.readAt && daysBetween(r.readAt, snap.readAt) <= maxDays) byDay.set(dayKey(r.readAt), r);
  byDay.set(dayKey(snap.readAt), toRecord(snap));
  const window = [...byDay.values()].sort((a, b) => a.readAt - b.readAt);
  if (window.length < 3) return null;
  const total = (r) => r.positions.reduce((n, p) => n + p.quantity * p.price, 0) + Math.max(0, r.cash ?? 0);
  const totals = window.map(total);
  const start = totals[0];
  const end = totals.at(-1);
  // Consecutive daily moves in the same direction, ending today (a missing weekday ends it).
  let streak = 0;
  for (let i = totals.length - 1; i > 0; i--) {
    const d = Math.sign(totals[i] - totals[i - 1]);
    if (d === 0 || !nextDay(window[i - 1].readAt, window[i].readAt) || (streak && Math.sign(streak) !== d)) break;
    streak += d;
  }
  const hi = Math.max(...totals);
  const lo = Math.min(...totals);
  const movers = symbols.map((s) => {
    const first = window.find((r) => r.positions.some((p) => p.symbol === s));
    const was = first?.positions.find((p) => p.symbol === s);
    const split = was && splitsBetween(first, window.at(-1), window)[`${was.kind}:${s}`];
    if (split && !split.sure) return null;
    const p0 = was && was.price / (split?.factor ?? 1); // in today's shares
    const p1 = snap.positions.find((p) => p.symbol === s)?.price;
    return p0 && p1 && first !== window.at(-1) ? { symbol: s, pct: ((p1 - p0) / p0) * 100, since: first.readAt } : null;
  }).filter(Boolean);
  return {
    days: daysBetween(window[0].readAt, window.at(-1).readAt),
    saved: window.length,
    from: window[0].readAt,
    start: r2(start),
    end: r2(end),
    changePct: start > 0 ? ((end - start) / start) * 100 : null,
    streak,
    high: { value: r2(hi), at: window[totals.indexOf(hi)].readAt },
    low: { value: r2(lo), at: window[totals.indexOf(lo)].readAt },
    movers,
  };
}

const day = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))}`;

const joinAnd = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const item = (i) => `${i.symbol} (${signed(i.dollars)})`;

/**
 * A short readable draft written by code from the same numbers as the facts
 * (so it always passes the number check). Shown as is when there's no model or
 * the model's rewrite doesn't check out; otherwise the model smooths it.
 */
export function draftNarrative(f) {
  const out = [];
  const m = f.moves;
  if (f.mode === 'since') {
    const s = m.split;
    const dir = s.change < 0 ? 'down' : 'up';
    let first = Math.abs(s.change) < 0.01
      ? `Your holdings plus cash are unchanged since your last visit (${when(f.base.readAt)})`
      : `You're ${dir} ${fmtMoney(Math.abs(s.change))} (${fmtPct(s.changePct, true, 2)}) since your last visit (${when(f.base.readAt)})`;
    if (Math.abs(s.shares) >= 0.01 || Math.abs(s.cash) >= 0.01) {
      first += `: ${signed(s.price)} from price moves, ${signed(s.shares)} from your buys and sells and ${signed(s.cash)} from cash`;
    }
    out.push(`${first}.`);
  } else if (Math.abs(m.total) < 0.01) {
    out.push('Prices haven’t moved your holdings today.');
  } else {
    out.push(`Price moves ${m.total < 0 ? 'cost you' : 'made you'} ${fmtMoney(Math.abs(m.total))} today.`);
  }
  const down = m.total < 0;
  const main = (down ? f.losers : f.gainers).slice(0, 2);
  const other = (down ? f.gainers : f.losers)[0];
  if (main.length) {
    // Name price moves explicitly: in "since" mode the total can be up from a buy while prices fell.
    out.push(`The biggest price ${down ? 'losses' : 'gains'} were ${joinAnd(main.map(item))}${other ? `, while ${item(other)} ${down ? 'helped' : 'held you back'}` : ''}.`);
  }
  if (f.market?.verdict === 'less') {
    out.push(`${f.market.fund} moved ${fmtPct(f.market.fundPct, true)} over the same time, but your stocks and ETFs moved much less than that implies: ${signed(f.market.actual)} instead of about ${signed(f.market.expected)}.`);
  } else if (f.market && f.market.verdict !== 'not') {
    const share = f.market.share >= 0.95 ? 'roughly all' : `about ${fmtPct(f.market.share * 100, false, 0)}`;
    out.push(`${f.market.fund} moved ${fmtPct(f.market.fundPct, true)} over the same time, so ${share} of your stocks-and-ETFs move was market-wide.`);
  } else if (f.market?.sameWay) {
    // Same verdict as conclusions.js: under 30% explained means "not market-wide".
    out.push(`${f.market.fund} moved ${fmtPct(f.market.fundPct, true)} too, but that explains only a small part: most of this came from your holdings, not the market.`);
  } else if (f.market) {
    out.push(`${f.market.fund} moved ${fmtPct(f.market.fundPct, true)}, the other way, so this was about your holdings, not the market.`);
  }
  if (f.trend && Math.abs(f.trend.streak) >= 2) {
    out.push(`That's ${Math.abs(f.trend.streak)} days ${f.trend.streak < 0 ? 'down' : 'up'} in a row (${fmtPct(f.trend.changePct, true)} over ${f.trend.days} days).`);
  }
  return out.join(' ');
}

/**
 * The facts for the "What moved your money" card, as short sentences with
 * exact numbers (what the model rewords, and what its wording is checked
 * against). Also returns the pieces the card renders directly.
 */
export function moveFacts(snap, records, { mode = 'today', now = Date.now() } = {}) {
  const base = mode === 'since' ? lastVisit(records, now) : null;
  if (mode === 'since' && !base) return null;
  const moves = contributions(snap, { mode, base, records });
  const period = mode === 'since' ? `since your last visit (${when(base.readAt)})` : 'today';
  const facts = [];
  const gainers = moves.items.filter((i) => i.dollars >= 0.01).slice(0, 3);
  const losers = moves.items.filter((i) => i.dollars <= -0.01).slice(0, 3);

  if (mode === 'since') {
    const s = moves.split;
    facts.push(`Holdings plus cash changed ${signed(s.change)} (${fmtPct(s.changePct, true, 2)}) ${period}: ${signed(s.price)} from price moves, ${signed(s.shares)} from your buys and sells, and ${signed(s.cash)} from cash.`);
  } else {
    facts.push(`Price moves changed your holdings by ${signed(moves.total)} today.`);
  }
  if (losers.length) facts.push(`Biggest losses ${period}: ${losers.map((i) => `${i.symbol} ${signed(i.dollars)}${i.pct != null ? ` (${fmtPct(i.pct, true)})` : ''}`).join(', ')}.`);
  if (gainers.length) facts.push(`Biggest gains ${period}: ${gainers.map((i) => `${i.symbol} ${signed(i.dollars)}${i.pct != null ? ` (${fmtPct(i.pct, true)})` : ''}`).join(', ')}.`);
  const trades = mode === 'since' ? moves.items.filter((i) => Math.abs(i.shares) >= 0.01 && i.status !== 'possible split') : [];
  if (trades.length) facts.push(`Your trades ${period}: ${trades.map((i) => `${i.status === 'new' ? 'bought new' : i.status === 'sold' ? 'sold all of' : i.shares > 0 ? 'added to' : 'trimmed'} ${i.symbol} (${signed(i.shares)})`).join(', ')}.`);

  const market = marketContext(snap, moves);
  if (market && market.sameWay) {
    facts.push(`The broad market fund ${market.fund} moved ${fmtPct(market.fundPct, true)} ${period}; had all your stocks and ETFs moved like it, they would have changed ${signed(market.expected)}, against ${signed(market.actual)} actually.`);
    facts.push(market.verdict === 'less'
      ? 'So your stocks and ETFs moved much less than the market did: what you hold offset part of its move.'
      : market.share >= 0.95 ? 'So roughly all of the move in your stocks and ETFs was market-wide.'
      : `So about ${fmtPct(market.share * 100, false, 0)} of the move in your stocks and ETFs was market-wide.`);
  } else if (market) {
    facts.push(`The broad market fund ${market.fund} moved ${fmtPct(market.fundPct, true)} ${period}, the opposite way from your stocks and ETFs (${signed(market.actual)}), so their move was not market-wide.`);
  }
  const crypto = moves.items.filter((i) => i.kind === 'crypto');
  if (crypto.length) {
    const c = r2(crypto.reduce((n, i) => n + i.dollars, 0));
    if (Math.abs(c) >= 0.01) facts.push(`Crypto moved ${signed(c)} ${period}.`);
  }

  const t = trend(records, snap, [...losers, ...gainers].map((i) => i.symbol));
  if (t) {
    facts.push(`Over the last ${t.days} days (since ${day(t.from)}; ${t.saved} days with a snapshot), holdings plus cash went from ${fmtMoney(t.start)} to ${fmtMoney(t.end)} (${fmtPct(t.changePct, true)}).`);
    if (Math.abs(t.streak) >= 2) facts.push(`That is ${Math.abs(t.streak)} days ${t.streak < 0 ? 'down' : 'up'} in a row.`);
    if (t.end === t.high.value && t.days >= 3) facts.push(`It is the highest saved total in those ${t.days} days.`);
    if (t.end === t.low.value && t.days >= 3) facts.push(`It is the lowest saved total in those ${t.days} days.`);
    const notable = t.movers.filter((m) => Math.abs(m.pct) >= 3);
    if (notable.length) facts.push(`Over those days: ${notable.map((m) => `${m.symbol} ${fmtPct(m.pct, true)}${m.since === t.from ? '' : ` since ${day(m.since)}`}`).join(', ')}.`);
  }
  return { mode, period, base, moves, gainers, losers, trades, market, trend: t, facts };
}
