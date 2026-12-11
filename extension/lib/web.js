// Web research, the fetching side (opt-in, off by default). Talks only to
// Google News' RSS feed and Treasury.gov, with queries built by data/web.js.
// Works from the side panel and the service worker (both are extension pages
// with the optional host permission once the user turns it on).

import { WEB_ORIGINS, MARKET_QUERIES, isMarketHeadline, holdingQuery, googleNewsUrl, parseNewsRss, treasuryUrl, parseTreasury } from '../data/web.js';

const KEY = 'webResearch';
const TTL = 30 * 60e3; // headlines and yields are cached for 30 minutes
const cache = new Map();

/** Whether the user turned web research on and Chrome granted the two sites. */
export async function webEnabled() {
  const { [KEY]: on } = await chrome.storage.local.get(KEY);
  if (!on) return false;
  return chrome.permissions.contains({ origins: WEB_ORIGINS }).catch(() => false);
}

/** Turn on: asks Chrome for the two sites (must run from a click). Returns whether it's on. */
export async function enableWeb() {
  const granted = await chrome.permissions.request({ origins: WEB_ORIGINS }).catch(() => false);
  await chrome.storage.local.set({ [KEY]: !!granted });
  return !!granted;
}

/** Turn off and give the sites back. */
export async function disableWeb() {
  await chrome.storage.local.set({ [KEY]: false });
  await chrome.permissions.remove({ origins: WEB_ORIGINS }).catch(() => {});
  cache.clear();
}

async function getText(url, signal) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.text;
  // No cookies or referrer: the sites see a plain feed request.
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  const text = await res.text();
  cache.set(url, { at: Date.now(), text });
  return text;
}

/** Recent headlines about one holding: { query, items } (query shown to the user). */
export async function holdingNews(symbol, name = null, { limit = 5, signal } = {}) {
  const query = holdingQuery(symbol, name);
  if (!query) return { query: null, items: [] };
  return { query, items: parseNewsRss(await getText(googleNewsUrl(query), signal), { limit }) };
}

/** Market headlines from the fixed searches, merged: { queries, items }. */
export async function marketNews({ limit = 5, signal } = {}) {
  const lists = await Promise.all(MARKET_QUERIES.map((q) => getText(googleNewsUrl(q, 3), signal)
    .then((xml) => parseNewsRss(xml, { limit: 20, maxAgeDays: 3 }).filter((i) => isMarketHeadline(i.title))).catch(() => [])));
  // A few from each search, so both the market and the Fed show.
  const each = Math.ceil(limit / lists.length);
  const seen = new Set();
  const items = lists.flatMap((l) => l.slice(0, each)).filter((i) => !seen.has(i.title) && seen.add(i.title))
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0)).slice(0, limit);
  return { queries: MARKET_QUERIES, items };
}

/** The latest 10-year Treasury yield: { date, tenYear } or null (tries last month too, early in a month). */
export async function tenYearYield({ signal } = {}) {
  const now = Date.now();
  const months = [now, new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 0).getTime()];
  for (const t of months) {
    const y = parseTreasury(await getText(treasuryUrl(t), signal).catch(() => ''));
    if (y) return y;
  }
  return null;
}
