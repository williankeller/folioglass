// Makes the wordings people type and dictate out of clean ones: typos, dropped
// small words, short forms, words that sound alike, fillers, capitals. Everything
// is drawn from one seeded generator, so a build can be repeated.

/** A seeded generator of numbers in [0, 1), with helpers. */
export function dice(seed) {
  let a = seed >>> 0;
  const roll = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { roll, chance: (p) => roll() < p, below: (n) => Math.floor(roll() * n), pick: (list) => list[Math.floor(roll() * list.length)] };
}

const NEAR = { a: 'sqz', b: 'vgn', c: 'xvd', d: 'sfe', e: 'wrd', f: 'dgr', g: 'fht', h: 'gjy', i: 'uok', j: 'hku', k: 'jli', l: 'ko', m: 'n', n: 'bm', o: 'ipl', p: 'o', q: 'w', r: 'etf', s: 'adw', t: 'ryg', u: 'yij', v: 'cb', w: 'qes', x: 'zc', y: 'tu', z: 'xa' };
const SHORT = { you: 'u', your: 'ur', are: 'r', what: 'wat', "what's": 'whats', how: 'hw', much: 'mch', many: 'mny', dividend: 'div', dividends: 'divs', portfolio: 'port', account: 'acct', because: 'bc', please: 'pls', people: 'ppl', average: 'avg', month: 'mo', year: 'yr', percent: 'pct', percentage: 'pct', about: 'abt', without: 'w/o', with: 'w', "don't": 'dont', "didn't": 'didnt', "i'm": 'im', "i've": 'ive', right: 'rn', now: 'rn', to: '2', for: '4', and: '&', shares: 'shs', going: 'gonna', the: 'da', transactions: 'txns', have: 'hav', biggest: 'bigest', money: 'mony', of: 'o' };
/** What a phone hears instead. */
const HEARD = { buy: 'by', bought: 'brought', sell: 'cell', sold: 'soled', shares: 'chairs', worth: 'worse', gain: 'gained', cash: 'cache', earned: 'urned', "i've": 'i', cost: 'costs', stock: 'stalk', stocks: 'stocks', dividend: 'divided end', dividends: 'dividends', made: 'maid', know: 'no', paid: 'pay', whole: 'hole', for: 'four', to: 'too', their: 'there', average: 'averages', won: 'one', hold: 'old', holdings: 'holding', price: 'prize', much: 'match', share: 'chair', deposited: 'deposit it', "what's": "what", did: 'do', is: 'has', a: 'uh' };
const FRONT = ['hey', 'hi', 'ok', 'okay so', 'so', 'um', 'uh', 'yo', 'hello', 'please', 'quick question', 'just curious', 'sorry', 'wait', 'hmm', 'tell me', 'can you tell me', 'could you tell me', 'i want to know', 'i was wondering', 'do you know', 'show me', 'remind me', 'help me out', 'be honest', 'real quick', 'alright', 'well', 'honestly', 'also', 'lol'];
const BACK = ['please', 'thanks', 'thank you', 'pls', 'lol', 'exactly', 'roughly', 'approximately', 'right now', 'at the moment', 'do you know', 'if you know', 'just curious', 'tho', 'though', 'again', 'ty', 'for me', 'actually', '?', '??', 'honestly', 'or what', 'anyway'];
const SMALL = new Set("is are the a an my of do does did i in on for to me have has been was so it's".split(' '));
/** Never blurred: the words that turn a question around. */
const KEEP = new Set("not no never without except excluding only if half before after more less most least over under up down buy sell sold bought since but than".split(' '));

const plain = (w) => w.toLowerCase().replace(/[^a-z']/g, '');
const holds = (w) => /[{}$%\d]/.test(w);

function typo(w, d) {
  const i = 1 + d.below(Math.max(1, w.length - 1));
  const kind = d.below(5);
  if (kind === 0 && i < w.length - 1) return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
  if (kind === 1) return w.slice(0, i) + w.slice(i + 1);
  if (kind === 2) return w.slice(0, i) + w[i] + w.slice(i);
  if (kind === 3) { const c = NEAR[w[i]?.toLowerCase()]; return c ? w.slice(0, i) + d.pick([...c]) + w.slice(i + 1) : w; }
  // Vowels are what people misspell most.
  const at = [...w].map((c, k) => (k && /[aeiou]/i.test(c) ? k : -1)).filter((k) => k > 0);
  if (!at.length) return w;
  const k = d.pick(at);
  return w.slice(0, k) + d.pick([...'aeiou']) + w.slice(k + 1);
}

/** One noisy version of a wording, with {placeholders} left alone. names: words of it that are company names. */
export function blur(text, d) {
  let words = text.split(/\s+/);
  const each = (p, change) => { words = words.map((w) => (!holds(w) && d.chance(p) ? change(w) ?? w : w)); };
  const swap = (table) => (w) => { const to = table[plain(w)]; return to && !KEEP.has(plain(w)) ? to + (w.match(/[?.,!]+$/)?.[0] ?? '') : w; };
  const way = d.roll();
  if (way < 0.42) { const p = d.pick([0.1, 0.2, 0.35]); each(p, (w) => (plain(w).length >= 4 && !KEEP.has(plain(w)) ? typo(w, d) : w)); }
  else if (way < 0.57) each(0.5, swap(SHORT));
  else if (way < 0.67) each(0.25, swap(HEARD));
  if (d.chance(0.25)) words = words.filter((w, i) => !(SMALL.has(plain(w)) && !holds(w) && i > 0 && d.chance(0.4)));
  if (d.chance(0.16)) words.unshift(d.pick(FRONT));
  if (d.chance(0.12)) words.push(d.pick(BACK));
  let out = words.join(' ');
  const outside = (f) => { out = out.split(/(\{[A-Z]+\d?\})/).map((s, i) => (i % 2 ? s : f(s))).join(''); };
  const style = d.roll();
  if (style < 0.45) outside((s) => s.toLowerCase());
  else if (style < 0.5) outside((s) => s.toUpperCase());
  if (d.chance(0.5)) out = out.replace(/[?!.]+\s*$/, '');
  if (d.chance(0.35)) outside((s) => s.replace(/['’,]/g, ''));
  return out.replace(/\s+/g, ' ').trim();
}

/** A company name as it gets misspelled. */
export const misspell = (name, d) => (name.length >= 6 && /^[a-z]+$/i.test(name) ? typo(name, d) : name);
