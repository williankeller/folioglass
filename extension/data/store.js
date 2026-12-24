// Snapshot history in IndexedDB. The extension's pages and its service worker
// share this database (same origin), so the side panel, the hourly refresh and
// the Claude Code bridge all read and write the same history. It stays in this
// Chrome profile; nothing is sent anywhere.

import { toRecord, toPrune } from './history.js';

const DB = 'folioglass';
const VERSION = 3; // 2: adds DETAILS, 3: adds FUNDS
const STORE = 'snapshots'; // key: readAt (ms)
const DETAILS = 'details'; // Returns & income reads, key: readAt (ms)
const FUNDS = 'funds'; // the all-funds file, one record, key: 'file'

export const BLOCKED_MESSAGE = 'Folioglass’s saved history is busy with an older version of the extension. Reload Folioglass in chrome://extensions, then try again.';

let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    let blockedTimer = null;
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'readAt' });
      if (!d.objectStoreNames.contains(DETAILS)) d.createObjectStore(DETAILS, { keyPath: 'readAt' });
      if (!d.objectStoreNames.contains(FUNDS)) d.createObjectStore(FUNDS);
    };
    // An older copy of the extension (e.g. a background worker still running
    // the previous code) can hold the database at the old version and block the
    // upgrade indefinitely. Don't hang callers: give up after a few seconds.
    req.onblocked = () => {
      blockedTimer ??= setTimeout(() => { dbPromise = null; reject(new Error(BLOCKED_MESSAGE)); }, 4000);
    };
    req.onsuccess = () => {
      clearTimeout(blockedTimer);
      // Let a newer version (e.g. after an extension update) upgrade the database.
      req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
      resolve(req.result);
    };
    req.onerror = () => { clearTimeout(blockedTimer); dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function tx(mode, fn, name = STORE) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(name, mode);
    const store = t.objectStore(name);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const req = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

/** Saves a parsed snapshot and thins out old ones (see RETENTION). Returns the record. */
export async function saveSnapshot(snap, now = Date.now()) {
  const record = toRecord(snap);
  await tx('readwrite', (s) => s.put(record));
  const times = await tx('readonly', (s) => req(s.getAllKeys()));
  const prune = toPrune(times, now);
  if (prune.length) await tx('readwrite', (s) => { for (const t of prune) s.delete(t); });
  return record;
}

/** All records, oldest first (a year of history is a few hundred small records). */
export function allSnapshots() {
  return tx('readonly', (s) => req(s.getAll()));
}

export async function latestSnapshot() {
  return tx('readonly', (s) => new Promise((resolve, reject) => {
    const c = s.openCursor(null, 'prev');
    c.onsuccess = () => resolve(c.result?.value ?? null);
    c.onerror = () => reject(c.error);
  }));
}

export function countSnapshots() {
  return tx('readonly', (s) => req(s.count()));
}

export function clearSnapshots() {
  return tx('readwrite', (s) => s.clear());
}

// ---- Returns & income reads (per-holding returns, earnings dates, income) ------------
// Kept like snapshots: every read for 48 h, hourly for a week, daily for a year.

/** Saves a Returns & income read ({ readAt, holdings, income, warnings }) and thins out old ones. */
export async function saveDetails(record, now = Date.now()) {
  await tx('readwrite', (s) => s.put(record), DETAILS);
  const times = await tx('readonly', (s) => req(s.getAllKeys()), DETAILS);
  const prune = toPrune(times, now);
  if (prune.length) await tx('readwrite', (s) => { for (const t of prune) s.delete(t); }, DETAILS);
  return record;
}

export function latestDetails() {
  return tx('readonly', (s) => new Promise((resolve, reject) => {
    const c = s.openCursor(null, 'prev');
    c.onsuccess = () => resolve(c.result?.value ?? null);
    c.onerror = () => reject(c.error);
  }), DETAILS);
}

export function allDetails() {
  return tx('readonly', (s) => req(s.getAll()), DETAILS);
}

export function clearDetails() {
  return tx('readwrite', (s) => s.clear(), DETAILS);
}

/** The all-funds file as downloaded: { blob, savedAt, etag }, or null. */
export const savedFunds = () => tx('readonly', (s) => req(s.get('file')).then((r) => r ?? null), FUNDS);
export const saveFunds = (record) => tx('readwrite', (s) => { s.put(record, 'file'); }, FUNDS);
export const clearFunds = () => tx('readwrite', (s) => { s.delete('file'); }, FUNDS);
