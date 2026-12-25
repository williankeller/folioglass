// Reads a wording the calculator's rules don't know, by matching it to one of the
// plain questions they do ("How much is my {SYM} worth?"). The rules go first and
// always do the calculating: this never produces a number, only the question to
// ask them instead, or a few to choose from.
//
// A match is only taken as sure when
//   - every holding, group, number and period in the question has a place in the
//     plain one, and every place is filled from the question (or from the one
//     before it, in a follow-up);
//   - a word that turns a question around ("not", "without", "half") is one that
//     people used for that very question in the training data;
//   - matches like it were right often enough on wordings the network never saw.
//
// The weights (reader.bin, made by scripts/ask-reader) come with the extension
// and are read once. Until then, and if that fails, matchQuestion() returns null.

import { gramsOf, openWeights, scoresFor, secondOpinion, wordPieces } from './reader-net.js';
import { slotsOf } from './reader-slots.js';

const set = (s) => new Set(s.split(/\s+/));
/** Words that ask for the opposite, or for part of it: only answered as a plain question that people used them for. */
const HARD = set(`not no never none nothing nobody without except excluding exclude excludes excl unless instead rather besides apart
  other others another rest else before after until half double twice triple quarter third either neither nor early mid late weekend night evening`);
/** Words that often turn a question into another one. The more of them a plain question was never asked with, the less sure a match is. */
const SOFT = set(`minus less more least most fewer only just if would could since first last next previous oldest newest latest best worst
  biggest smallest largest lowest highest top bottom higher lower high low peak up down gain gains gained profit loss losses lost lose losing
  winner winners loser losers green red rise rose fall fell drop dropped buy bought buying sell sold selling sale sales purchase deposit deposited deposits
  withdraw withdrew withdrawal withdrawals transfer dividend dividends interest earnings lending cash fees fee tax taxes target targets goal
  percent percentage % shares count when why average per each every day days week weeks month months monthly year years yearly quarter
  today yesterday tomorrow above under over below than vs versus against difference together combined expected yield price paid cost`);
export const TURNS = new Set([...HARD, ...SOFT]);

/** The words of a wording that can turn it around. */
export const turnsIn = (text) => [...new Set((text.replace(/\bor (?:not|no)\b/g, ' ').match(/[a-z]+(?:'t\b)?|%/g) ?? []).flatMap((w) => (/^(?:did|do|does|is|are|was|were|have|has|had|would|could|should|ca|wo|ai)n'?t$/.test(w) ? ['not'] : TURNS.has(w) ? [w] : [])))];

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

const odds = (p) => Math.log(Math.max(p, 1e-4) / Math.max(1 - p, 1e-4));
/** What a match's sureness is made of, for the weights in the file's `judge` (calibrate.mjs sets them). */
export const featuresOf = ({ p, next, none, other, agree, strange, said, carried, guessed }) => [1, odds(p), Math.log(p / Math.max(next, 1e-4)), odds(none), odds(other), agree ? 1 : 0, Math.min(strange, 4), Math.min(said, 25) / 10, said <= 2 ? 1 : 0, Math.min(carried, 1), Math.min(guessed, 1)];

/** "Worst week" and "best week": only answered with a word that people use for the one and hardly ever for the other. */
const couldBeOpposite = ({ cues }, text) => { if (!cues) return false; const words = new Set(text.match(/[a-z]+/g) ?? []); return !cues.mine.some((w) => words.has(w)) || cues.theirs.some((w) => words.has(w)); };

/** Makes a matcher from an opened weights file. */
export function makeMatcher(weights) {
  const { meta, vocab } = weights;
  // Common words the network has whole: what a misspelled name can't be.
  const isWord = (w) => vocab.has(w);
  const intents = meta.intents.map((x) => ({ ...x, turns: new Set(x.turns ?? []) }));

  const share = (raw) => { const top = Math.max(...raw); const p = Array.from(raw, (x) => Math.exp(x - top)); const total = p.reduce((a, b) => a + b, 0); return p.map((x) => x / total); };
  // One question is worked out again after each page that is read for it.
  const ranks = new Map();
  /** Every plain question with its probability, best first; `other` is the second opinion's. */
  function rank(text) {
    if (ranks.has(text)) return ranks.get(text);
    if (ranks.size > 50) ranks.clear();
    const { ids, cut } = wordPieces(text, vocab);
    const p = share(scoresFor(ids, weights));
    const other = share(secondOpinion(gramsOf(text, meta.bag.size), weights));
    const by = new Map(); // intent number -> { p, other, swap }
    meta.classes.forEach(([i, swapped], k) => {
      const x = by.get(i) ?? { i, p: 0, other: 0, swap: 0 };
      x.p += p[k]; x.other += other[k];
      if (swapped) x.swap += p[k];
      by.set(i, x);
    });
    const list = [...by.values()].sort((a, b) => b.p - a.p);
    list.cut = cut;
    ranks.set(text, list);
    return list;
  }

  /** How sure a match is: how often one like it was right, on wordings the network never saw. */
  const sureness = (x) => { const z = meta.judge ? meta.judge.reduce((sum, w, i) => sum + w * x[i], 0) : x[1]; return 1 / (1 + Math.exp(-z)); };

  function match(question, book, frame = null) {
    const read = slotsOf(question, book, isWord);
    if (read.blocked || !read.text) return null;
    const before = frame?.text ? [...slotsOf(frame.text, book, isWord).slots] : [];
    if (frame?.sym && !before.some((s) => s.kind === 'SYM')) before.push({ kind: 'SYM', name: 'SYM', value: frame.sym, fill: frame.sym, fund: book.held(frame.sym)?.kind === 'etf' });
    const turns = turnsIn(read.text);
    // "And the Disney?", "how much was it": says less than a question of its own.
    const said = read.text.replace(/\{\w+\}/g, '').split(/\s+/).filter(Boolean).length;
    const leans = read.points || /^(?:and|what about|how about|same|or)\b/.test(read.text) || said <= 3;
    const ranked = rank(read.text);
    const none = ranked.find((x) => x.i < 0)?.p ?? 0;
    const favourite = [...ranked].sort((a, b) => b.other - a.other)[0].i;
    const list = [];
    for (const { i, p, other, swap } of ranked.slice(0, 12)) {
      if (i < 0 || p < 0.004 || list.length >= 6) continue;
      const intent = intents[i];
      const fit = fitSlots(intent, read.slots, { before, swapped: swap > p / 2, leans, now: book.now });
      if (!fit) continue;
      const strange = turns.filter((w) => !intent.turns.has(w));
      const next = Math.max(...ranked.filter((x) => x.i !== i).map((x) => x.p));
      const x = featuresOf({ p, next, none, other, agree: favourite === i, strange: strange.length, said, carried: fit.carried.length, guessed: read.guessed.length });
      list.push({
        id: intent.id, p, sure: sureness(x), features: x, question: written(intent, fit), carried: fit.carried, leans, timed: !!intent.timed,
        // Reasons not to answer, however sure.
        no: ranked[0].i !== i ? 'not its first choice' : couldBeOpposite(intent, read.text) ? 'could mean the opposite' : /^(?:div|income|interest|lending)/.test(intent.id) && /\bi (?:pay|paid|owe|give|gave)\b/.test(read.text) ? 'paid by them, not to them' : strange.some((w) => HARD.has(w)) ? 'a word that turns it around' : !intent.even && swap > p * 0.15 && swap < p * 0.85 ? 'two that could swap'
          : read.odd.length ? 'something unread' : ranked.cut ? 'too long' : null,
      });
    }
    // Two plain questions can come to the same words.
    const seen = list.filter((x, k) => list.findIndex((y) => y.question === x.question) === k);
    const [best] = seen;
    const status = !best ? 'none' : !best.no && best.sure >= meta.sure ? 'sure' : best.p >= meta.maybe && none < 0.5 ? 'maybe' : 'none';
    return { status, none, list: seen, read };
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
