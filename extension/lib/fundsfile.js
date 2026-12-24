// The all-funds file: loading, refreshing and removing it (opt-in, off by
// default). The whole file is downloaded for everyone alike, so the download
// says nothing about which funds you own. Used by the side panel and the
// service worker.

import { openFunds } from '../data/funds.js';
import { useFundsFile } from '../data/etfs.js';
import { setFundTickers } from '../data/portfolio.js';
import { savedFunds, saveFunds, clearFunds } from '../data/store.js';

/** Where the refreshed file is published. Empty until the project has picked a host. */
export const FUNDS_URL = '';
const KEY = 'fundsFile'; // chrome.storage.local: refresh automatically?
const REFRESH_MS = 24 * 3600e3;

async function read(blob) {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const zipped = head[0] === 0x1f && head[1] === 0x8b;
  const stream = zipped ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
  return openFunds(JSON.parse(await new Response(stream).text()));
}

function use(file) {
  useFundsFile(file);
  setFundTickers(file ? file.tickers() : []);
  return file;
}

let current = { savedAt: null, file: null };

/** Loads the saved file, if any (again only if it changed). Returns the opened file or null. */
export async function loadFunds() {
  const saved = await savedFunds();
  if ((saved?.savedAt ?? null) !== current.savedAt) {
    current = { savedAt: saved?.savedAt ?? null, file: saved ? await read(saved.blob) : null };
  }
  return use(current.file);
}

/** Checks a file, then saves and uses it. A bad file changes nothing. */
export async function installFunds(blob, extra = {}) {
  const file = await read(blob);
  const savedAt = Date.now();
  await saveFunds({ blob, savedAt, ...extra });
  current = { savedAt, file };
  return use(file);
}

export async function removeFunds() {
  await chrome.storage.local.set({ [KEY]: false });
  await clearFunds();
  current = { savedAt: null, file: null };
  use(null);
}

export const autoRefresh = async () => !!(await chrome.storage.local.get(KEY))[KEY];
export const setAutoRefresh = (on) => chrome.storage.local.set({ [KEY]: !!on });

/** Downloads a newer file if refreshing is on and a day has passed. Returns the new file or null. */
export async function refreshFunds({ force = false } = {}) {
  if (!FUNDS_URL || !(await autoRefresh())) return null;
  const saved = await savedFunds();
  if (!force && saved && Date.now() - (saved.checkedAt ?? saved.savedAt) < REFRESH_MS) return null;
  const res = await fetch(FUNDS_URL, {
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', headers: saved?.etag ? { 'If-None-Match': saved.etag } : {},
  });
  if (res.status === 304) { await saveFunds({ ...saved, checkedAt: Date.now() }); return null; }
  if (!res.ok) throw new Error(`The holdings file could not be downloaded (${res.status}).`);
  return installFunds(await res.blob(), { etag: res.headers.get('etag'), checkedAt: Date.now() });
}
