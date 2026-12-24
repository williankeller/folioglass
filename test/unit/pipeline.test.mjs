// The holdings pipeline's pure parts, on a made-up N-PORT report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNport } from '../../pipeline/lib/nport.mjs';
import { kindOf, exposureOf, fundKind } from '../../pipeline/lib/classify.mjs';
import { pack } from '../../pipeline/lib/pack.mjs';
import { parseCsv } from '../../pipeline/lib/tables.mjs';
import { readFails, failsUrls } from '../../pipeline/lib/names.mjs';
import { openFunds } from '../../extension/data/funds.js';

const holding = (o) => `<invstOrSec><name>${o.name}</name><lei>${o.lei ?? 'N/A'}</lei><title>${o.title ?? o.name}</title><cusip>${o.cusip ?? 'N/A'}</cusip>
<identifiers>${o.isin ? `<isin value="${o.isin}"/>` : ''}</identifiers><balance>1</balance><units>NS</units><curCd>USD</curCd><valUSD>${o.value}</valUSD><pctVal>${o.pct}</pctVal>
<payoffProfile>Long</payoffProfile><assetCat>${o.asset ?? 'EC'}</assetCat><issuerCat>${o.issuer ?? 'CORP'}</issuerCat><invCountry>${o.country ?? 'US'}</invCountry>${o.extra ?? ''}</invstOrSec>`;
const report = `<?xml version="1.0"?><edgarSubmission xmlns="http://www.sec.gov/edgar/nport"><formData><genInfo><regName>Made Up Trust</regName><regCik>0000123456</regCik>
<seriesName>Made Up &amp; Co ETF</seriesName><seriesId>S000000001</seriesId><repPdEnd>2026-12-31</repPdEnd><repPdDate>2026-09-30</repPdDate></genInfo>
<fundInfo><netAssets>1000.0</netAssets></fundInfo><invstOrSecs>
${holding({ name: 'Aaa Inc', lei: 'LEIAAA', cusip: '111111111', value: 600, pct: 60 })}
${holding({ name: 'Aaa Inc', title: 'Aaa Inc 5% 2030', lei: 'LEIAAA', cusip: '111111AB1', value: 300, pct: 30, asset: 'DBT' })}
${holding({ name: 'Bank One', value: 5, pct: 0.5, asset: 'DE', extra: `<derivativeInfo><swapDeriv derivCat="SWP"><descRefInstrmnt><indexBasketInfo><indexName>Made Up 100 Index</indexName></indexBasketInfo></descRefInstrmnt><payOffProf>Long</payOffProf><notionalAmt>2000</notionalAmt></swapDeriv></derivativeInfo>` })}
</invstOrSecs></formData></edgarSubmission>`;

test('N-PORT: the holdings date is repPdDate, not the fiscal year end', () => {
  const d = parseNport(report);
  assert.equal(d.date, '2026-09-30');
  assert.equal(d.name, 'Made Up & Co ETF');
  assert.equal(d.cik, '123456');
  assert.equal(d.rows.length, 3);
  assert.equal(d.rows[0].isin, null);
});

test('swaps are reported as exposure, and kinds follow the report', () => {
  const d = parseNport(report);
  assert.deepEqual(d.rows.map(kindOf), ['E', 'B', 'O']);
  assert.deepEqual(exposureOf(d.rows[2], d.netAssets), { what: 'Made Up 100 Index', percent: 200, type: 'swap' });
  assert.equal(fundKind(d.rows.map((r) => ({ ...r, kind: kindOf(r) })), [exposureOf(d.rows[2], d.netAssets)]), 'derivatives');
});

test('packed funds open in the extension, with a company’s stock and bonds linked and no CUSIPs inside', () => {
  const d = parseNport(report);
  for (const r of d.rows) { r.kind = kindOf(r); r.symbol = r.kind === 'E' ? 'AAA' : null; }
  const file = pack([{ ticker: 'MADE', name: d.name, date: d.date, kind: 'stock', src: 'sec', rows: d.rows }], '2026-12-01');
  assert.ok(!JSON.stringify(file).includes('111111'));
  const [stock, bond] = openFunds(file).fund('MADE').holdings;
  assert.equal(stock.ticker, 'AAA');
  assert.equal(bond.name, 'Aaa Inc 5% 2030');
  assert.equal(stock.company, bond.company);
});

test('fails-to-deliver lines map CUSIPs to the newest ticker', () => {
  const m = readFails('SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20260102|111111111|OLD|5|AAA INC|1.0\n20261102|111111111|AAA|5|AAA INC|1.0\nTrailer record count 2');
  assert.equal(m.get('111111111').ticker, 'AAA');
  assert.match(failsUrls(new Date('2026-01-15'), 4)[3], /cnsfails202512a\.zip$/);
});

test('CSV cells keep quoted commas', () => {
  assert.deepEqual(parseCsv('a,"b, ""c""",d\n1,2,3'), [['a', 'b, "c"', 'd'], ['1', '2', '3']]);
});
