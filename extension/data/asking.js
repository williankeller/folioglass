// Answers a question with Ask's calculator, reading what it needs on the way:
// the home page when the saved numbers are missing or old, a stock's chart
// period, and (only when the user said yes, it takes a while) Returns &
// income. Each read happens at most once per question. The reads are passed in,
// so this has no browser APIs and is unit tested.

import { calculate, makeBook } from './calculator.js';
import { readQuestion } from './calc-read.js';
import { plain as inPlainWords } from './calc-phrase.js';

export const FRESH_MS = 5 * 60e3; // the same as Snapshot's numbers for the model
const JUST_READ_MS = 10 * 60e3;

/**
 * A Returns & income read next to the current home page: a holding whose share
 * count changed since (or that's gone) no longer has a known cost or return, so
 * its position is left out and the calculator asks for a new read.
 */
export function currentDetails(details, snap) {
  if (!details?.holdings || !snap) return details;
  const now = new Map(snap.positions.map((p) => [p.symbol, p.quantity]));
  const holdings = Object.fromEntries(Object.entries(details.holdings).map(([sym, h]) => {
    const shares = h.position?.shares;
    const held = now.get(sym);
    const recent = Math.abs(snap.readAt - (h.positionAt ?? details.readAt)) < JUST_READ_MS; // display rounding, not a trade
    const same = held != null && (shares == null || recent || Math.abs(held - shares) <= Math.max(held, shares) * 0.001);
    return [sym, same ? h : { ...h, position: null }];
  }));
  return { ...details, holdings };
}

/** Whether a declined part is one a model can help with (explaining, not calculating). */
export function isForModel(part, book, memory = null) {
  if (part.status === 'answered' || part.id || part.need || part.readings) return false;
  if (['advice', 'unknown-words', 'unclear'].includes(part.code)) return true;
  const q = readQuestion(inPlainWords(part.question), book, memory);
  return q.has('WHY', 'NEWS') || (q.has('STATS') && q.syms.length === 1); // P/E of one stock is on its page
}

/** What the numbers behind an answer can't vouch for, as sentences to show with it. */
export function doubts({ snap, homeWarnings = [], details }, used, parts) {
  const out = [...homeWarnings];
  if (!out.length && snap?.coverage != null && Math.abs(1 - snap.coverage) > 0.03) {
    out.push(`Your holdings plus cash add up to ${(snap.coverage * 100).toFixed(1)}% of Robinhood’s account value, so the list may be incomplete.`);
  }
  // Warnings from Returns & income, only for the pages this answer used.
  const about = new Set(parts.map((p) => p.memory?.sym).filter(Boolean));
  for (const w of details?.warnings ?? []) {
    const page = w.split(':')[0];
    if (page === 'History' ? used.has('activity') : used.has('returns') && (!about.size || about.has(page))) out.push(w);
  }
  return out;
}

/**
 * numbers(): what's saved now, { snap, records, details, targets, homeWarnings }.
 * reads: { home(), chart(symbol, period), details() }. Each resolves to null, or
 *   to a problem in words; chart() resolves to { amount, pct, label } or null.
 *   They reject with AbortError when the user stops.
 * charts: chart periods already read, { 'KO:1Y': {...} | null }; added to here.
 * mayReadDetails: the user agreed to the long read.
 * Returns { ...calculate()'s result, book, snap, details, used, problems,
 *   doubts, tried, detailsNeeded, stale }.
 */
export async function workOut(question, { memory = null, numbers, reads, charts = {}, mayReadDetails = false, now = Date.now }) {
  const tried = new Set();
  const problems = [];
  const run = () => {
    const n = numbers();
    const details = currentDetails(n.details, n.snap);
    const used = new Set();
    const plain = makeBook({ ...n, details, charts: { ...charts, canRead: true }, now: now() });
    const book = new Proxy(plain, { get: (b, k) => { if (k === 'quiet') return b; used.add(k); return b[k]; } });
    const result = calculate(question, book, memory);
    return { result, n, details, used, book: plain };
  };
  const isStale = (snap) => !snap || now() - snap.readAt > FRESH_MS;

  let cur = run();
  for (;;) {
    const { parts } = cur.result;
    const needs = parts.map((p) => p.need).filter(Boolean);
    // Old numbers only matter when a calculation was picked: "should I sell?" needs no reading.
    const usesNumbers = parts.some((p) => p.status === 'answered' || p.id || p.need);
    const chart = needs.map((x) => x.chart).find((c) => c && !tried.has(`chart:${c.symbol}:${c.period}`));
    if (!tried.has('home') && usesNumbers && (needs.some((x) => x.home) || isStale(cur.n.snap))) {
      tried.add('home');
      const problem = await reads.home();
      if (problem) problems.push(problem);
    } else if (chart) {
      const key = `${chart.symbol}:${chart.period}`;
      tried.add(`chart:${key}`);
      charts[key] = await reads.chart(chart.symbol, chart.period);
      if (!charts[key]) problems.push(`Robinhood’s ${chart.period} chart for ${chart.symbol} couldn’t be read.`);
    } else if (mayReadDetails && !tried.has('details') && cur.n.snap) {
      tried.add('details');
      const problem = await reads.details();
      if (problem) problems.push(problem);
    } else break;
    cur = run();
  }
  const { result, n, details, used, book } = cur;
  return {
    ...result, book, snap: n.snap, details, used, problems, tried,
    doubts: doubts({ ...n, details }, used, result.parts.filter((p) => p.status === 'answered')),
    detailsNeeded: !tried.has('details') && result.parts.some((p) => p.need?.details),
    stale: isStale(n.snap),
  };
}

/** What "it" means after this question: the one holding it was about, or nothing if it named several. */
export function nextMemory(result, book, memory = null) {
  if (result.status === 'answered') return result.memory ?? null;
  const { syms } = readQuestion(inPlainWords(result.question), book, memory);
  if (!syms.length) return result.memory ?? memory;
  return syms.length === 1 ? { sym: syms[0].symbol } : null;
}
