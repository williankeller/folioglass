// Builds the all-funds file from official SEC reports:
//   node pipeline/build.mjs --out DIR [--only VOO,SPY] [--limit N] [--cache DIR]
// Writes DIR/funds.json.gz and DIR/report.json (what is covered, missing and why).
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { get, refusals, USER_AGENT } from './lib/http.mjs';
import { filingsOf, listFunds } from './lib/edgar.mjs';
import { parseNport } from './lib/nport.mjs';
import { exposureOf, fundKind, kindOf } from './lib/classify.mjs';
import { tickersByCusip } from './lib/names.mjs';
import { pack } from './lib/pack.mjs';
import { openFunds } from '../extension/data/funds.js';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const outDir = arg('out', 'pipeline/out');
const opt = { cacheDir: arg('cache', 'pipeline/.cache'), maxAgeHours: Number(arg('max-age', 24)) };
const only = arg('only')?.toUpperCase().split(',');
const today = new Date().toISOString().slice(0, 10);

console.log(`Asking as: ${USER_AGENT}`);
let list = await listFunds(opt);
if (only) list = list.filter((f) => only.includes(f.ticker));
if (arg('limit')) list = list.slice(0, Number(arg('limit')));
const cusips = await tickersByCusip(opt);
console.log(`${list.length} exchange tickers; ${cusips.size} CUSIPs with a ticker`);

const bySeries = Map.groupBy(list, (f) => f.series);
const funds = [];
const missing = [];
const todo = [...bySeries];
async function worker() {
  for (let job; (job = todo.pop());) {
    const [series, classes] = job;
    const tickers = classes.map((c) => c.ticker);
    try {
      const [latest] = await filingsOf(series, opt);
      if (!latest) { missing.push({ tickers, why: 'no public N-PORT report' }); continue; }
      const doc = parseNport((await get(latest.url, { ...opt, maxAgeHours: Infinity })).toString('utf8'));
      if (doc.series && doc.series !== series) throw new Error(`report is for ${doc.series}`);
      if (!doc.rows.length) { missing.push({ tickers, why: 'report lists no holdings' }); continue; }
      const exposures = [];
      for (const r of doc.rows) {
        r.kind = kindOf(r);
        const hit = r.cusip && cusips.get(r.cusip);
        r.symbol = hit?.ticker ?? (r.country === 'US' && /^[A-Z][A-Z./ -]{0,6}$/.test(r.ticker ?? '') ? r.ticker : null);
        const x = exposureOf(r, doc.netAssets);
        if (x) exposures.push(x);
      }
      for (const ticker of tickers) {
        funds.push({ ticker, name: doc.name, date: doc.date, src: 'sec', kind: fundKind(doc.rows, exposures), exposures, rows: doc.rows, filed: latest.filed });
      }
    } catch (e) {
      missing.push({ tickers, why: e.message });
    }
    if (funds.length % 250 === 0) console.log(`${funds.length} read, ${todo.length} to go, ${missing.length} missing`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

if (!funds.length) { console.error('Nothing could be read.', refusals(), missing.slice(0, 5)); process.exit(1); }
funds.sort((a, b) => a.ticker.localeCompare(b.ticker));
const file = pack(funds, today);
openFunds(file); // refuse to write something the extension can't read
const gz = gzipSync(JSON.stringify(file), { level: 9 });
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'funds.json.gz'), gz);
const report = { built: today, funds: funds.length, holdings: funds.reduce((n, f) => n + f.rows.length, 0), securities: file.sec.n.length, bytes: gz.length, refusals: refusals(), missing };
await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log({ ...report, missing: missing.length });
