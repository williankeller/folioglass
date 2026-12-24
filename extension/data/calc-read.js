// Reads a question for Ask's calculator: splits it into words, and turns every
// word into something known (a holding, a group, a number, a period, a
// concept) or marks it unknown. Nothing is skipped silently: calculator.js
// only answers when the calculation it picked accounts for every word, because
// a confident wrong reading is worse than declining.
// Pure functions, no browser APIs.

import { KNOWN_ETFS } from './portfolio.js';
import { FILLER, CONCEPTS, GROUPS, NAMES, NOT_TICKERS, REAL_WORDS, WORDY_TICKERS } from './calc-words.js';
import { timeAt, TIME_WORDS } from './calc-time.js';

const NUMBER_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const MULTIPLIER = { k: 1e3, thousand: 1e3, grand: 1e3, m: 1e6, mm: 1e6, million: 1e6, mil: 1e6 };

// ---- Phrase tables (built once) ---------------------------------------------------

const PHRASES = new Map(); // phrase -> { type, value }
const add = (text, type, value) => { for (const p of text.split('|')) PHRASES.set(p, { type, value }); };
for (const [c, text] of Object.entries(CONCEPTS)) add(text, 'concept', c);
for (const [g, text] of Object.entries(GROUPS)) add(text, 'group', g);
for (const [syms, text] of Object.entries(NAMES)) for (const p of text.split('|')) if (!PHRASES.has(p)) PHRASES.set(p, { type: 'name', value: syms.split(' ') });

const TICKERS = new Set([...KNOWN_ETFS, ...Object.keys(NAMES).flatMap((k) => k.split(' '))]);
const VOCAB = new Set([...FILLER, ...TIME_WORDS, ...Object.keys(NUMBER_WORDS), ...Object.keys(MULTIPLIER), ...[...PHRASES.keys()].flatMap((p) => p.split(' '))]);
const MAX_PHRASE = Math.max(...[...PHRASES.keys()].map((p) => p.split(' ').length));

/** Whether a and b are within one edit (insert, delete, replace or swap of neighbours). */
export function oneEdit(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const x = a.slice(i, a.length - j);
  const y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}

/** A misspelled word -> the one word it must be, or null when it's a real word or could be several. */
function correct(word, extra) {
  if (word.length < 5 || REAL_WORDS.has(word) || !/^[a-z'-]+$/.test(word)) return null;
  const hits = [];
  for (const v of [...VOCAB, ...extra]) if (v.length >= 4 && v[0] === word[0] && oneEdit(word, v)) hits.push(v);
  if (!hits.length) return null;
  // "dividnd" is only "dividend"; "holdins" could be "holding" or "holdings", which mean the same.
  const meaning = (v) => { const p = PHRASES.get(v); return p ? `${p.type}:${p.value}` : FILLER.has(v) ? 'filler' : v; };
  return new Set(hits.map(meaning)).size === 1 ? hits[0] : null;
}

// ---- Words ---------------------------------------------------------------------------

const TOKEN = /\$?\d[\d,]*(?:\.\d+)?(?:\/\d+(?:\/\d+)?|-\d\d-\d\d)?(?:st|nd|rd|th)?(?:\s?%|(?:k|mm|m|x|wk)\b)?|\$?\.\d+%?|\$[A-Za-z][A-Za-z.]{0,5}|[#A-Za-z][A-Za-z0-9&'./-]*|[^\s\w]/g;

function tokenize(text) {
  const src = String(text).replace(/[\u2018\u2019\u0060]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, ' - ').replace(/\bS\s*&\s*P\b/gi, 's&p').replace(/\bP\s*&\s*L\b/gi, 'p&l').replace(/(\d)\s*-?\s*per\s*cent\b/gi, '$1%').replace(/(\d)\s+percent\b/gi, '$1%').replace(/(\d+)-(day|week|month|year)s?\b/gi, '$1 $2').replace(/\bcan't\b/gi, 'can not').replace(/\bcannot\b/gi, 'can not');
  const out = [];
  for (const m of src.matchAll(TOKEN)) {
    let raw = m[0];
    if (/^[^\w#]$/.test(raw)) {
      if (raw === '$' || '?!.,;:"()-*'.includes(raw)) { if (out.length) out.at(-1).stop = raw; continue; }
      out.push({ raw, low: raw === '+' ? 'and' : raw });
      continue;
    }
    raw = raw.replace(/[.'/-]+$/, (e) => (/^[A-Za-z]\.[A-Za-z]\.$/.test(raw) ? e : ''));
    const low = raw.toLowerCase();
    // "stocks/etfs" and "cash+crypto" are two words unless the pair is known.
    if (/^[a-z]+\/[a-z/]+$/.test(low) && !PHRASES.has(low)) { for (const p of raw.split('/')) if (p) out.push({ raw: p, low: p.toLowerCase() }); continue; }
    const own = low.match(/^(.+?)'(s|re|ve|ll|d|m)$/);
    if (own && !PHRASES.has(low)) {
      out.push({ raw: raw.slice(0, own[1].length), low: own[1] });
      // "I'd" and "I'll" ask about something that hasn't happened; "what's" is only "is".
      if (own[2] === 'll') out.push({ raw: 'will', low: 'will' });
      continue;
    }
    out.push({ raw, low });
  }
  return out;
}

const numberOf = (t) => {
  const m = t.low.match(/^(\$)?((?:\d[\d,]*)?(?:\.\d+)?)\s?(%|k|mm|m|x)?$/);
  if (!m || !m[2]) return null;
  const v = Number(m[2].replace(/,/g, '')) * (MULTIPLIER[m[3]] ?? 1);
  return Number.isFinite(v) ? { v, unit: m[1] ? 'usd' : m[3] === '%' ? 'pct' : m[3] === 'x' ? 'x' : 'plain' } : null;
};

/**
 * Reads a question. memory: { syms, group } from the previous answer, for "it".
 * Returns { text, tokens: [{ tag, text, ... }], tags, syms, groups, nums, time, times, unknown, corrections }.
 */
export function readQuestion(text, book, memory = null) {
  const words = tokenize(text);
  const letters = String(text).replace(/[^A-Za-z]/g, '');
  const shouting = words.length > 2 && letters.length > 6 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7;
  const held = new Map(book.symbols.map((s) => [s.toLowerCase(), s]));
  // Company names Robinhood shows for this user's holdings.
  const own = new Map();
  for (const [sym, n] of Object.entries(book.names ?? {})) {
    for (const name of [n.raw, n.clean]) {
      const p = name.toLowerCase().replace(/[^a-z0-9&' ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (p && !PHRASES.has(p) && !FILLER.has(p)) own.set(p, sym);
    }
  }
  const ownWords = [...own.keys()].flatMap((p) => p.split(' '));
  const known = new Set(ownWords);
  const corrections = [];

  const symbolFor = (w) => {
    if (/^\$[a-z]/i.test(w.raw)) return w.raw.slice(1).toUpperCase();
    const up = w.raw.toUpperCase();
    const caps = w.raw === up && /^[A-Z][A-Z0-9.]*$/.test(w.raw) && !shouting;
    if (held.has(w.low) && (caps || !WORDY_TICKERS.has(up)) && !(PHRASES.has(w.low) && !caps && PHRASES.get(w.low).type !== 'name')) return held.get(w.low);
    if (caps && w.raw.length >= 2 && TICKERS.has(up)) return up;
    if (caps && w.raw.length >= 2 && w.raw.length <= 5 && !NOT_TICKERS.has(up) && !PHRASES.has(w.low) && !FILLER.has(w.low)) return up;
    if (!caps && TICKERS.has(up) && !WORDY_TICKERS.has(up) && !PHRASES.has(w.low) && !FILLER.has(w.low)) return up;
    return null;
  };

  // Spelling first, so a fixed word can still be part of a phrase.
  for (const w of words) {
    if (!/^[a-z]/.test(w.low) || VOCAB.has(w.low) || known.has(w.low) || symbolFor(w)) continue;
    const fixed = correct(w.low, ownWords.filter((x) => x.length > 4));
    if (fixed) { corrections.push([w.raw, fixed]); w.low = fixed; w.raw = fixed; }
  }

  const lows = words.map((w) => w.low);
  const tokens = [];
  for (let i = 0; i < words.length;) {
    const w = words[i];
    let best = null; // { len, token }
    const offer = (len, token) => { if (!best || len > best.len) best = { len, token }; };

    const sym = symbolFor(w);
    if (sym) offer(1, { tag: 'SYM', symbol: sym, held: !!book.held(sym) });
    const tm = timeAt(lows, i, book.now);
    if (tm) offer(tm.len, { tag: 'TIME', time: tm.time });
    for (let len = Math.min(MAX_PHRASE, words.length - i); len >= 1; len--) {
      const phrase = lows.slice(i, i + len).join(' ');
      if (own.has(phrase)) offer(len, { tag: 'SYM', symbol: own.get(phrase), held: true });
      const p = PHRASES.get(phrase);
      if (!p) continue;
      if (p.type === 'concept') offer(len, { tag: p.value }); // FILL included
      else if (p.type === 'group') offer(len, { tag: 'GROUP', group: p.value });
      else {
        const mine = p.value.filter((s) => book.held(s));
        offer(len, { tag: 'SYM', symbol: mine[0] ?? p.value[0], held: mine.length > 0, ...(mine.length > 1 ? { also: mine.slice(1) } : {}) });
      }
      break;
    }
    if (!best) {
      let n = numberOf(w) ?? (NUMBER_WORDS[w.low] ? { v: NUMBER_WORDS[w.low], unit: 'plain' } : null);
      if (n) {
        let len = 1;
        const next = lows[i + 1];
        if (/^(thousand|grand|million|mil|hundred)$/.test(next ?? '') && n.v < 1000) { n = { ...n, v: n.v * (MULTIPLIER[next] ?? 100) }; len = 2; }
        if (/^(dollars?|bucks|usd)$/.test(lows[i + len] ?? '') && n.unit === 'plain') { n = { ...n, unit: 'usd' }; len++; }
        if (/^(percent|pct)$/.test(lows[i + len] ?? '') && n.unit === 'plain') { n = { ...n, unit: 'pct' }; len++; }
        if (/^(shares?|units?|coins?)$/.test(lows[i + len] ?? '') && n.unit === 'plain') { n = { ...n, unit: 'shares' }; len++; }
        best = { len, token: { tag: 'NUM', num: n } };
      } else if (FILLER.has(w.low)) best = { len: 1, token: { tag: 'FILL' } };
      else best = { len: 1, token: { tag: 'UNKNOWN' } };
    }
    tokens.push({ ...best.token, text: words.slice(i, i + best.len).map((x) => x.raw).join(' '), stop: words[i + best.len - 1].stop });
    i += best.len;
  }
  return finish({ text: String(text), tokens, corrections }, memory);
}

/** Resolves "it", drops redundant words ("NVDA stock") and collects the parts. */
function finish(q, memory) {
  let tokens = q.tokens.filter((t) => t.tag !== 'FILL');
  // "nvidia stock", "stock NVDA", "BTC crypto": the group word only describes the holding.
  tokens = tokens.filter((t, i) => !(t.tag === 'GROUP' && /^(stock|etf|fund|crypto|equity)$/i.test(t.text) && (tokens[i - 1]?.tag === 'SYM' || tokens[i + 1]?.tag === 'SYM')));
  const named = tokens.some((t) => t.tag === 'SYM' || t.tag === 'GROUP');
  q.resolved = null;
  tokens = tokens.flatMap((t) => {
    if (t.tag !== 'IT') return [t];
    if (named || tokens.some((x) => ['PORTFOLIO', 'HOLDINGS', 'CASH', 'DIVIDEND'].includes(x.tag))) return [];
    if (memory?.sym) { q.resolved = memory.sym; return [{ tag: 'SYM', symbol: memory.sym, held: true, text: t.text }]; }
    return [t];
  });
  // The same holding named twice is one holding.
  const seen = new Set();
  tokens = tokens.filter((t) => t.tag !== 'SYM' || (!seen.has(t.symbol) && seen.add(t.symbol)));
  q.tokens = tokens;
  q.syms = tokens.filter((t) => t.tag === 'SYM');
  q.groups = tokens.filter((t) => t.tag === 'GROUP').map((t) => t.group);
  q.nums = tokens.filter((t) => t.tag === 'NUM').map((t) => t.num);
  q.times = tokens.filter((t) => t.tag === 'TIME').map((t) => t.time);
  q.time = q.times[0] ?? null;
  q.unknown = tokens.filter((t) => t.tag === 'UNKNOWN').map((t) => t.text);
  q.tags = tokens.map((t) => t.tag).join(' ');
  const set = new Set(tokens.map((t) => t.tag));
  q.has = (...tags) => tags.some((t) => set.has(t));
  q.set = set;
  return q;
}
