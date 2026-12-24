// Reads one SEC Form N-PORT report (primary_doc.xml) into plain rows.
// The XML is machine-written and flat, so small tag readers are enough and the
// pipeline stays dependency-free, like the rest of Folioglass.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

/** Text of the first <tag> in xml (any namespace prefix), or null. */
export function tag(xml, name) {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)</`));
  return m ? unescapeXml(m[1]).trim() : null;
}
const attr = (xml, name, key) => {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}\\s[^>]*?\\b${key}="([^"]*)"`));
  return m ? unescapeXml(m[1]).trim() : null;
};
const num = (s) => (s == null || s === '' || s === 'N/A' || s === 'XXXX' ? null : Number.isFinite(Number(s)) ? Number(s) : null);
const known = (s) => (s && !/^(n\/?a|none|null|0+|x+)$/i.test(s) ? s : null);

/** Report header: which fund, which date, how big. Works on the first few KB of a filing. */
export function parseHeader(xml) {
  return {
    cik: tag(xml, 'regCik')?.replace(/^0+/, '') ?? null,
    registrant: tag(xml, 'regName'),
    series: tag(xml, 'seriesId'),
    name: tag(xml, 'seriesName'),
    // repPdDate is the holdings date; repPdEnd is the fiscal year end.
    date: tag(xml, 'repPdDate'),
    netAssets: num(tag(xml, 'netAssets')),
  };
}

function derivative(xml) {
  const m = xml.match(/<(?:\w+:)?derivativeInfo>([\s\S]*?)<\/(?:\w+:)?derivativeInfo>/);
  if (!m) return null;
  const d = m[1];
  const type = d.match(/<(?:\w+:)?(futrDeriv|swapDeriv|optionSwaptionWarrantDeriv|fwdDeriv|othDeriv)\b/)?.[1] ?? 'othDeriv';
  const notional = num(tag(d, 'notionalAmt'));
  return {
    type: { futrDeriv: 'future', swapDeriv: 'swap', optionSwaptionWarrantDeriv: 'option', fwdDeriv: 'forward', othDeriv: 'other' }[type],
    payoff: tag(d, 'payOffProf'),
    notional,
    currency: attr(d, 'curCd', 'curCd') ?? tag(d, 'curCd'),
    // What it tracks: an index name, or the reference security.
    ref: known(tag(d, 'indexName')) ?? known(tag(d, 'issuerName')) ?? known(tag(d, 'issueTitle')),
    refIsin: known(attr(d, 'isin', 'value')),
    refTicker: known(attr(d, 'ticker', 'value')),
    putOrCall: tag(d, 'putOrCall'),
    writtenOrPur: tag(d, 'writtenOrPur'),
    delta: num(tag(d, 'delta')),
  };
}

/** The whole report: header plus one row per holding. pct is percent of net assets, as filed. */
export function parseNport(xml) {
  const head = parseHeader(xml);
  const rows = [];
  const re = /<(?:\w+:)?invstOrSec>([\s\S]*?)<\/(?:\w+:)?invstOrSec>/g;
  for (let m; (m = re.exec(xml));) {
    const all = m[1];
    const deriv = derivative(all);
    // Read the holding's own fields without the derivative's reference instrument.
    const x = deriv ? all.replace(/<(?:\w+:)?derivativeInfo>[\s\S]*?<\/(?:\w+:)?derivativeInfo>/, '') : all;
    const pct = num(tag(x, 'pctVal'));
    const value = num(tag(x, 'valUSD'));
    rows.push({
      name: known(tag(x, 'name')),
      title: known(tag(x, 'title')),
      lei: known(tag(x, 'lei')),
      cusip: known(tag(x, 'cusip')),
      isin: known(attr(x, 'isin', 'value')),
      ticker: known(attr(x, 'ticker', 'value')),
      value,
      pct: pct ?? (value != null && head.netAssets ? (value / head.netAssets) * 100 : null),
      side: tag(x, 'payoffProfile'),
      asset: tag(x, 'assetCat') ?? attr(x, 'assetConditional', 'assetCat') ?? 'OTHER',
      assetNote: attr(x, 'assetConditional', 'desc'),
      issuer: tag(x, 'issuerCat') ?? attr(x, 'issuerConditional', 'issuerCat') ?? 'OTHER',
      country: tag(x, 'invCountry'),
      cashCollateral: /<(?:\w+:)?isCashCollateral>Y/.test(x) || /<(?:\w+:)?cashCollateralCondition[^>]*isCashCollateral="Y"/.test(x),
      deriv,
    });
  }
  return { ...head, rows };
}
