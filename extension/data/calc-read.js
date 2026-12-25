// Reads a question for Ask's calculator: splits it into words, and turns every
// word into something known (a holding, a group, a number, a period, a
// concept) or marks it unknown. Nothing is skipped silently: calculator.js
// only answers when the calculation it picked accounts for every word, because
// a confident wrong reading is worse than declining.
// Pure functions, no browser APIs.

import { KNOWN_ETFS } from './portfolio.js';
import { FILLER, CONCEPTS, MORE_CONCEPTS, NOT_HERE, GROUPS, NAMES, NOT_TICKERS, REAL_WORDS, TYPOS, FIXABLE, WORDY_TICKERS } from './calc-words.js';
import { timeAt, TIME_WORDS } from './calc-time.js';
import { readGrowth } from './calc-growth.js';
import { readAsked } from './calc-asked.js';
import { tidied } from './calc-tidy.js';
import { datedBack } from './calc-kit.js';

/** A lookup table where "constructor" isn't a key. */
const table = (o) => Object.assign(Object.create(null), o);
const ONES = table({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 });
const TENS = table({ twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 });
const SCALE = table({ hundred: 100, thousand: 1e3, grand: 1e3, million: 1e6, mil: 1e6 });
const SUFFIX = { k: 1e3, m: 1e6, mm: 1e6 };
const BANKS = new Set('BAC JPM WFC C GS AXP PYPL SOFI SCHW COIN'.split(' '));
const CRYPTO = new Set('BTC BCH ETH ETC SOL DOGE LTC ADA XRP SHIB AVAX LINK'.split(' '));

// ---- Phrase tables (built once) ---------------------------------------------------

const PHRASES = new Map(); // phrase -> { type, value }
const add = (text, type, value) => { for (const p of text.split('|')) PHRASES.set(p, { type, value }); };
for (const [c, text] of Object.entries(CONCEPTS)) add(text, 'concept', c);
for (const [c, text] of MORE_CONCEPTS) add(text, 'concept', c);
for (const [text, why] of NOT_HERE) add(text, 'nothere', why);
for (const [g, text] of Object.entries(GROUPS)) add(text, 'group', g);
for (const [syms, text] of Object.entries(NAMES)) for (const p of text.split('|')) if (!PHRASES.has(p)) PHRASES.set(p, { type: 'name', value: syms.split(' ') });

const TICKERS = new Set([...KNOWN_ETFS, ...Object.keys(NAMES).flatMap((k) => k.split(' '))]);
const MAX_PHRASE = Math.max(...[...PHRASES.keys()].map((p) => p.split(' ').length));

// ---- Words that only sometimes matter -----------------------------------------------

const EVENTS = ['BUY', 'SELL', 'TRADE', 'LAST', 'FIRST', 'DIVIDEND', 'RECEIVED', 'INTEREST', 'LENDING', 'DEPOSIT', 'WITHDRAW', 'WASH', 'PEAK', 'TROUGH', 'DAY', 'STREAK', 'IF', 'COST', 'AVGCOST', 'GAIN', 'LOSS', 'CHANGE', 'WINNERS', 'WORSTS', 'MOVERS', 'EARNINGS', 'TAX', 'EVER', 'PERIODS', 'BADDAYS', 'GOODDAYS', 'PENDING', 'CROSS'];
const STATES = ['WORTH', 'HAVE', 'CASH', 'PRICE', 'PCT', 'PORTFOLIO', 'BIGGEST', 'SMALLEST', 'HOWMANY', 'HOWMUCH', 'HOLDINGS', 'MIX', 'SPREAD'];
const WHATIFS = ['IF', 'BUY', 'SELL', 'HARVEST', 'WASH', 'REACH', 'FALL', 'RISE', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO', 'BREAKEVEN', 'NUM', 'REBALANCE'];
const NOT_YET = 'That asks about something that hasn’t happened. Give me the what-if in numbers, like “if NVDA falls 10%”.';
const WHEN = 'I’m not sure which day you mean. Name a date or a period.';
/** "The highest value my account has ever had": a high or low is about the past anyway. */
const isHigh = (c) => c.has('PEAK', 'TROUGH', 'DRAWDOWN') || (c.has('BIGGEST', 'SMALLEST') && c.has('WORTH') && (c.has('PORTFOLIO') || /\b(?:lowest|highest|biggest|smallest) (?:account )?(?:balance|value)\b/.test(c.s)) && !c.has('GAIN', 'LOSS', 'SYM', 'HOLDINGS', 'GROUP'));
/** Asking how things stood ("how much cash did I have") needs a day; asking what happened doesn't. */
const pastOk = (c) => isHigh(c) || (c.has('WHEN') && c.has('BIGGEST', 'SMALLEST')) || c.has('TIME') || c.has(...EVENTS) || !c.has(...STATES) || WHEN;
const maybeOk = (c) => c.has('TARGETMIX') || /\bwould (?:my|all my) (?:[a-z.]+ ){1,3}be (?:worth )?in (?:shares of )?[a-z.]+(?: shares)?$|\b(?:can|could) i (?:buy|get) with (?:all )?my (?:whole |entire )?(?:account|portfolio)$/.test(c.s) || /\bhow much (?:\w+ )?(can|could) (i|we) (spend|invest|buy|put in|afford)\b/.test(c.s) || c.next === 'you' || c.next === 'like' || /\b(can|could) i (please )?(see|know|check|look)\b/.test(c.s) || c.has(...WHATIFS) || NOT_YET;

/**
 * Words that are safe to skip only in some places. Each says whether it is here:
 * true, false (then it counts as unknown), or the reason to decline.
 * c: { s: the question in lower case, prev, next, nextTag, end, has(...tags) }
 */
const SOMETIMES = table({
  still: (c) => !c.has('IF'),
  // "Buy it back", "buy NVDA again".
  back: (c) => ((c.has('BUY') || (c.has('SELL') && c.has('COST'))) && c.end) || (c.has('SELL') && /\bget (back what i (paid|spent|invested|put in)|my (money|cash) back)\b/.test(c.s)),
  // "The difference between VOO and NVDA", "bitcoin only".
  between: (c) => /\b(difference|gap|overlap|overlaps|ratio|split|compare)\b/.test(c.s),
  near: (c) => c.has('PEAK', 'TROUGH'),
  only: (c) => ['GROUP', 'SYM', 'HOLDINGS'].includes(c.nextTag) || ['GROUP', 'SYM', 'HOLDINGS'].includes(c.prevTag),
  real: (c) => c.has('THROUGH'),
  actual: () => true,
  plus: (c) => ['SYM', 'GROUP', 'CASH', 'DIVIDEND', 'INTEREST', 'DEPOSIT'].includes(c.prevTag) && /\bplus (?:my )?[a-z.&]+\b(?! (?:how|what|when)\b)/.test(c.s),
  means: (c) => ['HOWMANY', 'HOWMUCH'].includes(c.nextTag),
  new: (c) => ['PCT', 'AVGCOST', 'AVG', 'TOTAL', 'WORTH', 'PORTFOLIO', 'MIX'].includes(c.nextTag) && (c.has('BUY', 'SELL', 'DEPOSIT', 'IF') || c.has('NUM')),
  within: (c) => /\bwithin (30|thirty) days\b/.test(c.s),
  big: (c) => /\b(how|as) big\b/.test(c.s),
  again: (c) => c.has('BUY') || (c.end && /\bpays?\b/.test(c.s)),
  yet: (c) => c.end,
  ever: isHigh,
  both: (c) => /\bboth\b.*\band\b/.test(c.s),
  something: (c) => c.has('LAST', 'FIRST') && c.has('BUY', 'SELL'),
  out: (c) => /\b(leave|leaving|leaves)\b.*\bout\b/.test(c.s),
  single: (c) => c.nextTag === 'HOLDINGS',
  some: (c) => c.has('WASH') || /\b(sold|bought|have|own|hold|got|made|lost) some\b/.test(c.s),
  too: (c) => c.end || c.has('SPREAD'),
  like: (c) => /\b(would|looks?|feels?|be) like\b|\blike to\b/.test(c.s),
  after: (c) => c.has('BUY', 'SELL') && /\bafter (i |you |we )?(buy|buying|sell|selling|adding|add|putting)\b/.test(c.s),
  bring: (c) => c.has('NUM') && c.has('SYM', 'GROUP'),
  // "Until I have 30", "use my cash to buy VOO".
  until: (c) => c.has('NUM') && /\buntil i (have|own|hold|reach|hit|get to)\b|\buntil \$?\d[\d,.]*[km]?$/.test(c.s),
  use: (c) => c.has('BUY') && /\buse (all |all of )?my cash\b/.test(c.s),
  makes: (c) => c.has('NUM') && c.has('PRICE', 'NEED') && c.has('WORTH'),
  want: (c) => (c.has('NUM') && c.has('SYM') && c.has('NEED', 'HOWMANY')) || /\bwant (to )?(buy|sell|add|invest|put|rebalance)\b/.test(c.s),
  across: (c) => ['PORTFOLIO', 'HOLDINGS', 'GROUP'].includes(c.nextTag),
  // "When does my dividend come".
  come: (c) => (c.end || /\bcome (in|through)\b/.test(c.s)) && c.has('DIVIDEND') && !c.has('IF'),
  thats: (c) => /\b(anything|any|something|everything)\b.*\bthats\b/.test(c.s),
  // "The current price", but not "the current market trend".
  current: (c) => ['WORTH', 'PRICE', 'HOLDINGS', 'PORTFOLIO', 'CASH', 'GAIN', 'LOSS', 'YIELD', 'MIX', 'PCT', 'AVGCOST', 'SHARES', 'SYM', 'GROUP', 'TOTAL', 'INVESTED'].includes(c.nextTag) || (c.nextTag === 'THAN' && c.has('TARGET')),
  amount: (c) => (c.next === 'in' ? c.has('PORTFOLIO') : c.next === 'of' ? c.has('SYM', 'DIVIDEND', 'CASH', 'INTEREST', 'DEPOSIT', 'TRADE', 'INCOME') : ['dollar', 'total', 'what', 'the'].includes(c.prev)),
  robinhood: (c) => ['my', 'in', 'on', 'at', 'from', 'into', 'the', 'with', 'by', 'to'].includes(c.prev) || /^(give|gives|gave|paid|pays?|give me)$/.test(c.next) || c.nextTag === 'PORTFOLIO',
  us: (c) => !['GROUP', 'BENCH', 'HOLDINGS', 'COMPANY', 'UNKNOWN'].includes(c.nextTag),
  was: pastOk, were: pastOk, had: pastOk,
  would: maybeOk, could: maybeOk, can: maybeOk, might: maybeOk,
});
const POINTERS = new Set(['this', 'that', 'these', 'those']);

const VOCAB = new Set([...FILLER, ...Object.keys(SOMETIMES), ...POINTERS, ...TIME_WORDS, ...Object.keys({ ...ONES, ...TENS, ...SCALE }), ...[...PHRASES.keys()].flatMap((p) => p.split(' '))]);

// ---- Spelling -------------------------------------------------------------------------

const TARGETS = [...new Set([...FIXABLE, ...Object.values(NAMES).flatMap((t) => t.split('|'))])].filter((w) => w.length >= 5 && /^[a-z]+$/.test(w));
const TYPO = new Map(Object.entries(TYPOS).flatMap(([right, wrong]) => wrong.split(' ').map((w) => [w, right])));

/** How many edits (insert, delete, replace, swap of neighbours) turn a into b; stops counting past 2. */
export function edits(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let before = null;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row; row = next;
  }
  return row[b.length];
}

// "work" is not "works", "given" is not "give": a different ending is usually a different word.
const newEnding = (word, v) => (word.length === v.length + 1 && word.startsWith(v) && word.at(-1) !== v.at(-1)) || (word.length === v.length && word.slice(0, -1) === v.slice(0, -1));
/**
 * Whether a misspelled word could be v. One edit in a word of five letters or
 * more; two only in long words, which have few lookalikes; a wrong first letter
 * only in long words too. REAL_WORDS lists every common English word this
 * would still change (scripts/ask-spelling.mjs finds them).
 */
const couldBe = (word, v) => {
  if (v === word || newEnding(word, v)) return false;
  const n = edits(word, v);
  return word[0] === v[0] ? n === 1 || (n === 2 && v.length >= 9 && word.length >= 8) : n === 1 && v.length >= 8;
};

/** A misspelled word -> the one word it must be, or null when it's a real word or could be several. */
export function correct(word, extra = [], real = REAL_WORDS) {
  if (TYPO.has(word)) return TYPO.get(word);
  if (word.length < 4 || VOCAB.has(word) || real.has(word) || !/^[a-z']+$/.test(word)) return null;
  const hits = TARGETS.filter((v) => couldBe(word, v)).concat(extra.filter((v) => v.length >= 7 && word[0] === v[0] && couldBe(word, v) && edits(word, v) === 1));
  if (!hits.length) return null;
  const near = Math.min(...hits.map((v) => edits(word, v)));
  const best = hits.filter((v) => edits(word, v) === near);
  // "dividnd" is only "dividend"; "holdins" could be "holding" or "holdings", which mean the same.
  const meaning = (v) => { const p = PHRASES.get(v); return p ? `${p.type}:${p.value}` : FILLER.has(v) ? 'filler' : v; };
  return new Set(best.map(meaning)).size === 1 ? best[0] : null;
}

/**
 * "The stock of Apple", "stock value of Disney", "have stocks gone up for Tesla":
 * the word only says that the company is one. "My stocks" and "20% of stocks" are the group.
 */
function onlySays(tokens, i, s) {
  const [prev, t, next] = [tokens[i - 1], tokens[i], tokens[i + 1]];
  if (!/^(stock|stocks|equity)$/.test(t.low) || !tokens.some((x) => x.tag === 'SYM') || tokens.some((x) => x.tag === 'NOT' || x.tag === 'PCT' || (x.tag === 'GROUP' && x !== t && x.low !== t.low))) return false;
  if (/^(my|of|other|individual|single)$/.test(prev?.low ?? '') || new RegExp(`\\bmy ${t.low}\\b`).test(s)) return false;
  if (['WORTH', 'PRICE'].includes(next?.tag)) return true;
  if (/^(for|of|in|from|at|with|on)$/.test(next?.low ?? '') && tokens.slice(i + 2).find((x) => x.tag !== 'FILL')?.tag === 'SYM') return true;
  // "Have stocks gone up today for Tesla".
  return new RegExp(`\\b(for|of) ${tokens.findLast((x) => x.tag === 'SYM').low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(s);
}

// ---- Words ---------------------------------------------------------------------------

const TOKEN = /\b(?:10|8)-[kKqQ]\b|\$?\d[\d,]*(?:\.\d+)?(?:\/\d+(?:\/\d+)?|-\d\d-\d\d)?(?:st|nd|rd|th)?(?:\s?%|(?:[kK]|[mM]{1,2}|[xX]|wk)\b)?|\$?\.\d+%?|\$[A-Za-z][A-Za-z.]{0,5}(?:'s)?|[#A-Za-z][A-Za-z0-9&'./-]*|[^\s\w]/g;
const NUMERIC = /^\$?\.?\d/;

function tokenize(text, dotted) {
  let src = String(text).replace(/[\u2018\u2019\u0060]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2212/g, '-').replace(/[\u2013\u2014]/g, ' - ')
    .replace(/\bS\s*&\s*P\b/gi, 's&p').replace(/\bP\s*&\s*L\b/gi, 'p&l').replace(/\b401\s?\(?k\)?(?!\w)/gi, '401k').replace(/(\d)\s*-?\s*per\s*cent\b/gi, '$1%').replace(/(\d)\s+percent\b/gi, '$1%').replace(/(\d+)-(day|week|month|year)s?\b/gi, '$1 $2')
    .replace(/\b(can|won|wouldn|couldn|doesn|didn|don|isn|aren|wasn|weren|haven|hasn|hadn|shouldn)('?t)\b/gi, (w, v, t) => { if (w.toLowerCase() === 'cant' || w.toLowerCase() === "can't") return 'can not'; return t.length === 2 ? { won: 'will not', don: "don't", isn: "isn't", aren: "aren't", didn: "didn't" }[v.toLowerCase()] ?? `${v.slice(0, -1)} not` : w; })
    .replace(/\bcannot\b/gi, 'can not')
    // "500/mo", "gain/share".
    .replace(/([a-z\d%])\s?\/\s?(mo|month|wk|week|yr|year|day|share)\b(?!\/)/gi, (w, a, u) => `${a} per ${{ mo: 'month', wk: 'week', yr: 'year' }[u.toLowerCase()] ?? u}`)
    .replace(/(\d|\s)@\s*(?=[$\d])/g, '$1 at ')
    .replace(/(^|[^\d.$])(\d{1,3}) cents?\b/gi, (w, a, n) => `${a}$${(n / 100).toFixed(2)}`)
    .replace(/\b(up|down|by|rises?|falls?|drops?|gains?|loses?|every) (?:a|one) (dollar|buck)\b/gi, '$1 $$1')
    .replace(/\btodays\b/gi, "today's").replace(/\bthats\b/gi, "that's")
    .replace(/\btake ((?:\$|\d)[\d,.]*k?) out\b/gi, 'take out $1')
    .replace(/\b(gains?|returns?|profit) ?(?:\/|divided by) ?(?:my |the )?(?:total )?cost(?: basis)?\b/gi, '$1 percent')
    // "H1", "EOY" and "TTM" are periods; "ex-cash" is without cash.
    .replace(/\bH([12])\b(?: (?:of )?(20\d\d))?/gi, (_, h, y) => `${h === '1' ? 'first' : 'second'} half of ${y ?? 'this year'}`)
    .replace(/\bEOY\b/gi, 'end of the year').replace(/\bEOM\b/gi, 'end of the month').replace(/\bTTM\b/gi, 'last 12 months').replace(/\b(ex|non)-(?=[a-z]{3})/gi, '$1 ')
    // "Rebalance to 50/40/5/5": shares of a whole, not a date.
    .replace(/(?<![\d/])\d{1,2}(?:\/\d{1,2}){1,3}(?![\d/])/g, (m) => { const n = m.split('/').map(Number); return n.length > 1 && m !== '50/50' && n.reduce((a, b) => a + b, 0) === 100 ? `mix${n.join('x')}` : m; })
    // "Leave the cash out" isn't cashing out.
    .replace(/\b(leav(?:e|ing)) ((?:my |the )?cash) out\b/gi, '$1 out $2')
    // "Nov 1-15" is a range of days.
    .replace(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}) ?- ?(\d{1,2})\b(?![/%\d])/gi, '$1 to $2');
  // Class shares, however they are written: "brk b", "BRK-B", "berkshire class b".
  src = src.replace(/\bberkshire(?: hathaway)?(?:'s)? (?:class )?([ab])\b(?! (?:good|bad|big|safe|buy|sell))/gi, (w, c) => (c.toLowerCase() === 'a' && !/class/i.test(w) ? w : `BRK.${c.toUpperCase()}`));
  for (const sym of dotted) {
    const [base, c] = sym.split('.');
    src = src.replace(new RegExp(`\\b${base}(?:[./-]?| class ${c === 'A' ? '' : '| '})${c}\\b`, 'gi'), sym);
  }
  const out = [];
  for (const m of src.matchAll(TOKEN)) {
    let raw = m[0];
    const at = m.index;
    if (/^[^\w#]$/.test(raw)) {
      // "100$": the sign can come after the number.
      if (raw === '$' && out.length && NUMERIC.test(out.at(-1).raw) && !/[$%]/.test(out.at(-1).raw) && /^\s?$/.test(src.slice(out.at(-1).to, at)) && !/^[\d.]/.test(src.slice(at + 1))) { out.at(-1).low = `$${out.at(-1).low}`; continue; }
      if (raw === '+' && /^\d[\d.]*%/.test(src.slice(at + 1)) && !/\d\s*$/.test(src.slice(0, at))) continue; // "+10%", see below
      if (raw === '+' && /[\d%]/.test(src[at - 1] ?? '')) { out.push({ raw, low: 'ormore' }); continue; } // "10%+"
      if (raw === '$' || '?!.,;:"()-*\''.includes(raw)) { if (out.length) out.at(-1).stop = raw; continue; }
      out.push({ raw, low: raw === '+' || raw === '&' ? 'and' : raw });
      continue;
    }
    if (NUMERIC.test(raw)) {
      const w = { raw: raw.replace(/,+$/, ''), low: raw.toLowerCase().replace(/,+$/, ''), to: at + raw.length };
      if (/,$/.test(raw)) w.stop = ',';
      const sign = src.slice(0, at).match(/(?:^|[\s($])([-+])\$?$/);
      if (sign) w.sign = sign[1];
      out.push(w);
      continue;
    }
    if (/^\$/.test(raw)) { out.push({ raw: raw.replace(/'s$|\.$/, ''), low: raw.replace(/'s$|\.$/, '').toLowerCase() }); continue; }
    raw = raw.replace(/[.'/-]+$/, (e) => (/^[A-Za-z]\.[A-Za-z]\.$/.test(raw) ? e : ''));
    const low = raw.toLowerCase();
    // "stocks/etfs" and "twenty-five" are two words unless the pair is known.
    const parts = /^[a-z]+\/[a-z/]+$/.test(low) ? raw.split('/') : /^[a-z]+-[a-z]+$/.test(low) && low.split('-').every((p) => p in ONES || p in TENS || p in SCALE || p === 'a') ? raw.split('-') : null;
    if (parts && !PHRASES.has(low)) { for (const p of parts) if (p) out.push({ raw: p, low: p.toLowerCase() }); continue; }
    if (low === 'id') { out.push({ raw, low: 'i' }, { raw: 'had', low: 'id' }); continue; }
    const own = low.match(/^(.+?)'(s|re|ve|ll|d|m)$/);
    if (own && !PHRASES.has(low)) {
      out.push({ raw: raw.slice(0, own[1].length), low: own[1] });
      // "I'd" and "I'll" ask about something that hasn't happened; "what's" is only "is".
      if (own[2] === 'll') out.push({ raw: 'will', low: 'will' });
      if (own[2] === 'd') out.push({ raw: '’d', low: 'id' });
      continue;
    }
    out.push({ raw, low });
  }
  // "I'd" is "I had" after "if" or before "sold", and "I would" otherwise.
  out.forEach((w, i) => { if (w.low === 'id') w.low = out[i - 2]?.low === 'if' ? 'had' : 'would'; });
  return out;
}

/** A number written in digits: "$1.5k", "10,000", "20%". Null when it isn't one, or could be two ("3,5"). */
const numberOf = (w) => {
  const m = w.low.match(/^(\$)?((?:\d[\d,]*)?(?:\.\d+)?)\s?(%|k|mm|m|x)?$/);
  if (!m || !m[2] || !/^(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?$/.test(m[2])) return null;
  if (m[1] && /^[1-9]\d{0,2}\.\d{3}$/.test(m[2])) return null; // "$1.500": one and a half, or 1500?
  return { v: Number(m[2].replace(/,/g, '')) * (SUFFIX[m[3]] ?? 1), unit: m[1] ? 'usd' : m[3] === '%' ? 'pct' : m[3] === 'x' ? 'x' : 'plain' };
};

/** A number at words[i], in digits or in words ("a hundred", "two hundred and fifty", "10 grand"): { v, unit, len } or null. */
function numberAt(words, i) {
  const at = (k) => words[k]?.low;
  let n = numberOf(words[i]);
  let len = 1;
  if (n) {
    if (at(1 + i) in SCALE && n.v < 1000 && n.unit !== 'pct') { n.v *= SCALE[at(i + 1)]; len = 2; if (at(i + 1) === 'grand') n.unit = 'usd'; }
  } else {
    const small = (k) => (at(k) in TENS ? (ONES[at(k + 1)] < 10 ? [TENS[at(k)] + ONES[at(k + 1)], 2] : [TENS[at(k)], 1]) : at(k) in ONES ? [ONES[at(k)], 1] : null);
    let k = i;
    let v;
    if (/^an?$/.test(at(k)) && at(k + 1) in SCALE) { v = 1; k += 1; } else if (at(k) in SCALE) v = 1;
    else { const s = small(k); if (!s) return null; v = s[0]; k += s[1]; }
    while (at(k) in SCALE) {
      v *= SCALE[at(k)]; k += 1;
      const s = small(at(k) === 'and' ? k + 1 : k);
      if (s && s[0] < 100) { v += s[0]; k += s[1] + (at(k) === 'and' ? 1 : 0); }
    }
    len = k - i;
    n = { v, unit: at(k - 1) === 'grand' ? 'usd' : 'plain' };
  }
  if (n.unit === 'plain') {
    if (/^(dollars?|bucks?|usd)$/.test(at(i + len))) { n.unit = 'usd'; len++; }
    else if (/^(percent|pct|%)$/.test(at(i + len))) { n.unit = 'pct'; len++; }
    else if (/^(shares?|units?|coins?)$/.test(at(i + len))) { n.unit = 'shares'; len++; }
    else if (at(i + len) === 'more' && /^(shares?|units?|coins?)$/.test(at(i + len + 1))) { n.unit = 'shares'; len += 2; }
  }
  return { ...n, len };
}

const ME = /\b(i|im|ive|me|my|mine|we|our|us|myself)\b/;

const PER_SHARE = 'I don’t work that out per share. Ask for the total, or for the share price.';
/** "A share of NVDA": one share to buy or sell, its price, or what you paid for one. */
function shareAt(lows, i, s) {
  // "Another share of VOO", "a whole bitcoin", "a full share": one of them.
  if (/^(another|a|one)$/.test(lows[i]) && (lows[i] === 'another' ? /^(share|coin)$/.test(lows[i + 1]) : /^(whole|full|entire)$/.test(lows[i + 1]))) {
    const at = lows[i] === 'another' ? i + 1 : i + 2;
    const noun = /^(share|coin|unit)$/.test(lows[at]) ? 1 : 0;
    const len = at - i + noun;
    if (!/^(portfolio|account|thing|day|week|month|year|lot|position|holding)$/.test(lows[at] ?? '') && (noun || /\b(buy|afford|get|sell)\b/.test(s))) return { len, token: { tag: 'NUM', num: { v: 1, unit: 'shares' } } };
  }
  if (!/^(a|one|per|each|single)$/.test(lows[i]) || (lows[i + 1] !== 'share' && !(lows[i + 1] === 'coin' && /^(per|each)$/.test(lows[i])))) return null;
  const of = lows[i + 2] === 'of';
  if (of && /^(my|the|our|everything|total)$/.test(lows[i + 3] ?? '')) return null; // "a share of my portfolio" is a percent
  const len = of ? 3 : 2;
  if (/\b(sell|sold|selling|buy|buying|add|adding|afford|dump|unload)\b/.test(s)) return lows[i] === 'a' || lows[i] === 'one' ? { len: 2, token: { tag: 'NUM', num: { v: 1, unit: 'shares' } } } : null;
  if (/\bi (paid|pay|spent)\b/.test(s)) return { len, token: { tag: 'AVGCOST' } };
  // "By 5 cents a share": an amount for each share, not a price.
  if (!of && /^\$?[\d.]+$/.test(lows[i - 1] ?? '')) return { len, token: { tag: 'PERSHARE' } };
  if (/\b(dividends?|divs?|pays?|paying|payout)\b/.test(s) && !/\b(up|down|gain\w*|lost|loss|profit|made|cost)\b/.test(s)) return { len, token: { tag: 'PERSHARE' } };
  if (/\b(pays?|paid|paying|dividends?|divs?|earnings)\b/.test(s)) return { len, unclear: PER_SHARE };
  if (!of && lows[i] !== 'a' && /\b(cost|basis)\b/.test(s)) return { len, token: { tag: 'AVGCOST' } };
  // "Gain per share": a calculation of its own (calc-returns.js).
  if (/\b(earns?|makes?|made|up|down|gains?|gained|lost|loss|profit|return|returns)\b/.test(s)) return { len, token: { tag: 'PERSHARE' } };
  return { len, token: { tag: 'PRICE' } };
}

/**
 * Reads a question. memory: { sym } from the previous answer, for "it".
 * Returns { text, tokens: [{ tag, text, ... }], tags, syms, groups, nums, time, times, unknown, corrections, note }.
 * A token tagged UNCLEAR, which no calculation allows, means the question can be read two ways: note says why.
 */
export function readQuestion(asked, book, memory = null) {
  const q = readWords(asked, book, memory);
  // "A week ago", with the day of the snapshot a change since then starts from.
  if (q.times?.some((t) => t.back || t.rolling)) { q.times = q.times.map((t) => datedBack(book.uncounted ?? book, t)); q.time = q.times[0]; }
  return q;
}
function readWords(asked, book, memory) {
  const text = tidied(asked, book);
  const words = tokenize(text, new Set(['BRK.A', 'BRK.B', 'BF.A', 'BF.B', ...book.symbols.filter((s) => /^[A-Z]+\.[A-Z]$/.test(s))]));
  const letters = String(text).replace(/[^A-Za-z]/g, '');
  const shouting = words.length > 2 && letters.length > 6 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7;
  const held = new Map(book.symbols.map((s) => [s.toLowerCase(), s]));
  // Company names Robinhood shows for this user's holdings. Two share classes can have one name.
  const own = new Map();
  for (const [sym, n] of Object.entries(book.names ?? {})) {
    if (!book.held(sym)) continue;
    for (const name of new Set([n.raw, n.clean].map((x) => x.toLowerCase().replace(/[^a-z0-9&' ]/g, ' ').replace(/\s+/g, ' ').trim()))) {
      if (name && !FILLER.has(name) && !(name in SOMETIMES)) own.set(name, [...new Set([...(own.get(name) ?? []), sym])]);
    }
  }
  // "Palantir" for "Palantir Technologies": the name without the words any company can have.
  for (const [name, syms] of [...own]) {
    const short = name.replace(/(?: (?:technologies|technology|networks|platforms|entertainment|motors?|therapeutics|pharmaceuticals?|systems|software|semiconductors?|airlines|brands|international|global|labs?|interactive|companies|enterprises|industries|solutions|services|com|class [a-c]))+$/, '');
    if (short !== name && short.length >= 5 && !own.has(short) && !VOCAB.has(short) && !REAL_WORDS.has(short) && !/^(american|united|general|national|first|global|advanced|applied|digital|southern|southwest|delta|spirit|frontier|universal|standard|public|energy)$/.test(short)) own.set(short, syms);
  }
  // "How much do I have in Vanguard": every fund you hold with that name. Schwab and Fidelity are also where people have accounts.
  for (const maker of ['vanguard', 'invesco', 'ishares', 'spdr']) {
    const syms = [...own].filter(([name]) => name.startsWith(`${maker} `)).flatMap(([, x]) => x);
    if (syms.length) own.set(maker, [...new Set(syms)]);
  }
  const ownWords = [...own.keys()].flatMap((p) => p.split(' '));
  const known = new Set(ownWords);
  const corrections = [];

  const everyday = (low) => WORDY_TICKERS.has(low.toUpperCase()) || REAL_WORDS.has(low) || (PHRASES.has(low) && PHRASES.get(low).type !== 'name') || FILLER.has(low) || low in SOMETIMES || POINTERS.has(low) || TIME_WORDS.includes(low) || low in ONES || low in TENS || low in SCALE;
  const isCaps = (w) => w.raw === w.raw.toUpperCase() && /^[A-Z][A-Z0-9.]*$/.test(w.raw) && !shouting;
  const symbolFor = (w, before = '') => {
    if (/^\$[a-z]/i.test(w.raw)) return w.raw.slice(1).toUpperCase();
    const up = w.raw.toUpperCase();
    // A reason for not answering is better than a ticker nobody holds. Tickers have no digits ("Q1").
    if (!held.has(w.low) && (PHRASES.get(w.low)?.type === 'nothere' || /\d/.test(up))) return null;
    // "o down how much": a lone letter that isn't a word, when you hold it.
    if (/^[oft]$/.test(w.low) && held.has(w.low) && !/^(to|can|don|won|isn|didn|doesn|wasn|aren)$/.test(before)) return held.get(w.low);
    // Lower case: only tickers that aren't words. "A" and "I" are never tickers without a $.
    if (!isCaps(w)) return everyday(w.low) || !/^[a-z][a-z0-9.]*$/.test(w.low) ? null : held.get(w.low) ?? (TICKERS.has(up) ? up : null);
    if (up === 'A' || up === 'I') return null;
    if (/^(?:[QH][1-4]|FY\d\d)$/.test(up) && !held.has(w.low)) return null; // a quarter, a half year or a tax year
    if (held.has(w.low)) return held.get(w.low);
    if (up.length < 2 || up.length > 5) return null;
    if (TICKERS.has(up)) return NOT_TICKERS.has(up) ? null : up;
    return NOT_TICKERS.has(up) || everyday(w.low) || PHRASES.has(w.low) ? null : up;
  };

  // Spelling first, so a fixed word can still be part of a phrase.
  for (const w of words) {
    if (!/^[a-z]/.test(w.low) || VOCAB.has(w.low) || known.has(w.low) || symbolFor(w)) continue;
    const fixed = correct(w.low, ownWords);
    if (fixed) { corrections.push([w.raw, fixed]); w.typed = w.raw; w.low = fixed; w.raw = fixed; }
  }

  const lows = words.map((w) => w.low);
  const s = lows.join(' ');
  const tokens = [];
  for (let i = 0; i < words.length;) {
    const w = words[i];
    let best = null; // { len, token }
    const offer = (len, token) => { if (!best || len > best.len) best = { len, token }; };

    const sym = symbolFor(w, lows[i - 1]);
    // "how much COST do I own": a ticker you don't hold, or the word in capitals?
    if (sym && !book.held(sym) && !/^\$/.test(w.raw) && everyday(w.low) && (PHRASES.has(w.low) || FILLER.has(w.low))) offer(1, { tag: 'UNCLEAR', why: `I can’t tell whether “${w.raw}” is the ticker. Write $${sym} if it is.` });
    else if (sym) offer(1, { tag: 'SYM', symbol: sym, held: !!book.held(sym) });
    const tm = timeAt(lows, i, book.now);
    if (tm?.time) offer(tm.len, { tag: 'TIME', time: tm.time });
    const share = shareAt(lows, i, s);
    if (share) offer(share.len, share.unclear ? { tag: 'UNCLEAR', why: share.unclear } : share.token);
    for (let len = Math.min(MAX_PHRASE, words.length - i); len >= 1; len--) {
      const phrase = lows.slice(i, i + len).join(' ');
      const p = PHRASES.get(phrase);
      const mineToo = own.get(phrase);
      if (mineToo && !(p && p.type !== 'name')) offer(len, { tag: 'SYM', symbol: mineToo[0], held: true, also: mineToo.slice(1) });
      else if (mineToo) offer(len, collision(phrase, mineToo[0], w, i, lows, shouting) ?? { tag: p.value });
      if (!p) continue;
      if (p.type === 'concept') offer(len, (phrase === 'one' && oneOf(words, i)) || (phrase === 'target' && !mineToo && collision(phrase, 'TGT', w, i, lows, shouting, false)) || { tag: p.value }); // FILL included
      else if (p.type === 'group') offer(len, { tag: 'GROUP', group: p.value });
      else if (p.type === 'nothere') offer(len, { tag: 'UNCLEAR', why: p.value, sure: true });
      else {
        const mine = p.value.filter((x) => book.held(x));
        offer(len, { tag: 'SYM', symbol: mine[0] ?? p.value[0], held: mine.length > 0, also: mine.slice(1) });
      }
      break;
    }
    if (/^mix\d+x/.test(w.low)) best = { len: 1, token: { tag: 'TARGETMIX', parts: w.low.slice(3).split('x').map(Number) } };
    if (tm?.unclear && !(best?.len >= tm.len)) best = { len: tm.len, token: { tag: 'UNCLEAR', why: tm.unclear } };
    if (/^1\/2$/.test(w.low) && /^(of|my|the)$/.test(lows[i + 1] ?? '')) best = { len: 1, token: { tag: 'HALF' } };
    const n = !best || (best.token.tag === 'NUM' && best.token.words) || (best.token.tag === 'FILL' && /^an?$/.test(w.low)) ? numberAt(words, i) : null;
    // A form or an account, not a number: "my 1099", "a 529".
    if (n && /^(1099|529|1040)$/.test(w.low) && /^(my|a|the|form)$/.test(lows[i - 1] ?? '')) best = { len: 1, token: { tag: 'UNKNOWN' } };
    else if (n && n.len >= (best?.len ?? 0)) { const { len, ...num } = n; best = { len, token: { tag: 'NUM', num, sign: w.sign } }; }
    if (!best) best = { len: 1, token: { tag: FILLER.has(w.low) ? 'FILL' : w.low in SOMETIMES ? 'MAYBE' : POINTERS.has(w.low) ? 'POINTER' : 'UNKNOWN' } };
    tokens.push({ ...best.token, low: lows.slice(i, i + best.len).join(' '), text: words.slice(i, i + best.len).map((x) => x.raw).join(' '), typed: words.slice(i, i + best.len).map((x) => x.typed ?? x.raw).join(' '), stop: words[i + best.len - 1].stop });
    i += best.len;
  }
  const raw = tokens.map((t) => ({ ...t })); // for calc-suppose.js and reader-slots.js, which read the words in its own way
  // A sentence read as a whole: see calc-asked.js.
  const ask = readAsked(tokens);
  if (ask) return finish({ text: String(text), lower: s, ask, tokens: [{ tag: 'ASKED', low: s, text: String(text) }, ...ask.values], corrections, said: raw }, memory);
  // "If it grows 7% a year for 10 years": a kind of sentence of its own.
  const plan = readGrowth(tokens, memory?.sym);
  if (plan) return finish({ text: String(text), lower: s, tokens: [{ tag: 'GROWTH', plan, low: s, text: String(text) }, ...(plan.sym ? [plan.sym] : [])], corrections, said: raw }, memory);
  return finish({ text: String(text), lower: s, tokens: inContext(tokens, s, book), corrections, raw }, memory);
}

/** "One share", "one more", "sell one NVDA": a number. "The biggest one" isn't. */
function oneOf(words, i) {
  const next = words[i + 1]?.low ?? '';
  const before = PHRASES.get(words[i - 1]?.low)?.value;
  return /^(shares?|units?|coins?|more|percent|pct|%|dollar|buck|hundred|thousand|million|grand|mil)$/.test(next) || ((before === 'BUY' || before === 'SELL') && next && next !== 'of') ? { tag: 'NUM', words: true } : null;
}

/** A company whose name is also a word here ("Target", "Gap"): the name, the word (null), or unclear. */
function collision(word, sym, w, i, lows, shouting, held = true) {
  const next = lows[i + word.split(' ').length] ?? '';
  if (/^(stock|stocks|shares|share|corp|corporation|inc)$/.test(next)) return { tag: 'SYM', symbol: sym, held };
  if (/^(allocation|allocations|mix|weight|percent|percentage)$/.test(next) || /^(off|on|my|the|to|from|a|over|under|vs|away|per|by)$/.test(lows[i - 1] ?? '')) return null;
  if (i > 0 && !shouting && /^[A-Z][a-z]/.test(w.raw)) return { tag: 'SYM', symbol: sym, held };
  return held ? { tag: 'UNCLEAR', why: `I can’t tell whether “${w.raw}” is ${sym}. Write the ticker if it is.` } : null;
}

const kindOf = (sym, book) => book.held(sym)?.kind ?? (KNOWN_ETFS.has(sym) ? 'etf' : CRYPTO.has(sym) ? 'crypto' : 'stock');

/** "Without selling" (while adding money), "anything not down", "excluding losers": a NOT that calculations act on. */
const notWhatItSeems = (list, i, anything) => (list[i].low === 'without' && list[i + 1].tag === 'SELL' && list.some((t) => t.tag === 'DEPOSIT'))
  || (list[i].low === 'not' && list[i + 1].tag === 'LOSS' && anything)
  || (/^(excluding|without|ignoring|not counting|not including|except|minus)$/.test(list[i].low) && /^(losers|winners)$/.test(list[i + 1].low));

/** Settles the words whose meaning depends on the rest of the question. */
function inContext(list, s, book) {
  let tokens = list;
  const has = (...tags) => tokens.some((t) => tags.includes(t.tag));
  const unclear = (why) => { tokens = [...tokens, { tag: 'UNCLEAR', why, text: '', low: '' }]; };

  tokens = tokens.map((t, i) => {
    if (t.tag !== 'MAYBE') return t;
    const next = tokens[i + 1];
    const ok = SOMETIMES[t.low]({ s, prev: tokens[i - 1]?.low.split(' ').at(-1), prevTag: tokens[i - 1]?.tag, next: next?.low.split(' ')[0], nextTag: next?.tag, end: !next || !!t.stop, has });
    return { ...t, ...(ok === true ? { tag: 'FILL' } : ok ? { tag: 'UNCLEAR', why: ok } : { tag: 'UNKNOWN' }) };
  });
  if (/\bdid (i|we) (have|own|hold)\b/.test(s) && !has('TIME', ...EVENTS)) unclear(WHEN);
  // "Make me the total": an order, not a gain.
  if (/^(please )?(make|get) me (the|a|my) /.test(s)) tokens = tokens.map((t, i) => (i < 2 && /^(make|get)$/.test(t.low) ? { ...t, tag: 'FILL' } : t));
  // "How do I rebalance", "how do I get back on target": the numbers, not which button.
  if (has('HOWTO') && has('REBALANCE', 'TARGET') && !has('SYM')) tokens = tokens.map((t) => (t.tag === 'HOWTO' ? { ...t, tag: 'FILL' } : t));
  // "Is that a lot", "is it good": what counts as a lot isn't a calculation.
  const judging = /^(?:so |and |but )*(?:is|are|isn't|aren't) (?:it|this|that|these|those|they|\S+%) (?:a |an |too |very |really |pretty |any )*(lot|alot|much|big|high|low|small|good|bad|normal|ok|okay|healthy|safe|risky|enough|fine|reasonable)\b(?! (?:stock|holding|position))/.test(s) || (has('TOOMUCH') && tokens.some((t) => t.num?.unit === 'pct') && !has('IF') && /\b(is|are)\b/.test(s)) || (has('SYM') && /^(is|are) .*\b(risky|a risk)$/.test(s)) || (has('TOOMUCH') && !has('SYM', 'GROUP', 'CASH', 'SPREAD', 'HOLDINGS', 'IT', 'IF', 'BUY', 'SELL') && /\b(is|are)\b/.test(s));
  // "Is NVDA expensive", "is 58000 a good amount", "how bad is Disney".
  const opinion = /\b(?:is|are|isnt|isn't|how|was|were)\b/.test(s) && tokens.some((t) => t.tag === 'UNKNOWN' && /^(good|bad|normal|healthy|decent|safe|safest|expensive|cheap|overpriced|okay|worried|reasonable)$/.test(t.low));
  if (judging || opinion) tokens = [...tokens, { tag: 'UNCLEAR', why: 'What counts as a lot, or as good, is yours to judge. I can give you something to compare it with: ask what share of your portfolio a holding is, or how far you are from your targets.', sure: true, text: '', low: '' }];
  // "If I had sold", "what would I have made": a past that didn't happen.
  if (/\bif (i|we) (had|have|never|hadn|hadnt)\b|\bif (i|we) (didn't|had not)\b|\bhad (i|we) (bought|sold|held|kept|invested|put|waited)\b|\bwould(?: not)? (?:(?:i|it|that|they|we|my \w+|this) )?have (?:been|made|gained|lost|had|gotten|got|earned|paid|received|grown|returned|done|sold|bought)\b/.test(s)) unclear('That’s a past that didn’t happen, and I don’t have the prices to replay it.');

  // Asking what a word means, or how something works, not about your own numbers.
  const real = tokens.filter((t) => t.tag !== 'FILL' && t.tag !== 'POINTER');
  const mine = ME.test(s);
  if (!mine && !has('SYM', 'NUM') && (/^(what|whats)( is| are)? an? /.test(s) || (/^(what|whats)( is| are)? /.test(s) && real.length === 1 && has('GROUP', 'DIVIDEND', 'WASH', 'HARVEST', 'LENDING', 'YIELD', 'AVGCOST', 'UNREALIZED', 'REBALANCE', 'COST', 'BENCH', 'THROUGH', 'ONCOST')))) unclear('I can work out your numbers, but I don’t explain terms.');
  if (/\b(does|do|did)\b.*\bmean\b/.test(s) && !/\bi mean\b/.test(s)) unclear('I can work out your numbers, but I don’t explain terms.');
  if (!mine && /^how (do|does) |^how (are|is) .*\bpaid\b/.test(s) && has('DIVIDEND', 'INTEREST', 'WASH', 'LENDING', 'YIELD', 'TAX', 'LOTS', 'HARVEST')) unclear('I can work out your numbers, but I don’t explain how things work.');
  if (/\b(a|the|us|one) dollar(?! (amount|value|figure))\b/.test(s) && !has('NUM')) unclear('I don’t follow currencies, only your account.');
  if (/\bdifference between an? [a-z]+ and an? [a-z]+$/.test(s)) unclear('I can work out your numbers, but I don’t explain terms.');
  if (/^(what|whats)( is)? up$|^how (are|have) you( been)?( doing)?( today)?$/.test(s)) unclear('Ask about your balance, a holding, dividends, trades or a “what if”.');

  // "How did I do", "how has NVDA done": the verb asks for the gain.
  if (/\bhow\b/.test(s) && !(/\bhow many\b/.test(s) && has('TRADE', 'BUY', 'SELL')) && !has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'BEAT', 'IF')) {
    const at = tokens.findIndex((t, i) => t.tag === 'FILL' && !/how$/.test(tokens[i - 1]?.low ?? 'how') && (t.low === 'done' || (t.low === 'do' && /\b(did|does|do)\b.*\bdo\b/.test(s) && tokens.slice(0, i).some((x) => /^(did|does|do)$/.test(x.low)))));
    if (at >= 0) tokens = tokens.map((t, i) => (i === at ? { ...t, tag: 'GAIN' } : t));
  }
  // "How much does Nvidia make": the company's profit, or yours?
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].tag !== 'SYM' || !/^(does|do|did)$/.test(tokens[i - 1].low)) continue;
    const verb = tokens[i + 1];
    const t = tokens.find((x) => x.tag === 'TIME')?.time;
    if (!mine && /^(make|earn|lose)$/.test(verb?.low ?? '') && (!t || t.unit === 'quarter' || t.unit === 'year')) unclear('I can’t tell whether you mean the company’s own results or your gain on it. I only know your side.');
  }
  // "A NVDA share": one of them.
  tokens = tokens.map((t, i) => {
    const [x, a] = [tokens[i - 1], tokens[i - 2]];
    if (t.low !== 'share' || x?.tag !== 'SYM' || !/^(an?|one|each|per)$/.test(a?.low ?? '')) return t;
    if (has('BUY', 'SELL')) return { ...t, tag: 'NUM', num: { v: 1, unit: 'shares' } };
    return has('GAIN', 'LOSS', 'DIVIDEND', 'RECEIVED', 'COST') ? { ...t, tag: 'UNCLEAR', why: PER_SHARE } : { ...t, tag: 'PRICE' };
  });
  // "How much is one bitcoin": its price.
  tokens = tokens.map((t, i) => (t.low === 'one' && t.tag === 'IT' && tokens[i + 1]?.tag === 'SYM' && /\bhow much (is|does|for) one\b/.test(s) ? { ...t, tag: 'PRICE' } : t));
  // "How much NVDA does VOO have": what the fund holds, not what you hold.
  if (tokens.filter((t) => t.tag === 'SYM').length > 1) {
    const at = tokens.findIndex((t, i) => /^(does|do)$/.test(t.low) && tokens[i + 1]?.tag === 'SYM' && tokens[i + 2]?.tag === 'HAVE');
    if (at >= 0) tokens = tokens.map((t, i) => (i === at + 2 ? { ...t, tag: 'THROUGH' } : t));
  }
  // "My Chase balance", "my Bank of America account": a bank this can't see, not the company's shares.
  tokens = tokens.map((t, i) => (t.tag === 'SYM' && BANKS.has(t.symbol) && t.low !== t.symbol.toLowerCase() && /^(account|accounts|balance|bal|card)$/.test(tokens[i + 1]?.low ?? '') ? { ...t, tag: 'UNCLEAR', why: 'I can only see your Robinhood account, not your other banks.' } : t));
  // "Put 500 into VOO" is dollars, "buy 10 NVDA" is shares, "add 10 to NVDA" could be either.
  tokens = tokens.map((t, i) => {
    if (t.tag !== 'NUM' || t.num.unit !== 'plain' || tokens[i + 1]?.tag === 'SHARES') return t;
    const verb = tokens.slice(0, i).reverse().find((x) => x.tag !== 'FILL' && x.tag !== 'OTHER')?.low ?? '';
    if (/^(put|putting|invest|investing|invested|throw|spend|spent|deposit|deposited|depositing)$/.test(verb)) return { ...t, num: { ...t.num, unit: 'usd' } };
    if (/^(add|adding|added)$/.test(verb) && has('PORTFOLIO', 'CASH') && !has('SYM', 'GROUP')) return { ...t, num: { ...t.num, unit: 'usd' } };
    // "200 in NVDA", "1000 worth of NVDA": dollars.
    const after = tokens[i + 1]?.tag === 'FILL' || tokens[i + 1]?.low === 'worth of' ? tokens[i + 1].low : '';
    if (/^(in|into|worth of)$/.test(after) && tokens.slice(i + 2).find((x) => x.tag !== 'FILL')?.tag === 'SYM' && !/^(add|adding|added|sell|sold|buy|bought|top|over|under)$/.test(verb)) return { ...t, num: { ...t.num, unit: 'usd' } };
    if (/^(add|adding|added)$/.test(verb) && /^(to|into|in)$/.test(tokens[i + 1]?.low ?? '')) return { ...t, tag: 'UNCLEAR', why: `Is that $${t.num.v} or ${t.num.v} shares?` };
    return t;
  });
  // "How much does NVDA cost" asks for its price; "how much did it cost me" asks what you paid.
  if (!mine && /\b(does|do)\b.*\bcost\b/.test(s)) tokens = has('PRICE') ? tokens.filter((t) => t.low !== 'cost') : tokens.map((t) => (t.low === 'cost' ? { ...t, tag: 'PRICE' } : t));
  if (/\b(returns?|gains?|profits?|performance)\b.*\b(with|plus|and) (my |the )?(dividends?|divs?)\b/.test(s)) unclear('I don’t add dividends into your return. Ask for each on its own.');
  if (/\bamount of\b/.test(s) && has('GROUP') && !has('SYM', 'WORTH')) unclear('Do you mean how many, or how much money?');

  // "How much did Apple contribute to this month's gain": a part of a move, not a deposit.
  // Today's parts are in calc-returns.js, which reads the word itself.
  const now = tokens.some((t) => t.tag === 'TIME' && t.time.today);
  if (!now && (/\bcontribut\w*\b.*\bto\b.*\b(gains?|loss|losses|change|move|return|returns|profit|p&l|pnl|performance)\b/.test(s) || (/\bcontribut\w+\b/.test(s) && has('SYM') && has('GAIN', 'LOSS', 'CHANGE')))) tokens = tokens.map((t) => (/^contribut/.test(t.low) ? { ...t, tag: 'SHAREOF' } : t));
  // "Anything not down today": what is up.
  if (!now && /\b(anything|any|which|what|something|everything)\b.*\bnot (down|losing|lost|negative|in the red|red)\b/.test(s)) {
    const at = tokens.findIndex((t, i) => t.tag === 'NOT' && tokens.slice(i + 1).find((x) => x.tag !== 'FILL')?.tag === 'LOSS');
    if (at >= 0) { const loss = tokens.findIndex((t, i) => i > at && t.tag === 'LOSS'); tokens = tokens.filter((t, i) => i !== at).map((t, i) => (i === loss - 1 ? { ...t, tag: 'GAIN', low: 'up' } : t)); }
  }
  // "Dividends month", "interest yr": the one we're in. "Best month" is one of several.
  {
    const list = tokens.filter((t) => t.tag !== 'FILL');
    const at = list.findIndex((t) => t.tag === 'PERIODS');
    if (list.length === 2 && at >= 0 && ['DIVIDEND', 'INCOME', 'INTEREST', 'DEPOSIT', 'TRADE', 'GAIN', 'LOSS', 'SYM'].includes(list[1 - at].tag) && /^(week|month|quarter|year|yr)$/.test(list[at].low)) {
      const { time } = timeAt(['this', list[at].low], 0, book.now);
      tokens = tokens.map((t) => (t === list[at] ? { ...t, tag: 'TIME', time } : t));
    }
  }
  // "What's coming in this month": deposits and income. "Coming in each month" is what usually does.
  if (/\bcoming in\b/.test(s) && !has('DIVIDEND', 'INCOME', 'INTEREST', 'EARNINGS', 'SYM')) tokens = tokens.map((t) => (t.low !== 'coming' ? t : has('PERMONTH', 'BYMONTH', 'PERYEAR') ? { ...t, tag: 'RECEIVED', low: 'bring in' } : has('TIME') ? { ...t, tag: 'MONEYIN' } : t));
  // "NVDA price a month ago and now": two days, not one.
  {
    const at = tokens.findIndex((t, i) => t.tag === 'FILL' && t.low === 'now' && /^(?:and|to)$|\b(?:vs|versus)$/.test(tokens[i - 1]?.low ?? ''));
    if (at > 0 && tokens.slice(0, at).some((t) => t.tag === 'TIME' && t.time.kind === 'point' && !t.time.today)) tokens = tokens.map((t, i) => (i === at - 1 ? { ...t, tag: 'THAN', low: 'vs' } : i === at ? { ...t, tag: 'TIME', time: timeAt(['today'], 0, book.now).time } : t));
  }
  // "When do they pay me the next dividend": whoever pays, not a holding named before.
  if (/\bthey\b/.test(s) && has('DIVIDEND', 'SYM') && has('RECEIVED', 'COST')) tokens = tokens.filter((t) => t.low !== 'they');

  // A minus sign is a fall: "if NVDA goes -10%".
  tokens = tokens.flatMap((t) => {
    if (t.tag !== 'NUM' || !t.sign) return [t];
    const move = t.sign === '-' ? 'FALL' : 'RISE';
    // "nvda -10%", "btc +25% new total": a what-if with nothing around it.
    if (t.num.unit === 'pct' && tokens.every((x) => ['SYM', 'GROUP', 'PORTFOLIO', 'ALL', 'HOLDINGS', 'BENCH', 'NUM', 'FILL', 'TOTAL', 'WORTH', 'ENOUGH'].includes(x.tag) || x.low === 'worth') && tokens.filter((x) => x.tag === 'NUM').length === 1 && has('SYM', 'GROUP', 'PORTFOLIO', 'ALL', 'HOLDINGS', 'BENCH')) return [{ tag: move, text: t.text, low: t.sign === '-' ? 'falls' : 'rises' }, t];
    const other = t.sign === '-' ? 'RISE' : 'FALL';
    if (t.num.unit !== 'pct' || has(other) || has('GAIN') || (has('LOSS') && t.sign === '+')) return t.sign === '-' || t.num.unit === 'pct' ? [t, { tag: 'UNCLEAR', why: 'I’m not sure what the sign means there. Say it in words, like “falls 10%”.', text: t.text, low: '' }] : [t];
    return has(move) || !has('IF') ? (has(move) ? [t] : [t, { tag: 'UNCLEAR', why: 'I’m not sure what the sign means there.', text: '', low: '' }]) : [{ tag: move, text: t.text, low: '' }, t];
  });

  // "If NVDA doesn't fall 10%": the opposite of what the numbers would show.
  const content = tokens.filter((t) => t.tag !== 'FILL');
  const whoDoesnt = /\b(which|what|how many|any)\b.*\b(not|don't|dont) (pay|give)\b/.test(s);
  const noSale = has('REACH', 'TOWARD', 'REBALANCE', 'TARGET') && /\b(without|not) sell(ing)?\b/.test(s);
  if (!noSale && !whoDoesnt && content.some((t, i) => t.tag === 'NOT' && ['FALL', 'RISE', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO', 'REACH', 'BUY', 'SELL', 'GAIN', 'LOSS', 'HAVE', 'RECEIVED'].includes(content[i + 1]?.tag) && !notWhatItSeems(content, i, /\banything\b/.test(s)))) unclear('I don’t work out what didn’t happen. Ask it the other way round.');

  // "nvidia stock", "stock NVDA", "BTC crypto": the group word only describes the holding.
  const drop = new Set();
  tokens.forEach((t, i) => {
    if (t.tag !== 'GROUP' || !/^(stock|etf|fund|crypto|equity)$/.test(t.low)) return;
    const [prev, next] = [tokens[i - 1], tokens[i + 1]];
    const x = prev?.tag === 'SYM' && !prev.stop ? prev : next?.tag === 'SYM' && !t.stop ? next : null;
    if (!x) return;
    const kind = kindOf(x.symbol, book);
    if (/^(etf|fund)$/.test(t.low) ? kind === 'etf' : t.low === 'crypto' ? kind === 'crypto' : true) drop.add(t);
    else if (x === prev && t.low !== 'crypto') unclear(`${x.symbol} isn’t a fund. Which fund do you mean?`);
  });
  tokens.forEach((t, i) => { if (t.tag === 'GROUP' && !drop.has(t) && onlySays(tokens, i, s)) drop.add(t); });
  tokens = tokens.filter((t) => !drop.has(t));

  // "XYZW" on its own, or "XYZW of my account": a ticker you don't hold, or an abbreviation?
  tokens = tokens.map((t, i) => {
    if (t.tag !== 'SYM' || t.held || TICKERS.has(t.symbol) || /^\$/.test(t.text)) return t;
    const alone = tokens.every((x) => x === t || x.tag === 'FILL') || (i === 0 && t.stop === ',');
    return alone || (tokens[i + 1]?.low === 'of' && tokens.slice(i + 2).find((x) => x.tag !== 'FILL')?.tag === 'PORTFOLIO') ? { ...t, tag: 'UNCLEAR', sure: true, why: `I don’t know “${t.text}”. If it’s a ticker, you don’t hold it.` } : t;
  });

  // "This stock", "the stock": the holding we were talking about.
  tokens = tokens.flatMap((t, i) => {
    const noun = tokens[i + 1];
    const one = noun && /^(stock|etf|fund|company|holding|position|coin|share)$/.test(noun.low);
    const after = tokens[i + 2]?.low ?? '';
    if (t.tag === 'POINTER' && noun && (one || (/^(these|those)$/.test(t.low) && ['GROUP', 'HOLDINGS', 'COMPANY'].includes(noun.tag)))) { noun.was = 'IT'; return []; }
    if (t.low === 'the' && one && noun.tag !== 'SHARES' && (!after || /^(is|was|worth|up|down|now|today|price|cost)\b/.test(after))) { noun.was = 'IT'; return []; }
    return [t.was ? { ...t, tag: 'IT' } : t];
  });
  return tokens;
}

const NAMED = ['SYM', 'GROUP', 'HOLDINGS', 'COMPANY', 'WINNERS', 'WORSTS', 'BIGGEST', 'SMALLEST'];
/** What "how much is that worth" is made of: with nothing else, "that" is the previous answer. */
const BARE = new Set(['HOWMUCH', 'WORTH', 'PCT', 'PRICE', 'GAIN', 'LOSS', 'SHARES', 'HAVE', 'COST', 'TOTAL', 'TIME', 'HOWMANY', 'POINTER', 'IT']);

const OF_WHOLE = /\bof (my|the|our) (whole |entire |total )?(portfolio|account|money) (is|are|does|do) (it|this|that)\b/;

/**
 * What "it" (or "that") at tokens[i] stands for: 'here' when the question already
 * named it, 'before' when it's the holding from the previous answer, 'unknown'.
 */
function refersTo(tokens, i, s) {
  const before = tokens.slice(0, i);
  const has = (...tags) => before.some((t) => tags.includes(t.tag));
  const pointer = tokens[i].tag === 'POINTER';
  if (has(...NAMED)) return 'here';
  // "How much would it cost to get to 30 VOO": what follows, not a holding from before.
  if (tokens[i].low === 'it' && /^(cost|take)$/.test(tokens[i + 1]?.low) && tokens.slice(i + 1).some((t) => t.tag === 'SYM')) return 'here';
  // "What percent of my portfolio is it": the portfolio isn't "it".
  if (before.at(-1)?.tag === 'PORTFOLIO' && !has('CASH') && (has('PCT') || OF_WHOLE.test(s))) return 'before';
  // "What dividends does it pay": nor are the dividends.
  if (/^(pay|pays|paid|paying|yield|yields)$/.test(tokens[i + 1]?.low ?? '') && !has('PORTFOLIO')) return 'before';
  // "When did I buy it": the one named before.
  if (['BUY', 'SELL'].includes(before.at(-1)?.tag) && !has('IF') && /\b(?:did|have) (?:i|we)\b/.test(s)) return 'before';
  if (has('PORTFOLIO', 'CASH', 'DIVIDEND', 'INTEREST', 'DEPOSIT', 'WITHDRAW', 'LENDING', 'BUY', 'SELL', 'TRADE', 'INVESTED', 'PEAK', 'TROUGH')) return 'here';
  if (pointer) return tokens.every((t) => BARE.has(t.tag)) && !has('GAIN', 'LOSS', 'COST') ? 'before' : 'here';
  // "What would it do to my account if NVDA fell": "it" is what follows.
  const later = tokens.slice(i + 1);
  if (later.some((t) => t.tag === 'IF') && later.some((t) => ['SYM', 'GROUP'].includes(t.tag))) return 'here';
  return 'before';
}

/** Fillers that say how the words around them relate; the rest are left out of a question's form. */
const JOINS = new Set('of in into on at to for from by with as is are am do does did i how what and per'.split(' '));
/** The question's shape, with concepts for words: "how many btc is my whole account" -> "HOWMANY SYM is PORTFOLIO". */
const formOf = (tokens) => tokens.flatMap((t) => (t.tag !== 'FILL' ? [t.tag === 'IT' || t.tag === 'POINTER' ? 'IT' : t.tag] : t.low.split(' ').map((w) => (w === 'whats' ? 'what' : w)).filter((w) => JOINS.has(w))))
  .join(' ').replace(/\bwhat (?:is|are)\b/g, 'what');

/** Resolves "it", names shared by two holdings and repeats, and collects the parts. */
function finish(q, memory) {
  q.form = formOf(q.tokens);
  q.all = q.tokens; // with the small words, whose place can matter
  let tokens = q.tokens.filter((t) => t.tag !== 'FILL');
  q.resolved = null;
  tokens = tokens.flatMap((t, i) => {
    if (t.tag !== 'IT' && t.tag !== 'POINTER') return [t];
    if (refersTo(tokens, i, q.lower) === 'here') return [];
    // "They" can't be the one holding in the last answer.
    if (memory?.sym && !/^(they|them|ones|these|those)\b/.test(t.low) && !/s$/.test(t.was ? t.low : '')) { q.resolved = memory.sym; return [{ tag: 'SYM', symbol: memory.sym, held: true, text: t.text, low: t.low }]; }
    return [{ ...t, tag: 'IT' }];
  });
  // A name two holdings share (GOOG and GOOGL) means both, where adding them up makes sense, and is unclear elsewhere.
  if (tokens.some((t) => t.also?.length)) {
    const both = tokens.filter((t) => t.tag === 'SYM').length === 1 && tokens.every((t) => ['SYM', 'HOWMUCH', 'HAVE', 'WORTH', 'PCT', 'PORTFOLIO', 'TOTAL', 'IF', 'NUM', 'FALL', 'RISE', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO'].includes(t.tag));
    tokens = tokens.flatMap((t) => {
      if (!t.also?.length) return [t];
      return both ? [t, ...t.also.map((symbol) => ({ ...t, symbol, also: [] }))] : [{ ...t, tag: 'UNCLEAR', why: `You hold ${[t.symbol, ...t.also].join(' and ')}. Which one do you mean?` }];
    });
  }
  // The same holding named twice is one holding.
  const seen = new Set();
  tokens = tokens.filter((t) => t.tag !== 'SYM' || (!seen.has(t.symbol) && seen.add(t.symbol)));
  q.tokens = tokens;
  q.note = tokens.find((t) => t.tag === 'UNCLEAR')?.why ?? null;
  q.syms = tokens.filter((t) => t.tag === 'SYM');
  q.groups = tokens.filter((t) => t.tag === 'GROUP').map((t) => t.group);
  q.nums = tokens.filter((t) => t.tag === 'NUM').map((t) => t.num);
  q.times = tokens.filter((t) => t.tag === 'TIME').map((t) => t.time);
  q.time = q.times[0] ?? null;
  // A reason that holds whatever the other words mean comes before the words.
  const sure = tokens.find((t) => t.sure);
  if (sure) q.note = sure.why;
  q.unknown = sure ? [] : tokens.filter((t) => t.tag === 'UNKNOWN').map((t) => t.text);
  q.tags = tokens.map((t) => t.tag).join(' ');
  const set = new Set(tokens.map((t) => t.tag));
  q.has = (...tags) => tags.some((t) => set.has(t));
  q.set = set;
  return q;
}
