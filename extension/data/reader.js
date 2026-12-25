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
  'early mid late weekend evening night ' +
  'day days week weeks weekly month months monthly year years yearly annual annually quarter daily yesterday tomorrow today ago ' +
  'above under over below than vs versus against compared difference between combined together ' +
  'old expected yield price paid cost value worth high low peak list all').split(' '));

/** The words of a wording that can turn it around. */
export const turnsIn = (text) => [...new Set((text.match(/[a-z]+(?:n't)?|%/g) ?? []).flatMap((w) => (/n't$/.test(w) ? ['not'] : TURNS.has(w) ? [w] : [])))];

const ACCEPTS = { USD: ['USD', 'N'], PRICE: ['USD', 'N'], PCT: ['PCT'], N: ['N'], SHARES: ['SHARES', 'N'] };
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

/** Whether a period is of the kind a plain question is about: `want` is its `time` in intents.json. */
export function timeFits(want, { time = {}, fill = '' }, now) {
  if (want === 'length' || time.kind === 'length') return want === time.kind;
  if (time.event) return want !== 'ahead' && want !== 'day';
  // "This month" ends now, for what has been; "in January" is the next one, for what is to come.
  if (want === 'ahead') return time.to >= now || /^(?:in |for |by )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/i.test(fill);
  if (time.from > now) return false;
  return want !== 'day' || time.kind === 'point';
}

/** How a figure or a period without a place of its own is noted for a plain question. */
export const saidAs = (s) => (s.time?.today ? 'today' : s.kind === 'TIME' ? s.fill.toLowerCase() : s.kind === 'GROUP' ? s.value : `${s.name === 'PCT' ? '%' : ''}${s.value}`);

/** The plain question's form for these places: some have one with a period and one without. */
const formOf = (intent, withTime) => (withTime && intent.timed ? intent.timed : intent.canonical);

/**
 * Puts a question's slots into a plain question's places: { fill: { SYM: slot, ... },
 * places, carried: [kinds filled from the question before] }, or null when one is
 * left over, missing or of the wrong kind. swapped: of two of a kind, the one
 * said first belongs in the second place. leans: whether the question is one that
 * leaves things out, so that a period can be the one before it.
 */
export function fitSlots(intent, slots, { before = [], swapped = false, leans = false, now = Date.now() } = {}) {
  const fill = {};
  const carried = [];
  // "At 0% a year" is in the plain question where none was given.
  let mine = slots.filter((s) => !(intent.today && s.time?.today) && !(s.name === 'PCT' && s.value === 0 && /\b0%/.test(intent.canonical)));
  // Figures people say for this very question, with no place of their own: "the 30 day rule", "since yesterday".
  const extra = (s) => (intent.said ?? []).includes(saidAs(s));
  if (!intent.timed && !/\{TIME/.test(intent.canonical)) mine = mine.filter((s) => s.kind !== 'TIME' || !extra(s));
  const times = mine.filter((s) => s.kind === 'TIME');
  const old = before.filter((s) => s.kind === 'TIME');
  const later = !times.length && intent.timed && leans && old.length === 1 && timeFits(intent.time, old[0], now);
  const places = placesOf(formOf(intent, times.length > 0 || later));
  for (const kind of ['SYM', 'GROUP', 'TIME']) {
    const mineToo = places.filter((p) => p.type === kind || (kind === 'SYM' && p.type === 'FUND'));
    let have = mine.filter((s) => s.kind === kind);
    // "My best stock" is any holding; "my ETFs" is a group.
    if (kind === 'GROUP' && !mineToo.length) have = have.filter((s) => !s.loose && !extra(s));
    if (have.length > mineToo.length) return null;
    if (have.length < mineToo.length) {
      const more = before.filter((s) => s.kind === kind && !have.some((h) => h.value === s.value));
      if (more.length !== mineToo.length - have.length) return null;
      carried.push(...more.map((s) => s.kind));
      have = [...more, ...have];
    }
    const ok = (list) => mineToo.every((p, i) => (p.type !== 'FUND' || list[i].fund) && (kind !== 'TIME' || !intent.time || timeFits(intent.time, list[i], now)));
    const ways = have.length === 2 ? [have, [...have].reverse()].filter(ok) : ok(have) ? [have] : [];
    if (!ways.length) return null;
    const list = ways.length === 2 && swapped ? ways[1] : ways[0];
    mineToo.forEach((p, i) => { fill[p.key] = list[i]; });
    mine = mine.filter((s) => s.kind !== kind);
  }
  const numbers = places.filter((p) => ACCEPTS[p.type]);
  if (mine.length > numbers.length) mine = mine.filter((s) => !extra(s));
  if (mine.length !== numbers.length) return null;
  const ways = pairings(numbers, mine);
  if (!ways.length) return null;
  for (const [key, s] of ways.length > 1 && swapped ? ways.at(-1) : ways[0]) fill[key] = s;
  return { fill, places, carried };
}

const LEADS = /^(?:in|on|over|for|during|at|since|before|after|until|from|between|by)\b/i;
const ALONE = /^(?:this|last|past|next|the|today|yesterday|ytd|year|all|so|tomorrow)\b|\bago$/i;
/** The plain question with its places filled in. */
export function written(intent, { fill }) {
  const s = formOf(intent, !!fill.TIME).replace(/(\b(?:in|on|over|for|during|at) )?\{([A-Z]+\d?)\}/g, (whole, lead, key) => {
    const slot = fill[key];
    const type = key.replace(/\d/, '');
    if (type !== 'TIME') return `${lead ?? ''}${WRITE[type] ? WRITE[type](slot) : slot.fill}`;
    if (slot.time?.kind === 'length') return `${lead ?? ''}${slot.fill}`;
    // "In {TIME}" with "in October"; "worth {TIME}" with "monday". The "in" of "came in" stays.
    if (LEADS.test(slot.fill)) return lead && /\bcame in \{TIME/.test(intent.canonical) && !/^in /i.test(slot.fill) ? `${lead}${slot.fill}` : slot.fill;
    return `${lead ?? (ALONE.test(slot.fill) ? '' : slot.time?.kind === 'point' ? 'on ' : 'in ')}${slot.fill}`;
  });
  return s[0].toUpperCase() + s.slice(1);
}

/** Makes a matcher from an opened weights file. */
export function makeMatcher(weights) {
  const { meta, vocab } = weights;
  // Common words the network has whole: what a misspelled name can't be.
  const isWord = (w) => vocab.has(w);
  const intents = meta.intents.map((x) => ({ ...x, turns: new Set(x.turns ?? []) }));

  // One question is worked out again after each page that is read for it.
  const ranks = new Map();
  /** Every plain question with its probability, best first. */
  function rank(text, about = '') {
    const known = `${text}\n${about}`;
    if (ranks.has(known)) return ranks.get(known);
    if (ranks.size > 50) ranks.clear();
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
    const list = [...out.values()].sort((a, b) => b.p - a.p);
    ranks.set(known, list);
    return list;
  }

  function match(question, book, frame = null) {
    const read = slotsOf(question, book, isWord);
    if (read.blocked || !read.text || read.text.split(' ').length > 40) return null;
    const past = frame?.text ? slotsOf(frame.text, book, isWord) : null;
    const before = past ? [...past.slots] : [];
    if (frame?.sym && !before.some((s) => s.kind === 'SYM')) before.push({ kind: 'SYM', name: 'SYM', value: frame.sym, fill: frame.sym });
    const turns = turnsIn(read.text);
    // "And the Disney?", "how much was it": says less than a question of its own.
    const leans = read.points || /^(?:and|what about|how about|same|or)\b/.test(read.text) || read.text.replace(/\{\w+\}/g, '').split(/\s+/).filter(Boolean).length <= 3;
    const ranked = rank(read.text, past?.text ?? '');
    const none = ranked.find((x) => x.i < 0)?.p ?? 0;
    const list = [];
    for (const { i, p, swap } of ranked) {
      if (i < 0 || p < 0.01 || list.length >= 6) continue;
      const intent = intents[i];
      const fit = fitSlots(intent, read.slots, { before, swapped: swap > p / 2, leans, now: book.now });
      if (!fit) continue;
      const unknown = turns.filter((w) => !intent.turns.has(w));
      list.push({ id: intent.id, p, question: written(intent, fit), unknown, carried: fit.carried, unsure: !intent.even && swap > p * 0.15 && swap < p * 0.85, first: ranked[0].i === i });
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

/**
 * Gets the matcher ready. read: () => a promise of reader.bin's bytes, which is the
 * caller's to do: nothing here makes a request. Safe to call often; resolves to
 * whether it can match.
 */
export function loadReader(read) {
  loading ??= read().then((buffer) => { matcher = makeMatcher(openWeights(buffer)); return true; }).catch(() => { loading = null; return false; });
  return loading;
}
/** Puts one matcher in place, or none: for tests and evaluate.mjs. */
export const useMatcher = (m = null) => { matcher = m; loading = null; };

/**
 * The plain question a wording stands for: { status: 'sure' | 'maybe' | 'none',
 * list: [{ id, question, p }], read }, or null when the weights aren't loaded or
 * the question can't be answered whatever its wording. frame: the memory of the
 * answer before, { sym, text }, for follow-ups.
 */
export const matchQuestion = (text, book, frame = null) => matcher?.match(text, book, frame) ?? null;
