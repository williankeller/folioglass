// What each fund holds, from one file that covers every fund. The panel
// downloads the whole file (never one fund at a time, so nobody learns which
// funds you own) and everything here runs on your computer.
//
// The file (built by pipeline/, gzipped JSON) is column-shaped to stay small:
//   { v: 1, built: 'YYYY-MM-DD',
//     countries: ['US', ...], sectors: ['Information Technology', ...],
//     sec: { t: [ticker or ''], n: [name], c: [country index or -1],
//            s: [sector index or -1], k: 'one kind letter per security',
//            g: [index of the first security of the same company, or own index] },
//     funds: [{ t, n, d: holdings date, f: yearly fee %, k: fund kind,
//               src: 'sec' | 'issuer', h: [security index, delta-coded],
//               w: [weight in 1/1000 of a percent], x: [[what, percent, type]],
//               note: [...] }] }
// Kinds: E stock, B company bond, G government bond, M municipal bond,
// S securitised debt, C cash, F fund, L loan, A commodity, Y crypto, O other.

export const FUNDS_VERSION = 1;
export const KIND_NAMES = {
  E: 'Stocks', B: 'Company bonds', G: 'Government bonds', M: 'Municipal bonds', S: 'Mortgage and asset-backed debt',
  C: 'Cash and equivalents', F: 'Other funds', L: 'Loans', A: 'Commodities', Y: 'Crypto', O: 'Other',
};
const MAX_DEPTH = 4; // funds that hold funds that hold funds

/** Tickers are written BRK.B, BRK-B, BRK/B or BRK B depending on the source; use one form. */
export const normTicker = (s) => String(s ?? '').trim().toUpperCase().replace(/[\s/-]+/g, '.');

/** Checks a downloaded file before it is trusted. Returns the reasons it can't be used (empty if fine). */
export function fileProblems(raw) {
  const p = [];
  if (!raw || typeof raw !== 'object') return ['The file is not readable.'];
  if (raw.v !== FUNDS_VERSION) return [`The file is version ${raw.v}; this Folioglass reads version ${FUNDS_VERSION}.`];
  const n = raw.sec?.n?.length;
  if (!n || ['t', 'c', 's', 'g'].some((k) => raw.sec[k]?.length !== n) || raw.sec.k?.length !== n) p.push('The list of securities is incomplete.');
  if (!Array.isArray(raw.funds) || !raw.funds.length) p.push('The file has no funds.');
  else if (raw.funds.some((f) => f.h?.length !== f.w?.length)) p.push('Some funds have holdings without weights.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.built ?? '')) p.push('The file has no build date.');
  return p;
}

/** Opens the file for lookups. Throws if it isn't usable, so a broken download never replaces a good one. */
export function openFunds(raw) {
  const problems = fileProblems(raw);
  if (problems.length) throw new Error(problems.join(' '));
  const byTicker = new Map(raw.funds.map((f) => [f.t, f]));
  const idOf = new Map();
  raw.sec.t.forEach((t, i) => { if (t && !idOf.has(t)) idOf.set(t, i); });
  const { sec } = raw;
  const country = (i) => (sec.c[i] >= 0 ? raw.countries[sec.c[i]] : null);
  const sector = (i) => (sec.s[i] >= 0 ? raw.sectors[sec.s[i]] : null);
  const security = (i) => ({ id: i, ticker: sec.t[i] || null, name: sec.n[i], country: country(i), sector: sector(i), kind: sec.k[i], company: sec.g[i] });
  return {
    built: raw.built,
    size: raw.funds.length,
    tickers: () => [...byTicker.keys()],
    has: (t) => byTicker.has(normTicker(t)),
    security,
    /** The security with this ticker, or null. */
    find(t) { const i = idOf.get(normTicker(t)); return i == null ? null : security(i); },
    /** One fund, holdings decoded and sorted largest first; null if the file doesn't have it. */
    fund(t) {
      const f = byTicker.get(normTicker(t));
      if (!f) return null;
      let at = 0;
      const holdings = f.h.map((d, i) => { at += d; return { ...security(at), weight: f.w[i] / 1000 }; })
        .sort((a, b) => b.weight - a.weight);
      return {
        ticker: f.t, name: f.n, date: f.d, fee: f.f ?? null, kind: f.k, source: f.src, notes: f.note ?? [], holdings,
        exposures: (f.x ?? []).map(([what, percent, type]) => ({ what, percent, type })),
        covered: holdings.reduce((n, h) => n + h.weight, 0),
      };
    },
  };
}

const add = (map, key, make, value) => {
  if (!map.has(key)) map.set(key, make());
  const r = map.get(key);
  r.value += value;
  return r;
};

/**
 * Opens a fund down to what it finally holds: funds inside it are opened too.
 * Returns [{ holding, weight, path }], weight in percent of the outer fund.
 */
export function unfold(file, ticker, scale = 1, path = [normTicker(ticker)]) {
  const fund = file.fund(ticker);
  if (!fund) return [];
  const out = [];
  for (const h of fund.holdings) {
    const weight = h.weight * scale;
    const inner = h.ticker && h.kind === 'F' && path.length < MAX_DEPTH && !path.includes(h.ticker) && file.has(h.ticker);
    if (inner) {
      const rows = unfold(file, h.ticker, weight / 100, [...path, h.ticker]);
      for (const r of rows) out.push(r);
    } else out.push({ holding: h, weight, path });
  }
  return out;
}

/** Percent of two funds that is the same companies: the smaller weight of each, added up. */
export function overlap(file, a, b) {
  const sum = (t) => {
    const m = new Map();
    for (const r of unfold(file, t)) if (r.holding.kind !== 'C') m.set(r.holding.company, (m.get(r.holding.company) ?? 0) + r.weight);
    return m;
  };
  const x = sum(a);
  const y = sum(b);
  let shared = 0;
  let count = 0;
  for (const [k, w] of x) {
    const v = y.get(k);
    if (v > 0 && w > 0) { shared += Math.min(w, v); count++; }
  }
  return { percent: shared, companies: count };
}

/**
 * Everything you own, funds opened up. positions: [{ symbol, kind, value }].
 * Percentages are of `total` (the whole account, cash included).
 */
export function lookInside(positions, total, file) {
  const companies = new Map();
  const countries = new Map();
  const sectors = new Map();
  const kinds = new Map();
  const funds = [];
  const missing = [];
  const note = (h, value) => {
    add(kinds, KIND_NAMES[h.kind] ?? 'Other', () => ({ name: KIND_NAMES[h.kind] ?? 'Other', value: 0 }), value);
    if (h.kind === 'C') return;
    add(countries, h.country ?? '', () => ({ code: h.country, value: 0 }), value);
    if (h.kind === 'E') add(sectors, h.sector ?? '', () => ({ name: h.sector, value: 0 }), value);
  };
  const company = (key, h) => () => ({ symbol: h.ticker ?? null, name: h.name, kind: h.kind, direct: 0, viaFunds: 0, value: 0, via: new Map(), best: 0, key });

  for (const p of positions) {
    if (!(p.value > 0) || p.kind === 'crypto') continue;
    if (!file.has(p.symbol)) {
      if (p.kind === 'etf') { missing.push(p.symbol); continue; }
      const h = file.find(p.symbol) ?? { ticker: p.symbol, name: p.symbol, kind: 'E', country: null, sector: null };
      const r = add(companies, h.company ?? p.symbol, company(h.company ?? p.symbol, h), p.value);
      r.direct += p.value;
      r.held = p.symbol; // show the ticker you hold, not another share class
      note(h, p.value);
      continue;
    }
    const f = file.fund(p.symbol);
    funds.push({ symbol: p.symbol, name: f.name, date: f.date, fee: f.fee, kind: f.kind, covered: f.covered, notes: f.notes, exposures: f.exposures, value: p.value });
    for (const { holding: h, weight } of unfold(file, p.symbol)) {
      const v = (p.value * weight) / 100;
      note(h, v);
      if (h.kind === 'C') continue;
      const r = add(companies, h.company, company(h.company, h), v);
      r.viaFunds += v;
      if (v > r.best) { r.best = v; r.symbol = h.ticker ?? r.symbol; r.name = h.name; }
      const via = r.via.get(p.symbol) ?? { fund: p.symbol, value: 0, weight: 0 };
      via.value += v;
      via.weight += weight;
      r.via.set(p.symbol, via);
    }
  }
  const pct = (v) => (total > 0 ? (v / total) * 100 : 0);
  const ranked = (m) => [...m.values()].map((r) => ({ ...r, pct: pct(r.value) })).sort((a, b) => b.value - a.value);
  const rows = ranked(companies).map(({ best, held, key, value, via, ...r }) => ({
    ...r, symbol: held ?? r.symbol ?? r.name, total: value, via: [...via.values()].sort((a, b) => b.value - a.value),
  }));
  const priced = funds.filter((f) => f.fee != null);
  const pairs = [];
  for (let i = 0; i < funds.length; i++) {
    for (let j = i + 1; j < funds.length; j++) pairs.push({ a: funds[i].symbol, b: funds[j].symbol, ...overlap(file, funds[i].symbol, funds[j].symbol) });
  }
  return {
    rows, countries: ranked(countries), sectors: ranked(sectors), kinds: ranked(kinds), funds, missing,
    fees: { perYear: priced.reduce((n, f) => n + (f.value * f.fee) / 100, 0), known: priced.length, of: funds.length },
    overlaps: pairs.sort((a, b) => b.percent - a.percent),
    oldest: funds.map((f) => f.date).sort()[0] ?? null,
    newest: funds.map((f) => f.date).sort().at(-1) ?? null,
  };
}
