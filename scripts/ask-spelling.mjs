// Checks the spelling fixer in Ask's calculator against a list of common English
// words, most common first, one per line (the list isn't shipped; the PyPI package
// `wordfreq` has one). A real word must never be "corrected" into a money word:
// this prints every one that would be, to add to REAL_WORDS in calc-words.js.
// Then it makes realistic typos of the money words and counts how many are fixed.
//   node scripts/ask-spelling.mjs words.txt [--bare]
// --bare ignores REAL_WORDS, to list everything it has to hold.

import { readFileSync } from 'node:fs';
import { correct } from '../extension/data/calc-read.js';
import { REAL_WORDS } from '../extension/data/calc-words.js';

const words = readFileSync(process.argv[2], 'utf8').split(/\s+/).filter(Boolean);
const bare = process.argv.includes('--bare');
const real = bare ? new Set() : REAL_WORDS;
const changed = words.map((w) => [w, correct(w, [], real)]).filter(([, c]) => c);
console.log(changed.map((c) => c.join(' > ')).join('\n'));
console.log(`${changed.length} of ${words.length} real words would be changed`);

const MONEY = ('dividend dividends portfolio account holdings holding position positions percent percentage shares stocks stock share worth value balance price crypto bitcoin ethereum ' +
  'average return returns gains losses invested investment investments allocation target targets earnings interest deposit deposits deposited withdraw withdrawal yield biggest largest smallest highest lowest ' +
  'bought selling purchase today yesterday month months quarter difference total performance diversified concentrated rebalance harvest nvidia microsoft amazon google tesla apple palantir disney coinbase netflix ' +
  'january february september october november december transactions history expected upcoming received unrealized market').split(' ');
const NEAR = { q: 'wa', w: 'qe', e: 'wr', r: 'et', t: 'ry', y: 'tu', u: 'yi', i: 'uo', o: 'ip', p: 'o', a: 'sq', s: 'ad', d: 'sf', f: 'dg', g: 'fh', h: 'gj', j: 'hk', k: 'jl', l: 'k', z: 'x', x: 'zc', c: 'xv', v: 'cb', b: 'vn', n: 'bm', m: 'n' };
const set = new Set(words);
const kinds = {
  'missing letter': (w, i) => w.slice(0, i) + w.slice(i + 1),
  'doubled letter': (w, i) => w.slice(0, i) + w[i] + w.slice(i),
  'swapped letters': (w, i) => (w[i + 1] ? w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2) : w),
  'neighbouring key': (w, i) => w.slice(0, i) + NEAR[w[i]][0] + w.slice(i + 1),
};
const tally = (name, list) => {
  const typos = list.filter(([t, w]) => t !== w && !set.has(t) && !MONEY.includes(t));
  const root = (w) => w?.replace(/s$/, '');
  const ok = typos.filter(([t, w]) => root(correct(t)) === root(w)).length;
  const wrong = typos.filter(([t, w]) => correct(t) && root(correct(t)) !== root(w));
  console.log(`${name.padEnd(28)} ${((ok / typos.length) * 100).toFixed(1)}% of ${typos.length} fixed, ${wrong.length} to another word${wrong.length ? `: ${[...new Set(wrong.map(([t, w]) => `${t} (${w}) > ${correct(t)}`))].slice(0, 12).join(', ')}` : ''}`);
};
if (!bare) {
  const all = [];
  for (const [name, f] of Object.entries(kinds)) {
    const at = (from, to) => MONEY.flatMap((w) => [...w].map((_, i) => i).slice(from, to).map((i) => [f(w, i), w]));
    tally(name, at(1));
    tally(`${name}, first`, at(0, 1));
    all.push(...at(0));
  }
  tally('all one-slip typos', all);
  const long = MONEY.filter((w) => w.length >= 9);
  tally('two slips, long words', long.flatMap((w) => [2, 3, 4].flatMap((i) => [kinds['missing letter'](kinds['swapped letters'](w, i), w.length - 3), kinds['neighbouring key'](kinds['missing letter'](w, i), w.length - 4)].map((t) => [t, w]))));
}
