// Polite downloading: one declared user agent, a minimum gap between requests
// to the same host, a few retries for hiccups, and an on-disk cache. A refusal
// (401, 403, 429) stops that host for the run: we never try to get around one.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const USER_AGENT = 'Folioglass (https://github.com/williankeller/folioglass)';
/**
 * The SEC only answers automated requests that declare a contact address
 * (sec.gov/developer). Whoever runs the pipeline sets it in the environment; it
 * goes to SEC hosts alone and is never logged or written to the output.
 */
const agentFor = (host) => {
  if (!/(^|\.)sec\.gov$/.test(host)) return USER_AGENT;
  const contact = process.env.FOLIOGLASS_SEC_CONTACT;
  if (!contact) throw new Error('Set FOLIOGLASS_SEC_CONTACT first: the SEC refuses requests without a contact address.');
  return `Folioglass ${contact}`;
};
const GAP_MS = { 'www.sec.gov': 150, 'data.sec.gov': 150 }; // the SEC allows 10 a second in total
const DEFAULT_GAP_MS = 400;

const next = new Map(); // host -> time of the next free slot
const refused = new Map(); // host -> why
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function slot(host) {
  const at = Math.max(Date.now(), next.get(host) ?? 0);
  next.set(host, at + (GAP_MS[host] ?? DEFAULT_GAP_MS));
  await wait(at - Date.now());
}

export const refusals = () => Object.fromEntries(refused);

/** Downloads url and returns a Buffer. maxAgeHours: reuse a cached copy up to this old. */
export async function get(url, { cacheDir = null, maxAgeHours = 24, headers = {}, method = 'GET', body = null, tries = 3 } = {}) {
  const { host } = new URL(url);
  const file = cacheDir && join(cacheDir, createHash('sha1').update(`${method} ${url} ${body ?? ''} ${headers.Range ?? ''}`).digest('hex'));
  if (file) {
    const s = await stat(file).catch(() => null);
    if (s && Date.now() - s.mtimeMs < maxAgeHours * 3600e3) return readFile(file);
  }
  const agent = agentFor(host);
  for (let i = 1; ; i++) {
    if (refused.has(host)) throw new Error(`${host} refused earlier: ${refused.get(host)}`);
    await slot(host);
    let res;
    try {
      res = await fetch(url, { method, body, headers: { 'User-Agent': agent, 'Accept-Encoding': 'gzip, deflate', ...headers }, signal: AbortSignal.timeout(120e3) });
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.cause?.code ?? e.message}`);
      await wait(1000 * 2 ** i);
      continue;
    }
    if ([401, 403, 429].includes(res.status)) {
      refused.set(host, `HTTP ${res.status}`);
      throw new Error(`${url}: HTTP ${res.status}`);
    }
    if (res.status >= 500 && i < tries) { await wait(1000 * 2 ** i); continue; }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (file) {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(`${file}.part`, buf);
      await rename(`${file}.part`, file);
    }
    return buf;
  }
}
