// The numbers Ask's calculator works from, in one shape: the latest home-page
// read, saved snapshots, the last Returns & income read, targets and any chart
// periods read for this question. It does no arithmetic of its own beyond what
// the Snapshot's functions already do, so Ask and Snapshot can't disagree.
// Pure functions, no browser APIs.

import { analyze } from './portfolio.js';
import { returnsSummary } from './positions.js';
import { cleanName } from './web.js';

// No Robinhood account is older than this, so a History read that reached the
// account's beginning is complete from here on.
const BEFORE_ANY_ACCOUNT = new Date(2013, 0, 1).getTime();

const sameName = (n) => String(n ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * snap: parseHome()'s result. records: saved snapshots, oldest first. details:
 * the last Returns & income read. charts: { 'AAPL:1Y': { amount, pct, label } }.
 */
export function makeBook({ snap = null, records = [], details = null, targets = null, charts = {}, now = Date.now() } = {}) {
  const analysis = analyze(snap);
  const holdings = details?.holdings ?? {};
  const returns = details ? returnsSummary(holdings) : null;
  const bySymbol = new Map((analysis?.positions ?? []).map((p) => [p.symbol, p]));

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

  return {
    now, snap, analysis, records, details, holdings, returns, targets, charts, activity, names,
    held: (sym) => bySymbol.get(sym) ?? null,
    symbols: [...bySymbol.keys()],
    returnOf: (sym) => returns?.rows.find((r) => r.symbol === sym) ?? null,
    /** How far back the History page was read: totals from before this are partial. */
    activitySince: details?.income?.reachedStart ? BEFORE_ANY_ACCOUNT : details?.income?.coversSince ?? null,
    nameOf: (sym) => names[sym]?.clean ?? null,
  };
}
