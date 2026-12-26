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
import { inOne, slotsOf } from './reader-slots.js';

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
export const placesOf = (canonical) => [...new Set([...canonical.matchAll(/\{([A-Z]+)(\d?)\}/g)].map((m) => m[0]))].map((s) => ({ key: s.slice(1, -1), type: s.replace(/[{}\d]/g, ''), times: canonical.includes(`${s}x`) }));

/** Every way to give each numbered place its own number from the question. */
function pairings(places, nums) {
  if (!places.length) return [[]];
  const [p, ...rest] = places;
  // "Quick two: ..." is no amount of money, and "up 5k" isn't 5,000 times as much.
  return nums.flatMap((n) => (ACCEPTS[p.type]?.includes(n.name) && !(p.type === 'USD' && n.name === 'N' && n.value < 10) && !(p.times && n.value > 100) ? pairings(rest, nums.filter((x) => x !== n)).map((r) => [[p.key, n], ...r]) : []));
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
  // "What would I get for all of it today", "then and today": now, which the plain question is about anyway. Not for what
  // has been ("how much have I made"), where "today" is a period.
  const now0 = /\bnow\b|\bcompared to\b/.test(intent.canonical) || (!intent.timed && !/\{TIME/.test(intent.canonical) && !/\b(?:have|has|had|did|was|were|happened|last|today)\b/i.test(intent.canonical));
  let mine = slots.filter((s) => !((intent.today || now0) && s.time?.today) && !(now0 && /^if\b/i.test(intent.canonical) && s.fill?.toLowerCase?.() === 'tomorrow') && !(s.name === 'PCT' && s.value === 0 && /\b0%/.test(intent.canonical)));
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
      let more = before.filter((s) => s.kind === kind && !have.some((h) => h.value === s.value));
      // "Schwab instead" after "if I sell Disney and buy VOO": in place of the last one said.
      if (more.length === 2 && have.length === 1 && mineToo.length === 2) more = more.slice(0, 1);
      if (more.length !== mineToo.length - have.length) return null;
      carried.push(...more.map((s) => s.kind));
      have = [...more, ...have];
    }
    const ok = (list) => mineToo.every((p, i) => (p.type !== 'FUND' || list[i].fund) && (kind !== 'TIME' || !intent.time || timeFits(intent.time, list[i], now)));
    const ways = have.length === 2 ? [have, [...have].reverse()].filter(ok) : ok(have) ? [have] : [];
    if (!ways.length) return null;
    // Both from before ("by how many times?"): in the order they were said there.
    const list = ways.length === 2 && swapped && have.some((s) => mine.includes(s)) ? ways[1] : ways[0];
    mineToo.forEach((p, i) => { fill[p.key] = list[i]; });
    mine = mine.filter((s) => s.kind !== kind);
  }
  const numbers = places.filter((p) => ACCEPTS[p.type]);
  // "And 20?" after "if NVDA drops 10%": percent.
  if (numbers.some((p) => p.type === 'PCT') && before.some((s) => s.name === 'PCT') && !mine.some((s) => s.name === 'PCT')) { const i = mine.findIndex((s) => s.name === 'N' && s.num?.unit !== 'x'); if (i >= 0) mine = mine.map((s, k) => (k === i ? { ...s, name: 'PCT' } : s)); }
  // "The two, Coke and Disney".
  const pair = places.some((p) => /^(?:SYM|GROUP|FUND|TIME)2$/.test(p.key) || (p.type === 'FUND' && places.some((q) => q.type === 'SYM')));
  if (mine.length > numbers.length) mine = mine.filter((s) => !extra(s) && !(pair && s.name === 'N' && s.value === 2));
  if (mine.length < numbers.length && before.length) {
    // "And Tesla?" after "if NVDA drops 10%": by the same 10%.
    const old = before.filter((s) => s.kind === 'NUM' && numbers.some((p) => ACCEPTS[p.type].includes(s.name)) && !mine.some((m) => m.name === s.name && numbers.length < 2));
    if (old.length !== numbers.length - mine.length) return null;
    carried.push(...old.map(() => 'NUM'));
    mine = [...old, ...mine];
  }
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
    // "Up since yesterday" is today's change.
    if (intent.time === 'past' && /^since yesterday$/i.test(slot.fill)) return 'today';
    if (slot.time?.kind === 'length') return `${lead ?? ''}${slot.fill}`;
    // "In {TIME}" with "in October"; "worth {TIME}" with "monday". The "in" of "came in" stays.
    if (LEADS.test(slot.fill)) return lead && /\bcame in \{TIME/.test(intent.canonical) && !/^in /i.test(slot.fill) ? `${lead}${slot.fill}` : slot.fill;
    return `${lead ?? (ALONE.test(slot.fill) ? '' : slot.time?.kind === 'point' ? 'on ' : 'in ')}${slot.fill}`;
  });
  return s[0].toUpperCase() + s.slice(1);
}

const odds = (p) => Math.log(Math.max(p, 1e-4) / Math.max(1 - p, 1e-4));
/** What a match's sureness is made of, for the weights in the file's `judge` (calibrate.mjs sets them). */
/**
 * What a question says that its plain one contradicts, however alike the words: money put in or taken out, what
 * was paid or what it costs now, what was sold or would be, a day to come. Null when nothing does.
 */
export function against(text, plain) {
  const says = (re) => re.test(text); const is = (re) => re.test(plain);
  if (says(/\b(?:put(?:ting)? (?:\S+ ){0,2}in|add(?:ing)?|deposit(?:ing)?)\b/i) && !says(/\b(?:withdr\w+|tak(?:e|ing|en)|took|out)\b/i) && is(/\bwithdr[ae]w/i)) return 'in, not out';
  if (says(/\b(?:withdraw(?:ing)?|(?:tak(?:e|ing)|pull(?:ing)?) (?:\S+ ){0,2}out)\b/i) && !says(/\b(?:put|add|deposit\w*)\b/i) && is(/^if I deposit/i)) return 'out, not in';
  if (says(/\bcost me\b|\bdid\b.*\bcost\b|\b(?:i|we) paid\b|\bdid (?:i|we) pay\b/i) && is(/^how much (?:are|would) [\d.,]+ shares/i)) return 'what was paid, not the price now';
  if (says(/\bif\b.*\b(?:sell|sold)\b/i) && !says(/n['’]?t\b|\bnot\b|\b(?:kept|keep|held|hold)\b/i) && is(/\b(?:everything )?I sold\b/)) return 'a sale to come, not one made';
  if (says(/\btomorrow'?s?\b/i) && !is(/\b(?:tomorrow|will|if|next|when)\b/i)) return 'a day to come';
  if (says(/\brule of thumb\b|\b(?:a|the) normal\b/i)) return 'what is usual, not what is yours';
  return null;
}
export const featuresOf = ({ p, next, none, other, agree, strange, said, carried, guessed, hard, noCue, theirs, first, among }) => [1, odds(p), Math.log(p / Math.max(next, 1e-4)), odds(none), odds(other), agree ? 1 : 0, Math.min(strange, 4), Math.min(said, 25) / 10, said <= 2 ? 1 : 0, Math.min(carried, 1), Math.min(guessed, 1),
  hard ? 1 : 0, noCue ? 1 : 0, theirs ? 1 : 0, first ? 0 : 1, odds(among), Math.min(odds(p), odds(other))];

/** "Worst week" and "best week": whether a word is missing that people use for this one, and whether there is one they use for its opposite. */
const pointsOf = ({ cues }, text) => { if (!cues) return {}; const words = new Set(text.match(/[a-z]+/g) ?? []); return { noCue: !cues.mine.some((w) => words.has(w)), theirs: cues.theirs.some((w) => words.has(w)) }; };
const NOW = /\b(?:now|so far|ever|all time|altogether|all told|at the moment|currently)\b/;
/** A question's form, whatever its holdings, numbers and periods are. */
const shapeOf = (text) => text.toLowerCase().replace(/\{[A-Z]+\d?\}|\btoday\b/gi, '#').replace(/\b(?:since|before|after|until|by|between|next|every|in|on|over|for) #/g, '#').replace(/[^a-z#% ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "How much missing to sixty", with $59,000 in the account: sixty thousand, more likely. */
const ABOUT_ALL = new Set(['goal-gap', 'is-account-over', 'ever-over', 'days-over', 'price-for-account', 'rate-to-goal', 'time-to-goal', 'time-to-goal-growth', 'needed-rate', 'monthly-needed', 'monthly-needed-growth']);
function inThousands(intent, fit) {
  const key = Object.keys(fit.fill).filter((k) => /^USD/.test(k)).at(-1); // the sum to reach is the last one
  const slot = ABOUT_ALL.has(intent.id) && fit.fill[key];
  if (!slot || slot.name !== 'N' || slot.value >= 1000) return null;
  return { ...fit, fill: { ...fit.fill, [key]: { ...slot, value: slot.value * 1000 } } };
}

/** Makes a matcher from an opened weights file. */
export function makeMatcher(weights, { keep = 50 } = {}) {
  const { meta, vocab } = weights;
  // Common words the network has whole: what a misspelled name can't be.
  const isWord = (w) => vocab.has(w);
  const intents = meta.intents.map((x) => ({ ...x, turns: new Set(x.turns ?? []) }));

  const plain = new Set(intents.flatMap((x) => [x.canonical, x.timed]).filter(Boolean).map(shapeOf));

  const share = (raw) => { const top = Math.max(...raw); const p = Array.from(raw, (x) => Math.exp(x - top)); const total = p.reduce((a, b) => a + b, 0); return p.map((x) => x / total); };
  // One question is worked out again after each page that is read for it.
  const ranks = new Map();
  /** Every plain question with its probability, best first; `other` is the second opinion's. */
  function rank(text, about = '') {
    const key = `${text}\n${about}`;
    if (ranks.has(key)) return ranks.get(key);
    if (ranks.size > keep) ranks.clear();
    const { ids, second, cut } = wordPieces(text, vocab, about);
    const p = share(scoresFor(ids, second, weights));
    const other = share(secondOpinion(gramsOf(text, meta.bag.size, about), weights));
    const by = new Map(); // intent number -> { p, other, swap }
    meta.classes.forEach(([i, swapped], k) => {
      const x = by.get(i) ?? { i, p: 0, other: 0, swap: 0 };
      x.p += p[k]; x.other += other[k];
      if (swapped) x.swap += p[k];
      by.set(i, x);
    });
    const list = [...by.values()].sort((a, b) => b.p - a.p);
    list.cut = cut;
    ranks.set(key, list);
    return list;
  }

  /** How sure a match is: how often one like it was right, on wordings the network never saw. */
  const sureness = (x, judge) => { const z = judge ? judge.reduce((sum, w, i) => sum + w * x[i], 0) : x[1]; return 1 / (1 + Math.exp(-z)); };

  function match(question, book, frame = null) {
    const read = slotsOf(question, book, isWord);
    if (read.blocked || !read.text) return null;
    const past = frame?.text ? slotsOf(frame.text, book, isWord) : null;
    const { text, about, slots, before } = past?.text ? inOne(past, read) : { text: read.text, about: '', slots: read.slots, before: [] };
    // "My biggest holding" was VOO: only the answer said so.
    if (frame?.sym && !before.some((s) => s.kind === 'SYM')) before.push({ kind: 'SYM', name: 'SYM', value: frame.sym, fill: frame.sym, shown: `{SYM${slots.some((s) => s.kind === 'SYM') ? '2' : ''}}`, fund: book.held(frame.sym)?.kind === 'etf' });
    const turns = turnsIn(read.text);
    // "And the Disney?", "how much was it": says less than a question of its own.
    const said = read.text.replace(/\{\w+\}/g, '').split(/\s+/).filter(Boolean).length;
    // Words that point back, and questions too short to tell.
    const start = /(?:^|[.!?] *)(?:and|what about|how about|same|or|more|less|better|worse)\b/.test(read.text) || /\b(?:too|also|as well|then|though|only|em)\W*$/.test(read.text);
    // "The Disney I sold, what's it at now": what "it" is, the question says itself.
    const itself = read.points && said >= 4 && (said >= 10 || /\{(?:SYM|GROUP)\d?\}.*\b(?:it|its|that|this|them|they|their|those|these)\b/.test(read.text));
    const goesBack = start || (read.points && !itself) || (said <= 6 && /^(?:so|just|only|i mean)\b/.test(read.text));
    const leans = !!read.points || start || goesBack || said <= 3;
    const back = read.points || /^(?:and|what about|how about|same|or|then|so)\b/.test(read.text);
    const ranked = rank(text, about);
    const none = ranked.find((x) => x.i < 0)?.p ?? 0;
    const favourite = [...ranked].sort((a, b) => b.other - a.other)[0].i;
    // After another question a match is judged by how such matches did in conversations.
    const limits = about && meta.talk ? meta.talk : meta;
    const list = [];
    // Those its holdings, numbers and periods have a place in; the rest can't be what was asked.
    const able = ranked.slice(0, 12).filter((x) => x.i >= 0 && x.p >= 0.004).flatMap((x) => {
      // In a conversation the period of the question before may go on, or not: both are looked at.
      const either = intents[x.i].timed && before.some((s) => s.kind === 'TIME') && !slots.some((s) => s.kind === 'TIME');
      // A price or a balance is as of now, unless the question points back.
      const goesOn = either && !NOW.test(read.text) && (back || said <= 1 || (said <= 4 && intents[x.i].time !== 'day'));
      const fits = (either ? [goesOn, !goesOn] : [leans]).map((l) => fitSlots(intents[x.i], slots, { before, swapped: x.swap > x.p / 2, leans: l, now: book.now }));
      return fits.filter((fit, k) => fit && (!k || !fits[0] || written(intents[x.i], fits[0]) !== written(intents[x.i], fit))).map((fit, _, all) => ({ ...x, fit, open: all.length > 1 && goesOn && !back && said > 1 }));
    }).slice(0, 6);
    const ableShare = able.reduce((sum, x, k) => sum + (able.findIndex((y) => y.i === x.i) === k ? x.p : 0), none);
    for (const { i, p, other, swap, fit, open } of able) {
      const intent = intents[i];
      const strange = turns.filter((w) => !intent.turns.has(w));
      const points = pointsOf(intent, read.text);
      const larger = inThousands(intent, fit);
      const next = Math.max(...ranked.filter((x) => x.i !== i).map((x) => x.p));
      const x = featuresOf({ p, next, none, other, agree: favourite === i, strange: strange.length, said, carried: fit.carried.length, guessed: read.guessed.length, hard: strange.some((w) => HARD.has(w)), ...points, first: ranked[0].i === i, among: Math.min(p / ableShare, 1) });
      list.push({
        id: intent.id, p, sure: sureness(x, limits.judge), features: x, question: written(intent, larger ?? fit), carried: fit.carried, leans, timed: !!intent.timed,
        // Reasons not to answer, however sure.
        periodOpen: open,
        no: against(question, written(intent, larger ?? fit)) ?? (about && /\b(?:before|after) (?:that|it|this)\b/i.test(fit.fill.TIME?.fill ?? '') ? 'a period told from another one' : points.noCue && points.theirs ? 'means the opposite' : larger ? 'an amount that may be in thousands' : open ? 'the period before may go on or not' : /^(?:div|income|interest|lending)/.test(intent.id) && /\bi (?:pay|paid|owe|give|gave)\b/.test(read.text) ? 'paid by them, not to them' : !intent.even && fit.carried.filter((k) => k === 'SYM' || k === 'GROUP').length < 2 && swap > p * 0.15 && swap < p * 0.85 ? 'two that could swap'
          : read.odd.length ? 'something unread' : ranked.cut ? 'too long' : null),
      });
    }
    // Two plain questions can come to the same words.
    const seen = list.filter((x, k) => list.findIndex((y) => y.question === x.question) === k);
    const [best] = seen;
    // Hardly ahead of another reading: surer than otherwise.
    const close = seen.length > 1 && seen[0].p < seen[1].p * 3 && best?.sure < (limits.close ?? 0);
    const status = !best ? 'none' : !best.no && !close && best.sure >= limits.sure ? 'sure' : best.p >= meta.maybe && none < 0.5 ? 'maybe' : 'none';
    return { status, none, list: seen, read, said, leans, goesBack, talk: !!about };
  }
  /** Whether a question already is one of the plain ones, word for word. */
  const isPlain = (question, book) => plain.has(shapeOf(slotsOf(question, book, isWord).text));
  return { match, isPlain, rank, isWord, intents, meta };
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

/** Whether a question is one of the plain ones as it stands: the rules' answer needs no second look. */
export const isPlain = (text, book) => !!matcher?.isPlain?.(text, book);
/** How sure of another reading it has to be to doubt an answer the rules gave: { other }, or null without the weights. */
export const doubtsOf = () => matcher?.meta?.doubt ?? null;
/** The levels in a conversation: { sure, other, carries }, or null when the weights weren't made for one. */
export const talkDoubtsOf = () => matcher?.meta?.talk ?? null;

/**
 * The plain question a wording stands for: { status: 'sure' | 'maybe' | 'none',
 * list: [{ id, question, p }], read }, or null when the weights aren't loaded or
 * the question can't be answered whatever its wording. frame: the memory of the
 * answer before, { sym, text }, for follow-ups.
 */
export const matchQuestion = (text, book, frame = null) => matcher?.match(text, book, frame) ?? null;
