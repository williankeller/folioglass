// Turns N-PORT rows into the short kinds the extension shows.

const CASHY = /\b(money market|treasury (obligations|securities|instruments)|govt? (cash|money)|government (cash|money|portfolio|obligations)|liquidity fund|cash management|cash reserves|institutional shares?|sweep|STIF|liquid reserves|cash sweep|cash collateral|securities lending)\b/i;

/** One kind letter per holding; see extension/data/funds.js for the list. */
export function kindOf(r) {
  const a = r.asset ?? '';
  if (r.deriv || /^D(CO|CR|E|FE|IR|O)$/.test(a)) return 'O';
  if (a === 'STIV' || a === 'RA') return 'C';
  if (/\b(bitcoin|ether(eum)?|solana)\b/i.test(`${r.name} ${r.title}`) && a !== 'DBT') return r.issuer === 'CORP' && a === 'EC' && !/trust|etf|fund/i.test(`${r.name} ${r.title}`) ? 'E' : 'Y';
  if (a === 'COMM') return 'A';
  if (a === 'LON') return 'L';
  if (/^ABS/.test(a)) return 'S';
  if (r.issuer === 'RF' || r.issuer === 'PF') return CASHY.test(`${r.name} ${r.title}`) ? 'C' : 'F';
  if (a === 'EC' || a === 'EP') return 'E';
  if (a === 'DBT' || a === 'SN') {
    if (/^(UST|USGA|USGSE|NUSS)$/.test(r.issuer)) return 'G';
    return r.issuer === 'MUN' ? 'M' : 'B';
  }
  return 'O';
}

/** What a derivative tracks and how much of it, in percent of the fund: { what, percent, type } or null. */
export function exposureOf(r, netAssets) {
  const d = r.deriv;
  if (!d || !d.notional || !netAssets || d.type === 'forward') return null;
  const short = /short/i.test(d.payoff ?? '') || (d.type === 'option' && /put/i.test(d.putOrCall ?? '') !== /written/i.test(d.writtenOrPur ?? ''));
  return { what: d.ref ?? r.title ?? r.name ?? 'Unnamed', percent: ((short ? -1 : 1) * Math.abs(d.notional) / netAssets) * 100, type: d.type };
}

/** A fund's kind in one word, from what it holds. */
export function fundKind(rows, exposures) {
  const by = {};
  for (const r of rows) by[r.kind] = (by[r.kind] ?? 0) + Math.max(0, r.pct ?? 0);
  const gross = exposures.filter((x) => x.type !== 'option').reduce((n, x) => n + Math.abs(x.percent), 0);
  if (gross > 60) return 'derivatives';
  if ((by.F ?? 0) > 50) return 'fund of funds';
  if ((by.A ?? 0) > 50) return 'commodity';
  if ((by.Y ?? 0) > 50) return 'crypto';
  const bonds = (by.B ?? 0) + (by.G ?? 0) + (by.M ?? 0) + (by.S ?? 0) + (by.L ?? 0);
  if ((by.E ?? 0) > 60) return exposures.some((x) => x.type === 'option' && x.percent < 0) ? 'option income' : 'stock';
  if (bonds > 50) return 'bond';
  return (by.C ?? 0) > 60 ? 'cash' : 'mixed';
}
