// SEC EDGAR: which funds exist, and each one's latest public N-PORT report.
import { get } from './http.mjs';

const json = async (url, opt) => JSON.parse((await get(url, opt)).toString('utf8'));

/** Funds with an exchange ticker: [{ cik, series, classId, ticker }]. Mutual fund tickers are five letters ending in X. */
export async function listFunds(opt) {
  const d = await json('https://www.sec.gov/files/company_tickers_mf.json', opt);
  const at = Object.fromEntries(d.fields.map((f, i) => [f, i]));
  return d.data
    .map((r) => ({ cik: String(r[at.cik]), series: r[at.seriesId], classId: r[at.classId], ticker: String(r[at.symbol]).toUpperCase() }))
    .filter((r) => r.ticker && !/^[A-Z]{4}X$/.test(r.ticker));
}

/** Latest N-PORT filings of one series, newest first: [{ accession, filed, url }]. */
export async function filingsOf(series, opt) {
  const xml = (await get(`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${series}&type=NPORT-P&dateb=&owner=include&count=10&output=atom`, opt)).toString('utf8');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const pick = (t) => e.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1] ?? null;
    const href = pick('filing-href');
    return { accession: pick('accession-number'), filed: pick('filing-date'), form: pick('filing-type'), url: href?.replace(/[^/]+$/, 'primary_doc.xml') ?? null };
  }).filter((f) => f.url && /^NPORT-P/.test(f.form ?? ''));
}
