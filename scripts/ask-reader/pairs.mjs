// What the chooser learns from: each held-out wording with the plain questions
// the matcher, which never saw it, took it for, and which of them are right.
//   node scripts/ask-reader/pairs.mjs --fold <prepare.mjs's folder, with its reader.bin> [--most 8] [--without writer1]
// Writes pairs.json next to them.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calculate, sameAnswer } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, useMatcher } from '../../extension/data/reader.js';
import { book, bytesOf } from './runs.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const dir = arg('fold'); const most = Number(arg('most', 8)); const skip = (arg('without') ?? '').split(',');
const m = makeMatcher(openWeights(bytesOf(join(dir, 'reader.bin'))));
const by = new Map(m.intents.map((x) => [x.id, x]));
useMatcher(null);
const known = new Map();
const plain = (q) => { if (!known.has(q)) known.set(q, calculate(q, book)); return known.get(q); };
const rows = [];
for (const x of JSON.parse(readFileSync(join(dir, 'held.json'), 'utf8'))) {
  if (skip.includes(x.who)) continue;
  const got = m.match(x.text, book, x.about ? { text: x.about } : null, most);
  if (!got) continue;
  const it = by.get(x.id);
  const form = it && (it.timed && x.place.TIME ? it.timed : it.canonical);
  const full = form && [...form.matchAll(/\{([A-Z]+\d?)\}/g)].every((k) => x.place[k[1]] != null);
  const want = full ? plain(form.replace(/\{([A-Z]+\d?)\}/g, (_, k) => x.place[k])) : null;
  // Read right by the rules alone: the matcher isn't asked, but the chooser may as well learn from it.
  const alone = x.about ? null : calculate(x.text, book);
  rows.push({
    who: x.who, f: x.f, id: x.id, kind: x.kind ?? null, text: x.text, read: got.read.text, none: got.none,
    rules: alone && alone.status !== 'declined' ? { right: !!want && sameAnswer(alone, want), status: alone.status } : null,
    list: got.list.map((c) => { const a = plain(c.question); return { id: c.id, q: c.question, t: c.shown, x: c.features, no: c.no, p: c.p, ok: !!x.id && (c.id === x.id || (!!want && want.status !== 'declined' && a.status !== 'declined' && sameAnswer(a, want))), rules: !!alone && alone.status !== 'declined' && sameAnswer(alone, a) }; }),
  });
}
writeFileSync(join(dir, 'pairs.json'), JSON.stringify(rows));
const ask = rows.filter((r) => r.id); const at = (k) => `${((ask.filter((r) => r.list.slice(0, k).some((c) => c.ok)).length / ask.length) * 100).toFixed(1)}%`;
console.log(`${rows.length} wordings, ${ask.length} with an answer: the right one is first for ${at(1)}, in the first 3 for ${at(3)}, 5 ${at(5)}, 8 ${at(8)}`);
