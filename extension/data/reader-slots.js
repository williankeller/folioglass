// The first step of reading a question reader.js's way: takes the holdings,
// numbers and periods out of it, and leaves the wording. "How much did nividia
// make me in october?" -> "how much did {SYM} make me {TIME}?" with SYM = NVDA
// and TIME = "in october". The reading itself is calc-read.js's; this only puts
// it together, is not put off by words it doesn't know, and tries harder on a
// misspelled company you hold. Pure functions, no browser APIs.

import { readQuestion, edits } from './calc-read.js';
import { NAMES } from './calc-words.js';
import { KNOWN_ETFS } from './portfolio.js';

/** Words that point back at the question before. */
const POINTS = /\b(?:it|its|that|this|those|them|these|they|there|then|same|ones?|both|either)\b/;

/** How a word sounds, roughly: "dizney" and "disney", "nvidea" and "nvidia" come out alike. */
const sound = (w) => w[0].replace(/[ck]/, 'k') + w.slice(1).replace(/ph/g, 'f').replace(/[ckq]+/g, 'k').replace(/[sz]+/g, 's').replace(/[aeiouyh]+/g, '').replace(/(.)\1+/g, '$1');

/** One-word names of what you hold, and what they stand for. */
function namesOf(book) {
  const out = new Map();
  const put = (name, sym) => { if (name.length >= 4 && /^[a-z]+$/.test(name)) out.set(name, out.has(name) && out.get(name) !== sym ? null : sym); };
  for (const [syms, text] of Object.entries(NAMES)) {
    const mine = syms.split(' ').filter((s) => book.held(s));
    if (mine.length === 1) for (const p of text.split('|')) put(p.replace(/[ '-]/g, ''), mine[0]);
  }
  for (const [sym, n] of Object.entries(book.names ?? {})) if (book.held(sym) && n?.clean) put(n.clean.toLowerCase().replace(/[^a-z]/g, ''), sym);
  return out;
}

/**
 * The holding a misspelled word must mean, or null. isWord says whether a word is
 * plain English, which a misspelling isn't.
 */
export function nearName(word, names, isWord) {
  const w = word.toLowerCase().replace(/'s$|[^a-z]/g, '');
  if (w.length < 4 || isWord(w)) return null;
  const near = [];
  for (const [name, sym] of names) {
    if (!sym) continue;
    if (w === name) return sym;
    if (w.length < 5) continue;
    const n = edits(w, name);
    const most = name.length <= 5 ? 1 : 2;
    const alike = w[0] === name[0] || n === 1;
    if ((n <= most && alike) || (n <= 2 && sound(w) === sound(name) && sound(name).length >= 3)) near.push([n, sym]);
  }
  if (!near.length) return null;
  const least = Math.min(...near.map(([n]) => n));
  const syms = new Set(near.filter(([n]) => n === least).map(([, s]) => s));
  return syms.size === 1 ? [...syms][0] : null;
}

const SEASONS = { spring: [2, 1, 4, 31], summer: [5, 1, 7, 31], fall: [8, 1, 10, 30], autumn: [8, 1, 10, 30], winter: [11, 1, 1, 28] };
const FEASTS = { christmas: [11, 24], xmas: [11, 24], 'christmas eve': [11, 23], "new year's": [11, 31], 'new years': [11, 31], 'new year': [11, 31], 'the new year': [11, 31], 'the holidays': [11, 23] };
const write = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', '');

/** Periods people say that calc-time.js has no dates for: "in the summer", "before Christmas", "this morning". */
export function dated(text, now) {
  const year = new Date(now).getFullYear();
  // "In a year" is how long money grows, or how much comes in each year.
  const grows = /%|percent|\b(?:grow\w*|add|adding|put|putting|save|saving|invest\w*)\b/i.test(text);
  return String(text).replace(/\b(?:td|tdy|2day)\b/gi, 'today').replace(/\bw\/o\b/gi, 'without').replace(/\bw\/ ?/gi, 'with ').replace(/\bgrand (?=(?:totals?|sums?)\b)/gi, '')
    // "Since summer": from its end until today, as the rules take it.
    .replace(/\bsince (?:the |this |last |this past )?(?:end of (?:the )?)?(spring|summer|autumn|fall|winter)\b/gi, (_, name) => {
      const [m, d, m2, d2] = SEASONS[name.toLowerCase()];
      const y = new Date(year, m, d).getTime() > now ? year - 1 : year;
      const after = new Date(m2 < m ? y + 1 : y, m2, d2 + 1).getTime();
      return `since ${write(after < now ? after : new Date(y, m, d))}`;
    })
    .replace(/\b(?:(?:in|over|during|for|all|through) )?(?:the |this |last |this past |all )?(?:whole )?(spring|summer|autumn|fall|winter)\b(?= *(?:[?.!,]|$|how|what|did|i\b|my\b))/gi, (whole, name) => {
      // "If NVDA should fall": the verb.
      if (/^fall$/i.test(name) && !/\b(?:the|this|last|in|past) fall$/i.test(whole)) return whole;
      const [m, d, m2, d2] = SEASONS[name.toLowerCase()];
      // The last one that has begun.
      const y = new Date(year, m, d).getTime() > now ? year - 1 : year;
      const end = Math.min(new Date(m2 < m ? y + 1 : y, m2, d2).getTime(), now);
      return `between ${write(new Date(y, m, d))} and ${write(end)}`;
    })
    .replace(/\bbefore (christmas eve|christmas|xmas|new year's|new years|the new year|new year|the holidays)\b/gi, (whole, name) => {
      const [m, d] = FEASTS[name.toLowerCase()];
      const at = new Date(year, m, d).getTime();
      return at >= now && at - now < 100 * 86400e3 ? `by ${write(at)}` : whole;
    })
    .replace(/\b(?:this morning|this afternoon|this evening|tonight|(?:in|on) this day|since yesterday(?:['’]?s)? clos(?:e|ing)|(?:in |over )?(?:the )?(?:last |past )?24 ?(?:h|hrs?|hours))\b/gi, 'today').replace(/\blast night\b/gi, 'yesterday').replace(/\bb4\b/gi, 'before')
    .replace(/\b(\d+|two|three|five|ten|fifteen|twenty|thirty) yrs?\b/gi, '$1 years').replace(/\b(in|after) a year\b(?! ago)/gi, (w, p) => (grows ? `${p} 1 year` : w)).replace(/\ba year from now\b/gi, 'in 1 year');
}

/** What kind of number it is: a slot name. Dollars and prices look the same; the question says which. */
const kindOf = (num) => ({ usd: 'USD', pct: 'PCT', shares: 'SHARES' }[num.unit] ?? 'N');

/** Capitals that are a word for the best one, and no ticker. */
const NO_TICKER = /^(?:MVP|GOAT)$/i;

/**
 * { text, slots, points, guessed, odd, blocked }.
 *   text     the wording in small letters, with {SYM}, {SYM2}, {TIME}, {DAY}, {USD}, {PCT}, {N} and {SHARES} in it
 *   slots    [{ kind: 'SYM' | 'GROUP' | 'TIME' | 'NUM', name, value, fill }] in the order they were said;
 *            value identifies it, fill is how to write it in a question
 *   points   whether a word points back at the question before
 *   guessed  misspelled names that were taken for a holding: [[as typed, symbol]]
 *   odd      tokens that look like a ticker or a number but couldn't be read
 *   blocked  why the question can't be answered, when that's certain whatever the wording
 */
export function slotsOf(text, book, isWord = () => false) {
  const q = readQuestion(dated(text, book.now), book);
  const raw = q.raw ?? q.said ?? q.tokens;
  const letters = String(text).replace(/[^A-Za-z]/g, '');
  const shouting = letters.length > 6 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7;
  const out = { text: '', slots: [], points: false, guessed: [], odd: [], blocked: null };
  const words = [];
  const count = {};
  const names = namesOf(book);
  const say = (w, t) => words.push(w + (/[?.,!;:]/.test(t.stop ?? '') ? t.stop.replace(/[;:]/, ',') : ''));
  /** Notes a slot and says it. The same holding or period said twice is one slot. */
  const slot = (kind, name, value, fill, t, more = {}) => {
    const before = kind === 'NUM' ? null : out.slots.find((s) => s.kind === kind && s.value === value);
    if (before) { say(before.shown, t); return; }
    const { shown = (x) => x, ...rest } = more;
    // "Today" is said in full, so it takes no number: "on Monday and today" has one {DAY}.
    if (!rest.time?.today) count[name] = (count[name] ?? 0) + 1;
    const s = { kind, name, value, fill, ...rest, shown: shown(`{${name}${count[name] > 1 ? count[name] : ''}}`) };
    out.slots.push(s);
    say(s.shown, t);
  };
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (t.tag === 'SYM' && !t.held && NO_TICKER.test(t.text)) { say(t.low, t); continue; }
    if (t.tag === 'SYM') {
      if (t.also?.length) out.blocked = 'shared-name';
      slot('SYM', 'SYM', t.symbol, /^\$/.test(t.text) && !t.held ? `$${t.symbol}` : t.symbol, t, { held: !!t.held, fund: (book.held(t.symbol)?.kind ?? (KNOWN_ETFS.has(t.symbol) ? 'etf' : '')) === 'etf' });
    } else if (t.tag === 'TIME') {
      const { time } = t;
      const lead = t.low.match(/^(since|before|after|until|till|by|between|next|every)\b/)?.[1]?.replace('till', 'until');
      // "Today" says so much about what is asked that the network sees it.
      slot('TIME', time.kind === 'point' ? 'DAY' : 'TIME', time.event ? `event:${t.low}` : `${time.from}-${time.to}`, t.text, t, { time, shown: (x) => (time.today ? 'today' : lead ? `${lead} ${x}` : x) });
      // "The week of Nov 9" and "early November" are read as the day and the month.
      if (/\bweek of\b/.test(t.low)) out.odd.push(t.text);
    } else if (t.tag === 'NUM' && t.num.unit === 'plain' && /^(?:years?|months?)$/.test(raw[i + 1]?.low ?? '') && !/^(?:past|last)$/.test(raw[i - 1]?.low ?? '')) {
      // "In 10 years": how long, not when.
      slot('TIME', 'N', `length:${t.num.v} ${raw[i + 1].low}`, `${t.text} ${raw[i + 1].low}`, raw[i + 1], { time: { kind: 'length' }, shown: (x) => `${x} ${raw[i + 1].low}` });
      i++;
    } else if (t.tag === 'NUM') {
      // "-$200 voo": taken out, or a fall?
      if (t.sign === '-') out.odd.push(`-${t.text}`);
      slot('NUM', kindOf(t.num), t.num.v, t.text, t, { num: t.num });
    } else if (/^\d+(?:\.\d+)?x$/.test(t.low)) slot('NUM', 'N', parseFloat(t.low), t.low.slice(0, -1), t, { num: { v: parseFloat(t.low), unit: 'x' }, shown: (x) => `${x} x` });
    else if (t.tag === 'GROUP') slot('GROUP', 'GROUP', t.group, { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' }[t.group], t, { loose: /^(?:stocks?|funds?|equit(?:y|ies))$/.test(t.low), shown: () => t.low });
    else if (t.tag === 'UNCLEAR') {
      if (t.sure) out.blocked = 'not-here'; else out.odd.push(t.text);
      say(t.low, t);
    } else if (t.tag === 'UNKNOWN') {
      const next = raw[i + 1];
      const typed = t.typed ?? t.text;
      const one = nearName(typed, names, isWord);
      const pair = one || next?.tag !== 'UNKNOWN' || t.stop ? null : nearName(`${t.text}${next.text}`, names, isWord);
      if (one || pair) {
        out.guessed.push([pair ? `${typed} ${next.typed ?? next.text}` : typed, one ?? pair]);
        slot('SYM', 'SYM', one ?? pair, one ?? pair, pair ? next : t, { held: true, fund: book.held(one ?? pair)?.kind === 'etf' });
        if (pair) i++;
        continue;
      }
      if (/\d/.test(t.text) || (!shouting && /^\$?[A-Z][A-Z.]{1,4}$/.test(t.text) && !isWord(t.low))) out.odd.push(t.text);
      say(t.low, t);
    } else say(t.low, t);
  }
  out.text = words.join(' ').replace(/\s+/g, ' ').trim();
  out.points = POINTS.test(out.text);
  return out;
}

/**
 * A follow-up and the question before it with one set of names: what both are
 * about has the same placeholder in both, and what is new in the follow-up gets
 * the next number. "And Tesla?" after "How much is my NVDA worth?" is "and
 * {SYM2}?" after "how much is my {SYM} worth?". past, read: from slotsOf().
 * Returns { text, about, slots, before }, the slots with their new names.
 */
export function inOne(past, read) {
  const count = {};
  const known = new Map();
  const rename = ({ text, slots }) => {
    const names = new Map();
    const own = slots.map((s) => {
      const old = s.shown?.match(/\{[A-Z]+\d?\}/)?.[0];
      if (!old) return s;
      const base = old.replace(/[{}\d]/g, '');
      const key = `${base}:${s.value}`;
      if (!known.has(key)) { count[base] = (count[base] ?? 0) + 1; known.set(key, `{${base}${count[base] > 1 ? count[base] : ''}}`); }
      names.set(old, known.get(key));
      return { ...s, shown: s.shown.replace(old, known.get(key)) };
    });
    return { text: text.replace(/\{[A-Z]+\d?\}/g, (w) => names.get(w) ?? w), slots: own };
  };
  const [a, b] = [rename(past), rename(read)];
  return { text: b.text, about: a.text, slots: b.slots, before: a.slots };
}
