// Packs funds into the one file the extension reads (format: extension/data/funds.js).
import { normTicker } from '../../extension/data/funds.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Which line this is, across funds: the same security must get the same entry. */
const keyOf = (r) => r.cusip ?? r.isin ?? `${r.lei ?? ''}|${clean(r.name).toUpperCase()}|${clean(r.title).toUpperCase()}`;

/**
 * funds: [{ ticker, name, date, fee, kind, src, notes, exposures, rows }], rows as
 * parseNport gives them plus { kind, symbol, sector }. Returns the file's object.
 */
export function pack(funds, built) {
  const countries = [];
  const sectors = [];
  const index = (list, v) => { if (!v) return -1; const i = list.indexOf(v); return i >= 0 ? i : list.push(v) - 1; };
  const sec = { t: [], n: [], c: [], s: [], k: '', g: [] };
  const kinds = [];
  const ids = new Map();
  const companies = new Map(); // legal entity -> first security

  const idFor = (r) => {
    const key = `${r.kind}|${keyOf(r)}`;
    if (ids.has(key)) return ids.get(key);
    const id = sec.n.length;
    ids.set(key, id);
    const debt = 'BGMSL'.includes(r.kind);
    sec.t.push(r.symbol && !debt ? normTicker(r.symbol) : '');
    // A bond's title carries its rate and date; a stock's name is enough.
    sec.n.push(clean(debt && r.title ? r.title : r.name ?? r.title ?? 'Unnamed'));
    sec.c.push(index(countries, r.country));
    sec.s.push(index(sectors, r.sector));
    kinds.push(r.kind);
    const entity = r.kind === 'F' ? null : r.lei;
    if (entity && !companies.has(entity)) companies.set(entity, id);
    sec.g.push(entity ? companies.get(entity) : id);
    return id;
  };

  const out = funds.map((f) => {
    const sums = new Map();
    for (const r of f.rows) if (r.pct) { const id = idFor(r); sums.set(id, (sums.get(id) ?? 0) + r.pct); }
    const list = [...sums].sort((a, b) => a[0] - b[0]);
    let last = 0;
    const o = { t: f.ticker, n: clean(f.name), d: f.date, f: f.fee ?? null, k: f.kind, src: f.src, h: list.map(([id]) => { const d = id - last; last = id; return d; }), w: list.map(([, w]) => Math.round(w * 1000)) };
    if (f.exposures?.length) o.x = f.exposures.map((x) => [clean(x.what), Math.round(x.percent * 100) / 100, x.type]);
    if (f.notes?.length) o.note = f.notes;
    return o;
  });
  sec.k = kinds.join('');
  return { v: 1, built, countries, sectors, sec, funds: out };
}
