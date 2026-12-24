// ETF look-through: how much of a company you own through your funds. With the
// all-funds file loaded (data/funds.js) it uses every holding from official
// reports; without it, this small static dataset of top holdings. Weights are APPROXIMATE (rounded, as of
// 2025) and drift daily; this answers "roughly how much NVDA do I hold through
// VOO", not the exact figure. Only each fund's largest holdings are listed, so
// look-through amounts are a floor for everything else.

import { lookInside } from './funds.js';

export const HOLDINGS_AS_OF = '2025';

// Percent of the fund in each company (top holdings only).
const SP500 = {
  NVDA: 7.3, MSFT: 6.8, AAPL: 5.9, AMZN: 4.0, META: 3.0, AVGO: 2.5, GOOGL: 2.0, TSLA: 1.8, GOOG: 1.6, 'BRK.B': 1.6,
  JPM: 1.5, LLY: 1.1, V: 1.1, ORCL: 0.9, NFLX: 0.9, MA: 0.8, XOM: 0.8, COST: 0.8, WMT: 0.8, JNJ: 0.7,
  PG: 0.6, HD: 0.6, ABBV: 0.6, BAC: 0.6, UNH: 0.5, PLTR: 0.6, KO: 0.4, AMD: 0.5, CSCO: 0.4, CVX: 0.4,
  PEP: 0.3, MU: 0.2,
};
const TOTAL_MARKET = Object.fromEntries(Object.entries(SP500).map(([s, w]) => [s, Math.round(w * 0.86 * 10) / 10]));
const NASDAQ100 = {
  NVDA: 9.0, MSFT: 8.5, AAPL: 7.3, AMZN: 5.5, AVGO: 5.0, META: 3.7, NFLX: 2.6, TSLA: 2.8, COST: 2.6, GOOGL: 2.5,
  GOOG: 2.4, PLTR: 2.0, AMD: 1.5, CSCO: 1.5, TMUS: 1.4, PEP: 1.3, INTU: 1.0, ASML: 0.8, MU: 0.8, QCOM: 0.8,
};
const SCHD = {
  CVX: 4.3, PEP: 4.0, KO: 4.0, ABBV: 4.0, AMGN: 4.0, MO: 4.1, VZ: 4.1, CSCO: 3.9, BMY: 3.8, HD: 3.9,
  LMT: 3.8, TXN: 3.6, MRK: 3.5, PFE: 3.4, UPS: 3.0, CVS: 2.0,
};

export const ETF_HOLDINGS = {
  VOO: SP500, SPY: SP500, IVV: SP500, SPYM: SP500, SPLG: SP500, // SPLG was renamed SPYM in October 2025
  VTI: TOTAL_MARKET, ITOT: TOTAL_MARKET, SCHB: TOTAL_MARKET,
  QQQ: NASDAQ100, QQQM: NASDAQ100,
  SCHD,
};

let fundsFile = null;
/** Use an opened all-funds file (openFunds) for look-through from now on, or null for the small list. */
export function useFundsFile(file) { fundsFile = file; }
export const currentFundsFile = () => fundsFile;

/** Funds Folioglass has look-through data for. */
export const knownFund = (symbol) => (fundsFile ? fundsFile.has(symbol) : !!ETF_HOLDINGS[symbol]);

/**
 * Look-through exposure per company: what you hold directly plus what your
 * funds hold of it (fund value x weight). Returns rows sorted by total, and the
 * funds that were looked through. Percentages are of the whole portfolio.
 */
export function lookThrough(analysis) {
  if (!analysis) return null;
  if (fundsFile) return fromFile(analysis);
  const funds = analysis.positions.filter((p) => ETF_HOLDINGS[p.symbol]);
  const rows = new Map();
  const row = (sym) => {
    if (!rows.has(sym)) rows.set(sym, { symbol: sym, direct: 0, viaFunds: 0, via: [] });
    return rows.get(sym);
  };
  for (const p of analysis.positions) if (p.kind === 'stock') row(p.symbol).direct += p.value;
  for (const f of funds) {
    for (const [sym, w] of Object.entries(ETF_HOLDINGS[f.symbol])) {
      const v = (f.value * w) / 100;
      const r = row(sym);
      r.viaFunds += v;
      r.via.push({ fund: f.symbol, value: v, weight: w });
    }
  }
  const total = analysis.total;
  const list = [...rows.values()]
    .map((r) => ({ ...r, total: r.direct + r.viaFunds, pct: total > 0 ? ((r.direct + r.viaFunds) / total) * 100 : 0 }))
    .sort((a, b) => b.total - a.total);
  return { rows: list, funds: funds.map((f) => f.symbol), asOf: HOLDINGS_AS_OF, unknownFunds: analysis.positions.filter((p) => p.kind === 'etf' && !ETF_HOLDINGS[p.symbol]).map((p) => p.symbol) };
}

/** Same shape as the small list gives, plus `inside`: countries, sectors, kinds, fees and overlap. */
function fromFile(analysis) {
  const inside = lookInside(analysis.positions, analysis.total, fundsFile);
  const { oldest, newest } = inside;
  return {
    rows: inside.rows,
    funds: inside.funds.map((f) => f.symbol),
    asOf: oldest === newest ? oldest ?? fundsFile.built : `${oldest} to ${newest}`,
    unknownFunds: inside.missing,
    complete: true,
    inside,
  };
}

/** For one company you hold directly: how its fund exposure compares. */
export function overlapFor(symbol, lt) {
  const r = lt?.rows.find((x) => x.symbol === symbol);
  if (!r || r.viaFunds <= 0) return null;
  return { direct: r.direct, viaFunds: r.viaFunds, via: r.via, total: r.total, pct: r.pct, fundsDwarfDirect: r.viaFunds > r.direct };
}
