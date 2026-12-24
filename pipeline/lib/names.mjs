// CUSIP to ticker, from the SEC's own fails-to-deliver files (public records
// that list CUSIP, symbol and company for most US-traded securities). CUSIPs
// are licensed, so they are used here to match and never written to the output.
import { get } from './http.mjs';
import { unzip } from './tables.mjs';

export function readFails(text, into = new Map()) {
  for (const line of text.split('\n')) {
    const [date, cusip, symbol, , name] = line.split('|');
    if (/^\d{8}$/.test(date) && cusip?.length === 9 && symbol) {
      const old = into.get(cusip);
      if (!old || old.date <= date) into.set(cusip, { ticker: symbol, name: name?.trim(), date });
    }
  }
  return into;
}

/** File names run cnsfails202611a.zip (first half) and b (second half). */
export function failsUrls(now = new Date(), halves = 12) {
  const out = [];
  for (let m = 0; out.length < halves; m++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
    const ym = d.toISOString().slice(0, 7).replace('-', '');
    out.push(...['b', 'a'].map((h) => `https://www.sec.gov/files/data/fails-deliver-data/cnsfails${ym}${h}.zip`));
  }
  return out;
}

export async function tickersByCusip(opt, now) {
  const map = new Map();
  let read = 0;
  for (const url of failsUrls(now)) {
    const buf = await get(url, { ...opt, maxAgeHours: 24 * 30 }).catch((e) => { if (/HTTP 404/.test(e.message)) return null; throw e; });
    if (!buf) continue; // the newest halves aren't out yet
    for (const file of unzip(buf).values()) readFails(file().toString('latin1'), map);
    read++;
  }
  if (!read) throw new Error('no fails-to-deliver file could be read');
  return map;
}
