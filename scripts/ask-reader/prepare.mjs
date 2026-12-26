// Turns the written wordings into what train.py reads: every {place} gets a real
// value, the text gets typos and the like, and then it goes through the
// extension's own reading (reader-slots.js, reader-net.js), so that training sees
// exactly what the panel will see. Usage, from the repo's root:
//   node scripts/ask-reader/prepare.mjs --data <folder of .jsonl> --base <bge-micro-v2 folder> --out <folder>
//        [--hold writer1,writer2] [--fold 2/6] [--copies 3] [--intents file] [--none file] [--seed 7]
// --fold 2/6 also holds out every sixth line without an answer, and of new.jsonl, from the second on.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { makeBook, calculate } from '../../extension/data/calculator.js';
import { inOne, slotsOf } from '../../extension/data/reader-slots.js';
import { gramsOf, wordPieces, normal } from '../../extension/data/reader-net.js';
import { fitSlots, placesOf, saidAs, turnsIn, written } from '../../extension/data/reader.js';
import { makeAccount } from '../../test/fixtures/ask-account.mjs';
import { dice, blur } from './noise.mjs';
import { valuesFor, filled } from './fill.mjs';
import { cuesOf } from './opposites.mjs';
import { sessionsOf } from './sessions.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const here = new URL('.', import.meta.url).pathname;
const [data, base, out] = ['data', 'base', 'out'].map((n) => arg(n) ?? (() => { throw new Error(`--${n} is needed`); })());
const hold = new Set((arg('hold', '') || '').split(',').filter(Boolean));
const copies = Number(arg('copies', 3));
// Real questions count for more than those written from the list: more noisy copies of each, and fewer of the others.
const real = Number(arg('real', 8));
const listed = arg('listed', '1');
const COMMON = Number(arg('words', 5000));
const [fold, folds] = (arg('fold', '0/1')).split('/').map(Number);
const GRAMS = 16384;
const d = dice(Number(arg('seed', 7)));
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const listOf = (x) => (Array.isArray(x) ? x : x.intents ?? x.examples ?? x.none ?? Object.values(x));

export const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const bert = readFileSync(join(base, 'vocab.txt'), 'utf8').split('\n').map((w) => w.trim());
// BERT lists whole words by how common they are, from "the" on.
const start = bert.indexOf('the');
const whole = bert.slice(start).filter((w) => /^[a-z]+$/.test(w)).slice(0, COMMON);
const english = new Set(whole);
const isWord = (w) => english.has(w);

// ---- The plain questions ------------------------------------------------------------

const intents = listOf(read(arg('intents', join(here, 'intents.json')))).map((x) => ({ ...x, timed: x.with?.TIME ?? null, places: placesOf(x.with?.TIME ?? x.canonical) }));
const number = new Map(intents.map((x, i) => [x.id, i]));
if (number.size !== intents.length) throw new Error('Two intents share an id');
const trouble = [];
for (const x of intents) {
  // What the plain question itself pins down: slots that aren't its places. "0%" is what a blank stands for.
  const values = valuesFor(x.canonical, d, x);
  const got = slotsOf(filled(x.canonical, values), book, isWord).slots;

  const spoken = Object.entries(values).map(([k, v]) => [k.replace(/\d/, ''), v]);
  x.fixed = got.filter((s) => {
    const at = spoken.findIndex(([k, v]) => (s.kind === 'NUM' ? !['SYM', 'FUND', 'GROUP', 'TIME'].includes(k) && v.value === s.value : s.kind === (k === 'FUND' ? 'SYM' : k) && (k === 'TIME' || v.value === s.value)));
    if (at >= 0) spoken.splice(at, 1);
    return at < 0 && !s.loose;
  });
  x.today = x.fixed.some((s) => s.time?.today);
  x.said = x.fixed.filter((s) => !s.time?.today && s.value !== 0 && ['NUM', 'TIME'].includes(s.kind)).map(saidAs);
  if (spoken.length) trouble.push(`${x.id}: the reading loses ${spoken.map(([k, v]) => `{${k}} "${v.say}"`).join(', ')} in "${filled(x.canonical, values)}"`);
}

/** What the calculator says to a plain question filled with some values, and to the same with pairs turned around. */
const answer = (q) => { const r = calculate(q, book); return r.status === 'answered' ? JSON.stringify(r.parts.flatMap((p) => p.values.map((v) => (typeof v.v === 'number' ? Math.abs(v.v).toFixed(2) : v.v))).sort()) : null; };
for (const x of intents) {
  for (const form of [x.canonical, x.timed].filter(Boolean)) {
    const tries = [0, 1, 2, 3].map(() => {
      const { slots } = slotsOf(filled(form, valuesFor(form, d, x)), book, isWord);
      const [a, b] = [false, true].map((swapped) => { const fit = fitSlots(x, slots, { swapped, now: NOW }); return fit && written(x, fit); });
      return a ? { q: a, a: answer(a), b: b === a ? null : answer(b) } : { q: null };
    });
    // Losing to a page that hasn't been read isn't the plain question's fault; the made-up account has them all.
    if (!tries.some((t) => t.q)) trouble.push(`${x.id}: its own places don’t fit "${form}"`);
    else if (tries.every((t) => !t.a)) trouble.push(`${x.id}: the calculator doesn’t answer "${tries.find((t) => t.q).q}"`);
    if (placesOf(form).some((p) => /2$/.test(p.key))) x.even = (x.even ?? true) && tries.some((t) => t.a) && tries.every((t) => !t.a || t.a === t.b);
  }
}

// ---- The wordings ---------------------------------------------------------------------

const lines = [];
const wrong = {};
for (const f of existsSync(data) ? readdirSync(data).filter((x) => x.endsWith('.jsonl')).sort() : []) {
  const who = basename(f, '.jsonl');
  if (listed === '0' && who !== 'none' && who !== 'new') continue; // to see what the wordings written from the list add
  let n = 0;
  for (const l of readFileSync(join(data, f), 'utf8').split('\n')) {
    if (!l.trim()) continue;
    let x;
    try { x = JSON.parse(l); } catch { wrong.unreadable = (wrong.unreadable ?? 0) + 1; continue; }
    if (x.i !== 'none' && !number.has(x.i)) { wrong[`unknown intent ${x.i}`] = (wrong[`unknown intent ${x.i}`] ?? 0) + 1; continue; }
    if (typeof x.q === 'string' && x.q.trim()) lines.push({ who, i: x.i === 'none' ? -1 : number.get(x.i), q: x.q, f: !!x.f, held: hold.has(who) || ((x.i === 'none' || who === 'new') && folds > 1 && n++ % folds === fold % folds), kind: x.kind ?? null });
  }
}
for (const [i, x] of intents.entries()) for (const q of [x.canonical, ...(x.examples ?? [])]) lines.push({ who: 'intents', i, q: typeof q === 'string' ? q : q.q, f: false, held: false });
const noneFile = arg('none', join(here, 'none.json'));
if (existsSync(noneFile)) for (const q of listOf(read(noneFile)).flatMap((x) => (typeof x === 'string' ? [x] : x.examples ?? [x.q ?? x.canonical])).filter(Boolean)) lines.push({ who: 'intents', i: -1, q, f: false, held: false });

// Figures that writers use for a question without a place for them, twice or more: "the 30 day rule".
const loose = {};
for (const l of lines) {
  if (l.i < 0 || l.held) continue;
  const values = valuesFor(l.q, d, intents[l.i]);
  const left = Object.keys(values).length ? new Set(Object.entries(values).map(([, v]) => slotsOf(v.say, book, isWord).slots[0]?.value)) : new Set();
  for (const s of slotsOf(filled(l.q, values), book, isWord).slots) if (['NUM', 'TIME', 'GROUP'].includes(s.kind) && !left.has(s.value)) ((loose[l.i] ??= {})[saidAs(s)] ??= new Set()).add(l.who + l.q);
}
for (const [i, by] of Object.entries(loose)) intents[i].said = [...new Set([...intents[i].said, ...Object.entries(by).filter(([, who]) => who.size >= 2).map(([w]) => w)])];

// Conversations: each follow-up with the question before it, in plain words. Left out
// where the plain question has something neither of them says ("480 more on top"):
// no sum is ever the network's to make, and no question its to complete.
const talks = [];
const folder = join(data, 'talk');
const lost = { 'has no plain question': 0, 'says something of its own': 0, 'can be answered after all': 0 };
for (const f of listed !== '0' && existsSync(folder) ? readdirSync(folder).filter((x) => x.endsWith('.jsonl')).sort() : []) {
  const who = `talk-${basename(f, '.jsonl')}`;
  for (const l of readFileSync(join(folder, f), 'utf8').split('\n').filter(Boolean)) {
    const { turns } = JSON.parse(l);
    let past = null;
    turns.forEach((t, k) => {
      const means = slotsOf(t.means, book, isWord);
      const i = t.i === 'none' ? -1 : number.get(t.i);
      const fit = i >= 0 ? [false, true].map((swapped) => fitSlots(intents[i], means.slots, { swapped, now: NOW })).find(Boolean) : null;
      const plain = fit ? written(intents[i], fit) : t.means;
      if (k && past) {
        const own = slotsOf(t.q, book, isWord);
        const there = (v) => [...own.slots, ...past.slots].some((s) => s.kind === v.kind && String(s.value) === String(v.value));
        if (i === undefined || (i >= 0 && !fit)) lost['has no plain question']++;
        else if (i >= 0 && !Object.values(fit.fill).every(there)) lost['says something of its own']++;
        else if (i < 0 && calculate(t.means, book).status === 'answered') lost['can be answered after all']++;
        else talks.push({ who, held: hold.has(who), i, q: t.q, about: past.q, fill: fit ? Object.fromEntries(Object.entries(fit.fill).map(([key, s]) => [key, s.value])) : {}, plain });
      }
      past = { q: plain, slots: slotsOf(plain, book, isWord).slots };
    });
  }
}

const byKind = {}; // wordings that name each kind of place, to stand for the question before
for (const l of lines) if (l.i >= 0 && !l.f && !l.held) for (const p of placesOf(l.q)) (byKind[p.type] ??= []).push(l);
const any = lines.filter((l) => l.i >= 0 && !l.f && !l.held);

/** One row: the text as the panel would read it, with the question before when it leans on one. */
function row(l, noisy, before = null) {
  const x = l.i < 0 ? null : intents[l.i];
  const values = valuesFor(l.q, d, x ?? {});
  const text = filled(noisy ? blur(l.q, d) : l.q, values);
  const got = slotsOf(text, book, isWord);
  let past = null;
  const beforeText = before && filled(before.q, valuesFor(before.q, d, intents[before.i] ?? {}));
  if (before) past = slotsOf(beforeText, book, isWord);
  let swapped = false;
  let fits = null;
  if (x) {
    const valueOf = (k, v) => (/^TIME/.test(k) ? slotsOf(v.say, book, isWord).slots.find((s) => s.kind === 'TIME')?.value : v.value);
    const right = (swap) => {
      const fit = got.blocked ? null : fitSlots(x, got.slots, { before: past?.slots ?? [], swapped: swap, leans: l.f, now: NOW });
      return !!fit && Object.entries(values).every(([k, v]) => String(fit.fill[k]?.value) === String(valueOf(k, v)));
    };
    fits = right(false);
    if (!fits && right(true)) { fits = true; swapped = true; }
  }
  const both = past ? inOne(past, got) : null;
  return { text, read: both?.text ?? got.text, past: both?.about ?? '', about: beforeText ?? '', slots: got.slots, i: l.i, swapped, fits, who: l.who, kind: l.kind, f: l.f, blocked: got.blocked, place: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.say])) };
}

/** A question before this one that names what it leaves out. */
function beforeFor(l) {
  const missing = l.i < 0 ? [] : intents[l.i].places.map((p) => p.type).filter((t) => !l.q.includes(`{${t}`) && (t !== 'TIME' || !intents[l.i].timed || d.chance(0.5)));
  for (const t of missing) if (byKind[t]?.length) return d.pick(byKind[t]);
  return any.length ? d.pick(any) : null;
}

const rows = { train: [], held: [] };
const slotsRight = { n: 0, right: 0, missed: [] };
for (const l of lines) {
  const { held } = l;
  const before = l.f ? beforeFor(l) : null;
  const clean = row(l, false, before);
  if (clean.fits != null) { slotsRight.n++; if (clean.fits) slotsRight.right++; else if (slotsRight.missed.length < 4000) slotsRight.missed.push(`${intents[l.i].id} | ${l.q} | ${clean.text} | ${clean.read}${clean.blocked ? ` | ${clean.blocked}` : ''}${l.f ? ' | f' : ''}`); }
  if (held) { rows.held.push(clean); continue; }
  rows.train.push(clean);
  for (let k = 1; k < copies; k++) {
    const r = row(l, true, before);
    // A garbled name or number would teach the wrong thing.
    if (l.i >= 0 && clean.fits && !r.fits && !l.f) continue;
    rows.train.push(r);
  }
}

// ---- Classes, words and token numbers ----------------------------------------------------

/** A follow-up as the panel would read it, after the question before it. */
function talkRow(t, noisy) {
  const got = slotsOf(noisy ? blur(t.q, d) : t.q, book, isWord);
  const past = slotsOf(t.about, book, isWord);
  if (!got.text || got.blocked) return null;
  const both = inOne(past, got);
  let swapped = false;
  if (t.i >= 0) {
    const ok = (swap) => [true, false].some((leans) => { const fit = fitSlots(intents[t.i], both.slots, { before: both.before, swapped: swap, leans, now: NOW }); return fit && Object.entries(t.fill).every(([k, v]) => String(fit.fill[k]?.value) === String(v)) && Object.keys(fit.fill).length === Object.keys(t.fill).length; });
    if (!ok(false)) { if (!ok(true)) return noisy ? null : { misfit: true }; swapped = true; }
  }
  return { text: t.q, read: both.text, about: t.about, past: both.about, i: t.i, swapped, fits: true, who: t.who, f: true, place: {}, plain: t.plain };
}
let misfits = 0;
for (const t of talks) {
  const clean = talkRow(t, false);
  if (clean?.misfit) { misfits++; if (misfits <= 4000) slotsRight.missed.push(`talk ${intents[t.i].id} | ${t.about} >> ${t.q} | ${t.plain}`); }
  if (t.held) { rows.held.push(clean?.misfit || !clean ? { text: t.q, read: slotsOf(t.q, book, isWord).text || '?', about: t.about, past: slotsOf(t.about, book, isWord).text, i: t.i, swapped: false, fits: false, who: t.who, f: true, place: {}, plain: t.plain } : clean); continue; }
  if (!clean || clean.misfit) continue;
  rows.train.push(clean);
  for (let k = 1; k < copies + 1; k++) { const r = talkRow(t, true); if (r) rows.train.push(r); }
}
// Questions that stand by themselves, in a conversation about something else.
const others = [...new Set(talks.filter((t) => !t.held).map((t) => t.about))];
if (others.length) {
  for (const r of rows.train.filter((x) => !x.f && x.who !== 'intents')) {
    if (!d.chance(0.2)) continue;
    const past = slotsOf(d.pick(others), book, isWord); const got = slotsOf(r.text, book, isWord);
    const both = inOne(past, got);
    rows.train.push({ ...r, read: both.text, past: both.about });
  }
  // The same for some of those held out: asked after something else, they should get what they get alone.
  for (const r of rows.held.filter((x) => !x.f)) {
    if (!d.chance(0.2)) continue;
    const about = d.pick(others); const both = inOne(slotsOf(about, book, isWord), slotsOf(r.text, book, isWord));
    rows.held.push({ ...r, about, read: both.text, past: both.about, new: true });
  }
}

// Whole sessions of people who asked first and were labelled afterwards. A question of its own is
// read alone and after the one before it; a follow-up only after it. `missing` ones teach nothing.
const nature = join(data, 'natural');
const natural = { rows: 0, held: 0, misfits: 0 };
for (const f of real && existsSync(nature) ? readdirSync(nature).filter((x) => x.endsWith('.jsonl')).sort() : []) {
  const who = `natural-${basename(f, '.jsonl')}`;
  if (hold.has(who)) { natural.held++; continue; } // scored as whole sessions, by natural.mjs
  for (const turns of sessionsOf(join(nature, f))) {
    let past = null;
    for (const t of turns) {
      const i = t.i === 'none' ? -1 : number.get(t.i);
      const about = past; if (t.plain.length) [past] = t.plain;
      if (t.i === 'missing' || i === undefined || (i >= 0 && !t.plain.length)) continue;
      const want = i < 0 ? null : slotsOf(t.plain[0], book, isWord).slots.map((s) => `${s.kind}:${s.value}`);
      for (const before of t.kind === 'follow' ? [about].filter(Boolean) : [null, about].slice(0, about ? 2 : 1)) {
        for (let k = 0; k < (before && t.kind !== 'follow' ? Math.ceil(real / 3) : real); k++) {
          const text = k ? blur(t.q, d) : t.q;
          const got = slotsOf(text, book, isWord);
          if (!got.text || got.blocked) continue;
          const both = before ? inOne(slotsOf(before, book, isWord), got) : { text: got.text, about: '', slots: got.slots, before: [] };
          let swapped = false;
          if (i >= 0) {
            const ok = (swap) => [true, false].some((leans) => { const fit = fitSlots(intents[i], both.slots, { before: both.before, swapped: swap, leans, now: NOW }); return fit && Object.values(fit.fill).every((s) => want.includes(`${s.kind}:${s.value}`)) && written(intents[i], fit) === t.plain[0]; });
            if (!ok(false)) { if (ok(true)) swapped = true; else if (k) continue; else natural.misfits++; }
          }
          rows.train.push({ text, read: both.text, past: both.about, about: before ?? '', slots: got.slots, i, swapped, fits: true, who, f: true, place: {} });
          natural.rows++;
        }
      }
    }
  }
}

const swaps = {};
for (const r of rows.train) if (r.swapped) swaps[r.i] = (swaps[r.i] ?? 0) + 1;
const classes = [[-1, 0]];
intents.forEach((x, i) => { classes.push([i, 0]); if (swaps[i] >= 6) classes.push([i, 1]); });
const classOf = new Map(classes.map(([i, s], k) => [`${i}:${s}`, k]));

// The words that can turn a question around, and were used for each plain one.
intents.forEach((x) => { x.turns = {}; });
for (const l of lines) if (l.i >= 0 && !l.held) for (const w of turnsIn(slotsOf(filled(l.q, valuesFor(l.q, d, intents[l.i])), book, isWord).text)) (intents[l.i].turns[w] ??= new Set()).add(l.who === 'intents' ? `intents:${l.q}` : l.who + l.q);
for (const x of intents) {
  const always = new Set([...turnsIn(normal(x.canonical)), ...turnsIn(normal(x.timed ?? ''))]);
  const seen = Object.entries(x.turns).filter(([w, by]) => by.size >= 2 || always.has(w)).map(([w]) => w);
  x.turns = [...new Set([...always, ...seen])].sort();
}

const said = {};
for (const r of rows.train) if (r.i >= 0) (said[intents[r.i].id] ??= new Set()).add(r.read);
const cues = cuesOf(Object.fromEntries(Object.entries(said).map(([id, t]) => [id, [...t]])));

const special = ['[PAD]', '[UNK]', '[CLS]', '[SEP]'];
const places = ['SYM', 'SYM2', 'SYM3', 'TIME', 'TIME2', 'DAY', 'DAY2', 'USD', 'USD2', 'PCT', 'PCT2', 'N', 'N2', 'SHARES', 'SHARES2'].map((p) => `{${p}}`);
const all = new Map(bert.map((w, i) => [w, i]));
const uses = new Map();
for (const r of rows.train) for (const m of `${r.read} ${r.past ?? ''}`.matchAll(/[a-z0-9]+|[^\sa-z0-9]/g)) {
  // The pieces BERT itself would use for this word.
  const w = m[0];
  if (all.has(w)) { uses.set(w, (uses.get(w) ?? 0) + 1); continue; }
  for (let from = 0; from < w.length;) { let to = w.length; while (to > from && !all.has((from ? '##' : '') + w.slice(from, to))) to--; if (to === from) break; const p = (from ? '##' : '') + w.slice(from, to); uses.set(p, (uses.get(p) ?? 0) + 1); from = to; }
}
const pieces = bert.filter((w) => /^##[a-z]{2,}$/.test(w)).slice(0, 900);
const letters = [...'abcdefghijklmnopqrstuvwxyz0123456789'].flatMap((c) => [c, `##${c}`]);
const vocab = [...new Set([...special, ...places, ...[..."?.,!'\"$%&+-/=@()#*"], ...letters, ...whole, ...pieces, ...[...uses].filter(([, n]) => n >= 8).map(([w]) => w)])].filter((w) => places.includes(w) || all.has(w));
const ids = new Map(vocab.map((w, i) => [w, i]));

const code = (r) => { const { ids: x, second } = wordPieces(r.read, ids, r.past ?? ''); return { x, s: second, g: gramsOf(r.read, GRAMS, r.past ?? ''), y: classOf.get(`${r.i}:${r.swapped ? 1 : 0}`) ?? classOf.get(`${r.i}:0`) }; };
mkdirSync(out, { recursive: true });
const writers = [...new Set(rows.train.map((r) => r.who))];
writeFileSync(join(out, 'data.json'), JSON.stringify({
  grams: GRAMS, vocab, from: vocab.map((w) => all.get(w) ?? -1), classes,
  intents: intents.map(({ id, canonical, timed, time, turns, today, said, even }) => ({ id, canonical, turns, ...(timed ? { timed } : {}), ...(time ? { time } : {}), ...(even ? { even } : {}), ...(today ? { today } : {}), ...(said.length ? { said } : {}), ...(cues[id] ? { cues: cues[id] } : {}) })),
  train: rows.train.map((r) => ({ ...code(r), t: r.read, b: r.past ?? '', w: writers.indexOf(r.who) })),
  held: rows.held.map((r) => ({ ...code(r), t: r.read, b: r.past ?? '' })),
}));
writeFileSync(join(out, 'held.json'), JSON.stringify(rows.held.map(({ text, about, i, who, kind, f, fits, place, plain, new: isNew }) => ({ text, about, id: i < 0 ? null : intents[i].id, who, kind, f, fits, place, ...(plain ? { plain } : {}), ...(isNew ? { new: true } : {}) }))));
writeFileSync(join(out, 'missed.txt'), slotsRight.missed.join('\n'));

console.log(`${intents.length} plain questions, ${classes.length} classes, ${vocab.length} word pieces`);
console.log(`${lines.length} wordings: ${rows.train.length} rows to train on, ${rows.held.length} held out (${[...hold].join(', ') || 'none'})`);
if (talks.length) console.log(`${talks.length} follow-ups in conversations, ${misfits} of them without a place for everything; left out:`, lost);
console.log('Natural sessions:', natural);
console.log(`Slots read right in ${slotsRight.right} of ${slotsRight.n} wordings as written; the rest are in missed.txt`);
if (Object.keys(wrong).length) console.log('Skipped lines:', wrong);
if (trouble.length) console.log(`${trouble.length} plain questions to look at:\n  ${trouble.join('\n  ')}`);
