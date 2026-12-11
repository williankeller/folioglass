// Web research parsing: Google News RSS and Treasury.gov XML (made-up items in the real formats).
import test from 'node:test';
import assert from 'node:assert/strict';
import { holdingQuery, cleanName, googleNewsUrl, parseNewsRss, parseTreasury, treasuryUrl, ageLabel } from '../../extension/data/web.js';

const now = Date.parse('2026-12-11T15:00:00Z');
const item = (title, source, date) => `<item><title>${title} - ${source}</title><link>https://news.google.com/rss/articles/ABC?oc=5</link>`
  + `<guid isPermaLink="false">ABC</guid><pubDate>${new Date(date).toUTCString()}</pubDate>`
  + `<description>&lt;a href="x"&gt;${title}&lt;/a&gt;</description><source url="https://example.com">${source}</source></item>`;
const rss = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rss version="2.0"><channel><title>x</title>`
  + item('Example Co raises its quarterly dividend', 'Example Wire', now - 5 * 3600e3)
  + item('Example Co (EXM) Stock Price Today | Quotes &amp; News', 'Quote Site', now - 3600e3)
  + item('Example Co raises its quarterly dividend', 'Another Wire', now - 6 * 3600e3)
  + item('Analysts weigh Example Co &amp; rates', 'Example Daily', now - 2 * 86400e3)
  + item('Old story about Example Co', 'Example Daily', now - 30 * 86400e3)
  + '</channel></rss>';

test('queries are built by code from the ticker and a cleaned company name only', () => {
  assert.equal(cleanName('Coca-Cola Co'), 'Coca-Cola');
  assert.equal(cleanName('Realty Income Corporation'), 'Realty Income');
  assert.equal(cleanName('<script>'), null);
  assert.equal(holdingQuery('ko', 'Coca-Cola Co'), '"Coca-Cola" KO stock');
  assert.equal(holdingQuery('O'), 'O stock');
  assert.equal(holdingQuery('not a ticker!'), null);
  assert.match(googleNewsUrl('"Coca-Cola" KO stock'), /^https:\/\/news\.google\.com\/rss\/search\?q=%22Coca-Cola%22%20KO%20stock%20when%3A7d&hl=en-US/);
});

test('RSS: source suffix stripped, entities decoded, quote pages, duplicates and old items dropped, newest first', () => {
  const items = parseNewsRss(rss, { now });
  assert.deepEqual(items.map((i) => [i.title, i.source]), [
    ['Example Co raises its quarterly dividend', 'Example Wire'],
    ['Analysts weigh Example Co & rates', 'Example Daily'],
  ]);
  assert.equal(items[0].link, 'https://news.google.com/rss/articles/ABC?oc=5');
  assert.equal(ageLabel(items[0].date, now), '5h ago');
  assert.deepEqual(parseNewsRss('not xml'), []);
});

test('Treasury: the latest 10-year yield in the month', () => {
  const entry = (d, ten) => `<entry><content type="application/xml"><m:properties><d:Id m:type="Edm.Int32">1</d:Id>`
    + `<d:NEW_DATE m:type="Edm.DateTime">${d}T00:00:00</d:NEW_DATE><d:BC_1MONTH m:type="Edm.Double">4.30</d:BC_1MONTH>`
    + `<d:BC_10YEAR m:type="Edm.Double">${ten}</d:BC_10YEAR></m:properties></content></entry>`;
  const xml = `<feed>${entry('2026-12-09', '4.92')}${entry('2026-12-10', '4.93')}${entry('2026-12-01', '4.80')}</feed>`;
  assert.deepEqual(parseTreasury(xml), { date: '2026-12-10', tenYear: 4.93 });
  assert.equal(parseTreasury('<feed></feed>'), null);
  assert.match(treasuryUrl(new Date(2026, 11, 11).getTime()), /field_tdr_date_value_month=202612$/);
});

test('market headlines: the market as a whole, not one stock', async () => {
  const { isMarketHeadline } = await import('../../extension/data/web.js');
  assert.equal(isMarketHeadline('The S&P 500 sinks 2.9% as inflation stays high'), true);
  assert.equal(isMarketHeadline('Fed raises rates again and plans for more'), true);
  assert.equal(isMarketHeadline('Why is Chevron stock sliding today?'), false);
  assert.equal(isMarketHeadline('Example Co reshuffles its leadership'), false);
});

test('a title that repeats its source loses it', () => {
  const x = `<rss><channel><item><title>Rates and the CPI report | Example Wire - Example Wire</title><source url="https://example.com">Example Wire</source>`
    + `<pubDate>${new Date(now - 3600e3).toUTCString()}</pubDate></item></channel></rss>`;
  assert.equal(parseNewsRss(x, { now })[0].title, 'Rates and the CPI report');
});
