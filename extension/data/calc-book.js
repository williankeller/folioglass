// The numbers Ask's calculator works from, in one shape: the latest home-page
// read, saved snapshots, the last Returns & income read, targets and any chart
// periods read for this question. It does no arithmetic of its own beyond what
// the Snapshot's functions already do, except where those would mislead: when
// buying power isn't cash (margin), when part of the account wasn't read, and
// when the Returns & income read is older than the home page.
// Pure functions, no browser APIs.

import { analyze } from './portfolio.js';
import { returnsSummary } from './positions.js';
import { cleanName } from './web.js';
import { Decline, money, qty, day } from './calc-kit.js';

// No Robinhood account is older than this, so a History read that reached the
// account's beginning is complete from here on.
const BEFORE_ANY_ACCOUNT = new Date(2013, 0, 1).getTime();

const sameName = (n) => String(n ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Holdings plus buying power should come to Robinhood's own account value.
 * More means buying power includes margin or unsettled money; less means
 * something wasn't read. Within half a percent is the same: prices move
 * between one number on the page and the next.
 */
const TOLERANCE = 0.005;
const JUST_READ_MS = 10 * 60e3; // the same as asking.js

/**
 * How buying power relates to the account: 'ok', 'margin' (more than the account
 * can hold in cash), 'uncovered' (part of the account isn't in what was read),
 * 'no-cash' (buying power wasn't found) or 'borrowed' (below zero).
 */
export function cashState({ accountValue = null, buyingPower = null, invested }) {
  if (buyingPower == null) return 'no-cash';
  if (accountValue == null) return buyingPower < 0 ? 'borrowed' : 'ok';
  const gap = invested + buyingPower - accountValue;
  const slack = Math.max(1, Math.abs(accountValue) * TOLERANCE);
  if (gap > slack) return 'margin';
  if (gap < -slack) return 'uncovered';
  return buyingPower < 0 ? 'borrowed' : 'ok';
}

/** The analysis with shares of the real account value, and a `cash` that declines when it isn't known. */
function settle(snap) {
  const a = analyze(snap);
  if (!a) return null;
  const state = cashState({ accountValue: snap.accountValue, buyingPower: snap.buyingPower, invested: a.invested });
  if (state === 'ok') return { ...a, state, unread: 0 };
  const total = state === 'borrowed' ? a.invested + snap.buyingPower : snap.accountValue;
  if (!(total > 0)) {
    // Neither the account value nor cash was found: no share of the whole can be right.
    const unknown = () => { throw new Decline('missing', 'I couldn’t find your account value or cash on the home page.', { need: { home: true } }); };
    return Object.defineProperties({ ...a, state, unread: 0 }, { total: { get: unknown }, cash: { get: unknown } });
  }
  const share = (v) => (v / total) * 100;
  const positions = a.positions.map((p) => ({ ...p, pct: share(p.value) }));
  const groups = a.groups.filter((g) => g.name !== 'Cash').map((g) => ({ ...g, pct: share(g.value) }));
  if (state === 'borrowed' || state === 'uncovered') groups.push({ name: 'Cash', value: snap.buyingPower, pct: share(snap.buyingPower), changePct: 0, count: 0 });
  const [x, y] = positions;
  const out = { ...a, state, total, positions, groups, largest: x, topTwo: y ? { symbols: [x.symbol, y.symbol], pct: x.pct + y.pct } : null, unread: state === 'uncovered' ? total - a.invested - snap.buyingPower : 0 };
  const why = { margin: () => marginDecline(snap, total - a.invested), 'no-cash': () => new Decline('missing', 'I couldn’t find your buying power on the home page, so I don’t know your cash.', { need: { home: true } }) }[state];
  if (why) Object.defineProperty(out, 'cash', { enumerable: false, get() { throw why(); } });
  else out.cash = snap.buyingPower;
  return out;
}
const marginDecline = (snap, left) => new Decline('not-in-data', `Robinhood shows ${money(snap.buyingPower)} of buying power, but your account value minus your holdings leaves ${money(left)}. Buying power can include money Robinhood would lend you (margin), so I can’t tell how much of it is your cash.`);

/**
 * Returns at today's prices, for what you hold now. A row only counts when the
 * read's share count is still the home page's: otherwise its cost is of
 * something else. Returns { summary, stale: { SYM: why } }.
 */
function currentReturns(details, bySymbol, readAt) {
  const stale = {};
  const now = {};
  for (const [sym, h] of Object.entries(details.holdings ?? {})) {
    const held = bySymbol.get(sym) ?? [];
    if (!held.length || !h?.position) continue; // sold since, or never read
    if (held.length > 1) { stale[sym] = `You hold two things called ${sym}, and I can’t tell which one the cost I read belongs to.`; continue; }
    const p = h.position;
    const [{ quantity, price }] = held;
    // Read moments apart, a difference is only how the pages round, not a trade.
    const together = Math.abs(readAt - (h.positionAt ?? details.readAt)) < JUST_READ_MS;
    if (p.shares != null && !together && Math.abs(p.shares - quantity) > Math.max(1e-6, quantity * 0.001)) {
      stale[sym] = `You had ${qty(p.shares)} ${sym} when I read your returns on ${day(h.positionAt ?? details.readAt)}, and you have ${qty(quantity)} now, so what you paid has changed.`;
      continue;
    }
    if (p.totalReturn == null || p.marketValue == null) continue;
    const cost = p.averageCost != null && p.shares != null ? p.averageCost * p.shares : p.marketValue - p.totalReturn.amount;
    const value = Math.round(quantity * price * 100) / 100;
    const gain = Math.round((value - cost) * 100) / 100;
    now[sym] = { ...h, position: { ...p, marketValue: value, totalReturn: { amount: gain, pct: cost > 0 ? (gain / cost) * 100 : null } } };
  }
  return { summary: returnsSummary(now), stale };
}

/**
 * snap: parseHome()'s result. records: saved snapshots, oldest first. details:
 * the last Returns & income read. charts: { 'AAPL:1Y': { amount, pct, label } }.
 */
export function makeBook({ snap = null, records = [], details = null, targets = null, charts = {}, now = Date.now() } = {}) {
  const analysis = settle(snap);
  const holdings = details?.holdings ?? {};
  // A stock and a coin can share a ticker, so each one keeps a list.
  const bySymbol = new Map();
  for (const p of analysis?.positions ?? []) bySymbol.set(p.symbol, [...(bySymbol.get(p.symbol) ?? []), p]);
  const { summary: returns, stale } = details ? currentReturns(details, bySymbol, snap?.readAt) : { summary: null, stale: {} };

  // Company names as Robinhood writes them, both ways.
  const names = {};
  for (const [sym, h] of Object.entries(holdings)) {
    const raw = h.name ?? h.dividends?.find((d) => d.name)?.name ?? h.activity?.find((a) => a.name)?.name;
    if (raw) names[sym] = { raw, clean: cleanName(raw) ?? raw };
  }
  const symbolByName = new Map();
  for (const [sym, n] of Object.entries(names)) {
    symbolByName.set(sameName(n.raw), sym);
    symbolByName.set(sameName(n.clean), sym);
  }
  // History items name companies: tie them to tickers where the name is known.
  const activity = (details?.activity ?? null)?.map((a) => ({
    ...a, symbol: a.symbol ?? symbolByName.get(sameName(a.name)) ?? symbolByName.get(sameName(cleanName(a.name))) ?? null,
  })) ?? null;

  const book = {
    now, snap, analysis, records, details, holdings, returns, targets, charts, activity, names,
    held: (sym) => bySymbol.get(sym)?.[0] ?? null,
    /** Every holding with that ticker: two when a stock and a coin share it. */
    heldAll: (sym) => bySymbol.get(sym) ?? [],
    symbols: [...bySymbol.keys()],
    returnOf: (sym) => returns?.rows.find((r) => r.symbol === sym) ?? null,
    /** Why a holding's cost can't be used, when the read no longer matches the home page. */
    staleReturn: (sym) => stale[sym] ?? null,
    /** How far back the History page was read: totals from before this are partial. */
    activitySince: details?.income?.reachedStart ? BEFORE_ANY_ACCOUNT : details?.income?.coversSince ?? null,
    nameOf: (sym) => names[sym]?.clean ?? null,
  };
  // What is only offered isn't part of an answer: asking.js counts what an answer reads (see calculate()).
  book.uncounted = book;
  return book;
}
