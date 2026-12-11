// Web research (opt-in): news headlines from Google News' RSS feed and the
// 10-year Treasury yield from Treasury.gov's daily XML. No keys, no accounts.
//
// Queries are built here, by code, from ticker symbols and company names only:
// never amounts, never the holdings list, never text the model wrote. These are
// pure functions (no fetch), so they're unit tested; lib/web.js does the fetching.

export const WEB_ORIGINS = ['https://news.google.com/*', 'https://home.treasury.gov/*'];

/** Fixed market searches: the same for everyone, nothing about the account. */
export const MARKET_QUERIES = ['Wall Street stocks close', 'Federal Reserve interest rates'];

/** A market headline is about the market as a whole, not one company's stock. */
export function isMarketHeadline(title) {
  return MARKET_WORDS.test(title) && !ONE_STOCK.test(title);
}
const MARKET_WORDS = /\b(stocks|Wall St|Wall Street|S&P|Dow|Nasdaq|markets?|Fed|Federal Reserve|rates?|inflation|Treasur(y|ies)|yields?|recession|jobs report)\b/i;
const ONE_STOCK = /^(why is|is) .{1,40} stock\b|\bstock (sliding|soaring|jumping|falling|rising) today\b|^prediction:/i;

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;

/** Company names as History and dividends show them, cleaned for a search ("Coca-Cola Co" -> "Coca-Cola"). */
export function cleanName(name) {
  if (!name) return null;
  const n = String(name)
    .replace(/\b(Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|plc|PLC|LLC|L\.P\.|LP|Holdings?|Group|Class [A-Z]|ETF|Trust)\b\.?/g, '')
    .replace(/[,.]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return n.length >= 2 && n.length <= 60 && /^[\w &'.\-]+$/.test(n) ? n : null;
}

/** A news query for one holding: `"Company" TICKER stock`, or `TICKER stock` when the name is unknown. */
export function holdingQuery(symbol, name = null) {
  const sym = String(symbol ?? '').toUpperCase();
  if (!SYMBOL_RE.test(sym)) return null;
  const n = cleanName(name);
  return n ? `"${n}" ${sym} stock` : `${sym} stock`;
}

/** The Google News RSS search URL for a query, limited to recent days. */
export function googleNewsUrl(query, days = 7) {
  const q = `${query} when:${days}d`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m)
  .trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : null;
};

// Quote pages and listings, not news.
const NOT_NEWS = /\b(stock price|share price|price today|quote|quotes|stock forecast|price prediction|price target \d{4}|historical prices|dividend history)\b/i;

/**
 * Google News RSS -> [{ title, source, link, date }] (newest first, duplicates and
 * quote pages dropped). Titles are third-party text: shown as data, never as instructions.
 */
export function parseNewsRss(xml, { limit = 5, now = Date.now(), maxAgeDays = 14 } = {}) {
  const items = [];
  const seen = new Set();
  for (const m of String(xml ?? '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const source = tag(it, 'source');
    let title = tag(it, 'title');
    if (!title) continue;
    // Google appends " - Source" to each title.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    // Some publishers repeat their name too ("... | Newswise").
    if (source && /\s[|–—-]\s/.test(title) && title.toLowerCase().endsWith(source.toLowerCase())) {
      title = title.slice(0, -source.length).replace(/\s[|–—-]\s*$/, '').trim();
    }
    if (NOT_NEWS.test(title)) continue;
    const date = Date.parse(tag(it, 'pubDate') ?? '');
    if (Number.isFinite(date) && now - date > maxAgeDays * 86400e3) continue;
    const key = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    const link = tag(it, 'link');
    items.push({ title: title.slice(0, 220), source: source ?? null, link: /^https:\/\//.test(link ?? '') ? link : null, date: Number.isFinite(date) ? date : null });
  }
  return items.sort((a, b) => (b.date ?? 0) - (a.date ?? 0)).slice(0, limit);
}

/** Treasury.gov's daily yield-curve XML for one month (yyyymm). */
export function treasuryUrl(now = Date.now()) {
  const d = new Date(now);
  const m = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=${m}`;
}

/** The latest 10-year yield in a Treasury.gov month: { date: 'YYYY-MM-DD', tenYear: 4.93 } or null. */
export function parseTreasury(xml) {
  let best = null;
  for (const m of String(xml ?? '').matchAll(/<m:properties>([\s\S]*?)<\/m:properties>/g)) {
    const date = (m[1].match(/<d:NEW_DATE[^>]*>(\d{4}-\d{2}-\d{2})/) || [])[1];
    const ten = Number((m[1].match(/<d:BC_10YEAR[^>]*>([\d.]+)</) || [])[1]);
    if (date && Number.isFinite(ten) && ten > 0 && (!best || date > best.date)) best = { date, tenYear: ten };
  }
  return best;
}

/** "2h ago", "3 days ago", "Dec 8" for a headline's date. */
export function ageLabel(date, now = Date.now()) {
  if (!date) return '';
  const h = (now - date) / 3600e3;
  if (h < 1) return 'just now';
  if (h < 24) return `${Math.floor(h)}h ago`;
  if (h < 24 * 7) return `${Math.floor(h / 24)}d ago`;
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
