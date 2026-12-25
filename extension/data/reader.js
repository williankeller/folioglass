// Reads a wording the calculator's rules don't know, by matching it to one of the
// plain questions they do ("How much is my {SYM} worth?"). The rules go first and
// always do the calculating: this never produces a number, only the question to
// ask them instead, or a few to choose from.
//
// A match is only taken as sure when
//   - every holding, group, number and period in the question has a place in the
//     plain one, and every place is filled from the question (or from the one
//     before it, in a follow-up);
//   - every word that can turn a question around ("not", "without", "before",
//     "worst") is one that people used for that very question in the training data;
//   - its confidence is above a level set on wordings the network never saw.
//
// The weights (reader.bin, made by scripts/ask-reader) come with the extension
// and are read once. Until then, and if that fails, matchQuestion() returns null.

import { openWeights, scoresFor, wordPieces } from './reader-net.js';
import { slotsOf } from './reader-slots.js';

/**
 * Words that change what is asked. A question with one of these is only answered
 * as a plain question that was asked with it before.
 */
export const TURNS = new Set((
  "not no never none nothing without except excluding exclude excludes minus less more least most fewer only just if would could unless until before after since instead other others another rest else " +
  'half double twice triple both each every per average avg first last next previous oldest newest latest best worst biggest smallest largest lowest highest top bottom higher lower ' +
  'up down gain gains gained loss losses lost lose losing winner winners loser losers green red rise fall drop dropped ' +
  'buy bought buying sell sold selling sale purchase purchases deposit deposited deposits withdraw withdrew withdrawal withdrawals transfer transferred put ' +
  'dividend dividends interest earnings lending cash fees fee tax taxes target targets goal ' +
  'percent percentage % shares count many when which why who where should average total overall ' +
  'day days week weeks weekly month months monthly year years yearly annual annually quarter daily yesterday tomorrow today ago ' +
  'above under over below than vs versus against compared difference between combined together ' +
  'old expected yield price paid cost value worth high low peak list all').split(' '));

/** The words of a wording that can turn it around. */
export const turnsIn = (text) => [...new Set((text.match(/[a-z]+(?:n't)?|%/g) ?? []).flatMap((w) => (/n't$/.test(w) ? ['not'] : TURNS.has(w) ? [w] : [])))];

const ACCEPTS = { USD: ['USD', 'N'], PRICE: ['USD', 'N'], PCT: ['PCT'], N: ['N'], SHARES: ['SHARES', 'N'] };
const KIND = { SYM: 'SYM', GROUP: 'GROUP', TIME: 'TIME' };
const money = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const WRITE = { USD: (s) => money(s.value), PRICE: (s) => money(s.value), PCT: (s) => `${s.value}%`, N: (s) => String(s.value), SHARES: (s) => String(s.value) };

/** The places in a plain question: "{SYM2}" -> { key: 'SYM2', type: 'SYM' }. */
export const placesOf = (canonical) => [...new Set([...canonical.matchAll(/\{([A-Z]+)(\d?)\}/g)].map((m) => m[0]))].map((s) => ({ key: s.slice(1, -1), type: s.replace(/[{}\d]/g, '') }));

/** Every way to give each numbered place its own number from the question. */
function pairings(places, nums) {
  if (!places.length) return [[]];
  const [p, ...rest] = places;
  return nums.flatMap((n) => (ACCEPTS[p.type]?.includes(n.name) ? pairings(rest, nums.filter((x) => x !== n)).map((r) => [[p.key, n], ...r]) : []));
}

/**
 * Puts a question's slots into a plain question's places: { fill: { SYM: slot, ... },
 * carried: [places filled from the question before] }, or null when one is left
 * over or missing. swapped: the first holding said belongs in the second place.
 */
export function fitSlots(intent, slots, { before = [], swapped = false } = {}) {
  const fill = {};
  const carried = [];
  const fixed = [...(intent.fixed ?? [])];
  let mine = slots.filter((s) => {
    const at = fixed.findIndex((f) => f.kind === s.kind && String(f.value) === String(s.value));
    if (at < 0) return true;
    fixed.splice(at, 1);
    return false;
  });
  if (fixed.length) return null; // the plain question says "today", and this one doesn't
  for (const kind of Object.keys(KIND)) {
    const places = intent.places.filter((p) => p.type === kind);
    let have = mine.filter((s) => s.kind === kind);
    // "My best stock" is any holding; "my ETFs" is a group.
    if (kind === 'GROUP' && !places.length) have = have.filter((s) => !s.loose);
    if (have.length > places.length) return null;
    if (have.length < places.length) {
      const old = before.filter((s) => s.kind === kind && !have.some((h) => h.value === s.value));
      if (old.length < places.length - have.length || (old.length > places.length - have.length)) return null;
      carried.push(...old.map((s) => s.kind));
      have = [...old, ...have];
    }
    if (swapped && have.length === 2) have.reverse();
    places.forEach((p, i) => { fill[p.key] = have[i]; });
    mine = mine.filter((s) => s.kind !== kind);
  }
  const numbers = intent.places.filter((p) => ACCEPTS[p.type]);
  if (mine.length !== numbers.length) return null;
  const ways = pairings(numbers, mine);
  if (!ways.length) return null;
  // "200" and "300" could each go in either place.
  for (const [key, s] of ways[0]) fill[key] = s;
  return { fill, carried, unsure: ways.length > 1 && new Set(ways.map((w) => JSON.stringify(w.map(([k, s]) => [k, s.value])))).size > 1 };
}

/** The plain question with its places filled in. */
export function written(intent, fill) {
  const s = intent.canonical.replace(/(\b(?:in|on|over|for|during|at) )?\{([A-Z]+\d?)\}/g, (whole, lead, key) => {
    const slot = fill[key];
    const type = key.replace(/\d/, '');
    const text = WRITE[type] ? WRITE[type](slot) : slot.fill;
    // "In {TIME}" with "in October", "over {TIME}" with "this month".
    return lead && type === 'TIME' && /^(?:in|on|over|for|during|at|since|before|after|until|from|between|this|last|today|yesterday)\b/i.test(text) ? text : `${lead ?? ''}${text}`;
  });
  return s[0].toUpperCase() + s.slice(1);
}

/** Makes a matcher from an opened weights file. */
export function makeMatcher(weights) {
  const { meta, vocab } = weights;
  // Common words the network has whole: what a misspelled name can't be.
  const isWord = (w) => vocab.has(w);
  const intents = meta.intents.map((x) => ({ ...x, places: placesOf(x.canonical), turns: new Set(x.turns ?? []) }));

  /** Every plain question with its probability, best first. */
  function rank(text, about = '') {
    const { ids, second } = wordPieces(text, vocab, about);
    const raw = scoresFor(ids, second, weights);
    const top = Math.max(...raw);
    const p = Array.from(raw, (x) => Math.exp((x - top) / (meta.heat ?? 1)));
    const total = p.reduce((a, b) => a + b, 0);
    const out = new Map(); // intent number -> { p, swapped }
    meta.classes.forEach(([i, swapped], k) => {
      const x = out.get(i) ?? { i, p: 0, swap: 0 };
      x.p += p[k] / total;
      if (swapped) x.swap += p[k] / total;
      out.set(i, x);
    });
    return [...out.values()].sort((a, b) => b.p - a.p);
  }

  function match(question, book, frame = null) {
    const read = slotsOf(question, book, isWord);
    if (read.blocked || !read.text || read.text.split(' ').length > 40) return null;
    const past = frame?.text ? slotsOf(frame.text, book, isWord) : null;
    const before = past ? [...past.slots] : [];
    if (frame?.sym && !before.some((s) => s.kind === 'SYM')) before.push({ kind: 'SYM', name: 'SYM', value: frame.sym, fill: frame.sym });
    const turns = turnsIn(read.text);
    const ranked = rank(read.text, past?.text ?? '');
    const none = ranked.find((x) => x.i < 0)?.p ?? 0;
    const list = [];
    for (const { i, p, swap } of ranked) {
      if (i < 0 || p < 0.01 || list.length >= 6) continue;
      const intent = intents[i];
      const fit = fitSlots(intent, read.slots, { before, swapped: swap > p / 2 });
      if (!fit) continue;
      const unknown = turns.filter((w) => !intent.turns.has(w));
      list.push({ id: intent.id, p, question: written(intent, fit.fill), unknown, carried: fit.carried, unsure: fit.unsure, first: ranked[0].i === i });
    }
    if (!list.length) return { status: 'none', none, list, read };
    const [best] = list;
    const sure = best.first && best.p >= meta.sure && !best.unknown.length && !best.unsure && !read.odd.length;
    return { status: sure ? 'sure' : best.p >= meta.maybe && none < 0.5 ? 'maybe' : 'none', none, list, read };
  }
  return { match, rank, isWord, intents, meta };
}

let matcher = null;
let loading = null;

/** Reads the weights that come with the extension. Safe to call often; resolves to whether it can match. */
export function loadReader(read = () => fetch(new URL('./reader.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`reader.bin: ${r.status}`); return r.arrayBuffer(); })) {
  loading ??= read().then((buffer) => { matcher = makeMatcher(openWeights(buffer)); return true; }).catch(() => { loading = null; return false; });
  return loading;
}
/** Forgets the weights: for tests of what happens without them. */
export const unloadReader = () => { matcher = null; loading = null; };

/**
 * The plain question a wording stands for: { status: 'sure' | 'maybe' | 'none',
 * list: [{ id, question, p }], read }, or null when the weights aren't loaded or
 * the question can't be answered whatever its wording. frame: the memory of the
 * answer before, { sym, text }, for follow-ups.
 */
export const matchQuestion = (text, book, frame = null) => matcher?.match(text, book, frame) ?? null;
