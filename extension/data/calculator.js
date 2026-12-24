// Ask's calculator: answers a plain-English money question from the user's own
// numbers, with the working, and no model. It picks the calculation whose
// declared words account for every word in the question. If a word is left
// over, or two calculations fit equally well and disagree, it declines and
// says why: a confident wrong answer is worse than none.
//
// A calculation: { id, need, may, syms, groups, nums, time, if, rank, read, run }.
//   need   groups of tags that must be present: "SYM WORTH|HOWMUCH"
//   may    other tags that change nothing about its answer; any other tag rules it out
//   uses   tags that would change the answer, which its `if` or `run` acts on
//   syms/groups/nums   how many it takes: a number or [min, max] (default: what `need` says)
//   time   whether it can handle the question's period (default: no period)
//   if     anything else that must hold
//   read   how it read the question, shown with the answer
//   run    -> { headline, values, steps, notes?, source? }, or throws Decline
//
// Pure functions, no browser APIs.

import { readQuestion } from './calc-read.js';
import { Decline, joinAnd } from './calc-kit.js';
import { HOLDINGS } from './calc-holdings.js';
import { RETURNS } from './calc-returns.js';
import { INCOME } from './calc-income.js';
import { HISTORY } from './calc-history.js';
import { PLAN } from './calc-plan.js';

export { makeBook } from './calc-book.js';

/**
 * Tags that change what the right answer is. A calculation may only accept one
 * under `uses`, as a promise that it acts on it; listing one in `may` does
 * nothing, so a forgotten one leads to a decline and not to a wrong answer.
 */
export const SENSITIVE = new Set('NOT OTHER HALF CASH BIGGEST SMALLEST MORE LESS OVER UNDER FIRST LAST AVG PERMONTH PERYEAR DIRECT REALIZED THAN DIFF LIST HOWMANY WHEN PCT MOVERS DOUBLE TRIPLE HALVE TOZERO BUY SELL IF EXPECTED TAX DAY'.split(' '));

const prepare = (c) => {
  const need = c.need.split(' ').map((g) => g.split('|'));
  const count = (tag) => need.filter((g) => g.length === 1 && g[0] === tag).length;
  const range = (v, tag) => (v == null ? [count(tag), count(tag)] : Array.isArray(v) ? v : [v, v]);
  return { rank: 0, ...c, need, allowed: new Set([...need.flat(), ...(c.may ?? '').split(' ').filter((t) => !SENSITIVE.has(t)), ...(c.uses ?? '').split(' ')]), syms: range(c.syms, 'SYM'), groups: range(c.groups, 'GROUP'), nums: range(c.nums, 'NUM') };
};
export const CALCULATIONS = [...HOLDINGS, ...RETURNS, ...INCOME, ...HISTORY, ...PLAN].map(prepare);

const within = (n, [lo, hi]) => n >= lo && n <= hi;

/** Whether a calculation accounts for every word of a question. */
function fits(c, q) {
  for (const tag of q.set) if (!c.allowed.has(tag)) return false;
  if (!c.need.every((g) => g.some((t) => q.set.has(t)))) return false;
  if (!within(q.syms.length, c.syms) || !within(new Set(q.groups).size, c.groups) || !within(q.nums.length, c.nums)) return false;
  if (q.times.length > (c.maxTimes ?? 1)) return false;
  if (q.time && !(c.time ?? (() => false))(q.time)) return false;
  return !c.if || !!c.if(q);
}

/** Calculations that fit, best first: the one that needs the most of the question's words wins. */
export function candidates(q) {
  return CALCULATIONS.filter((c) => fits(c, q))
    .map((c) => ({ c, score: c.need.length * 2 + c.rank }))
    .sort((a, b) => b.score - a.score);
}

const declined = (q, code, reason, extra = {}) => ({ status: 'declined', code, reason, question: q.text, corrections: q.corrections, ...extra });

/** Why nothing fit, as specifically as the words allow. */
function explain(q) {
  if (q.unknown.length) return declined(q, 'unknown-words', `I don’t know what to do with ${joinAnd([...new Set(q.unknown)].map((w) => `“${w}”`))}, so I’d rather not guess.`);
  if (q.note) return declined(q, 'unclear', q.note);
  if (q.has('SHOULD')) return declined(q, 'advice', 'That’s a decision, not a calculation, so I leave it to you. I can work out the numbers behind it.');
  if (q.has('NEWS')) return declined(q, 'not-in-data', 'That needs the news, which I don’t calculate from.');
  if (q.has('WHY')) return declined(q, 'not-in-data', 'I can show what changed and by how much, but not why.');
  if (q.has('SECTOR')) return declined(q, 'not-in-data', 'Robinhood’s pages don’t say which sector a holding is in, so I can’t add up sectors. I can compare your ETFs, stocks and crypto.');
  if (q.has('STATS')) return declined(q, 'not-in-data', 'I don’t have market statistics like beta or P/E for a whole portfolio.');
  if (q.has('FEES')) return declined(q, 'not-in-data', 'I only know what funds charge a year. Try “how much do my funds cost me a year?”');
  if (q.has('LOTS', 'LONGTERM', 'REALIZED')) return declined(q, 'not-in-data', 'I can’t see your tax lots, only the average cost of each holding.');
  if (q.has('TAX')) return declined(q, 'not-in-data', 'I can’t work out your taxes: they depend on your tax lots and the rest of your income.');
  if (q.has('IT')) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.');
  return declined(q, 'unclear', 'I’m not sure what to work out here. Try naming the holding, the number and the period.');
}

const key = (a) => JSON.stringify((a.values ?? []).map((v) => `${v.unit}:${Math.abs(v.v).toFixed(2)}`).sort());

function answerOne(text, book, memory) {
  const q = readQuestion(text, book, memory);
  q.previous = memory?.sym ?? null;
  if (q.has('HOWTO')) return declined(q, 'advice', 'I can only read and calculate. For how to do something in Robinhood, use its help pages.');
  if (!q.tokens.length) return declined(q, 'unclear', 'Ask about your balance, a holding, dividends, trades or a “what if”.');
  const found = candidates(q);
  if (q.unknown.length || !found.length) return explain(q);
  const top = found.filter((f) => f.score === found[0].score);
  const results = top.map(({ c }) => {
    try {
      return { status: 'answered', id: c.id, reading: c.read(q, book), notes: [], steps: [], values: [], ...c.run(q, book) };
    } catch (e) {
      if (!(e instanceof Decline)) throw e;
      return declined(q, e.code, e.message, { id: c.id, reading: c.read(q, book), need: e.need ?? null });
    }
  });
  // Two equally good readings with different answers: ask, don't pick.
  if (results.length > 1 && new Set(results.map((r) => (r.status === 'answered' ? key(r) : r.reason))).size > 1) {
    return declined(q, 'unclear', `I can read that two ways: ${joinAnd(results.map((r) => r.reading))}. Which one do you mean?`, { readings: results.map((r) => r.reading) });
  }
  const r = results[0];
  return { ...r, question: text, corrections: q.corrections, memory: { sym: q.syms.length === 1 ? q.syms[0].symbol : r.about ?? null }, named: !!(q.syms.length || q.groups.length || q.has('PORTFOLIO', 'HOLDINGS', 'CASH', 'DIVIDEND')) && !q.resolved };
}

const NEW_QUESTION = /(?<=\?)\s+(?=\S)|[.;\n]\s+(?=\S)|,?\s+(?:and|but|also|plus|then)\s+(?=(?:and\s+)?(?:how|what|whats|what's|when|which|who|is|are|am|do|does|did|if)\b)|,\s*(?=(?:how|what|whats|what's|when|which|who|am|do|does|did)\b)/i;

/**
 * Two full questions in one ("what's my balance, and am I up this month?") that
 * read as one but leave a part unanswered: each part on its own, or null when the
 * one answer already has it all, or a part leans on the words before it.
 */
function answerParts(pieces, book, memory) {
  let mem = memory;
  let timed = false;
  const out = [];
  for (const p of pieces) {
    const q = readQuestion(p, book, mem);
    const r = answerOne(p, book, mem);
    if (r.status !== 'answered' || (out.length && !r.named && !q.resolved && !(q.time && /\b(i|my)\b/i.test(p))) || (/\bits\b/i.test(p) && !q.resolved) || (timed && !q.time)) return null;
    timed ||= !!q.time;
    if (r.memory?.sym) mem = r.memory;
    out.push(r);
  }
  return out;
}

/**
 * Answers a question: { status: 'answered' | 'partial' | 'declined', parts: [...] }.
 * Each part has headline, values, steps, notes, reading, or a decline reason.
 * memory: the previous answer's `memory`, so "it" can refer to its holding.
 */
export function calculate(question, book, memory = null) {
  const text = String(question ?? '').trim();
  const whole = answerOne(text, book, memory);
  let parts = [whole];
  const pieces = text.split(NEW_QUESTION).map((s) => s?.trim()).filter((s) => s && /[a-z0-9]/i.test(s));
  if (!whole.need && pieces.length > 1 && pieces.length <= 4) {
    if (whole.status === 'answered') {
      const own = answerParts(pieces, book, memory);
      const has = (v) => whole.values.some((w) => w.unit === v.unit && Math.abs(w.v - v.v) < 0.005);
      if (own?.some((r) => r.values.length && !has(r.values[0]))) parts = own;
    } else {
      let mem = memory;
      let lost = false; // a part failed: later parts that lean on it can't be read alone
      const split = pieces.map((p) => {
        const r = answerOne(p, book, mem);
        if (r.memory?.sym) mem = r.memory;
        if (lost && r.status === 'answered' && !r.named) return { status: 'declined', code: 'unclear', question: p, corrections: [], reason: 'This part depends on the part I couldn’t work out.' };
        if (r.status !== 'answered') lost = true;
        return r;
      });
      // A calculation that read all of it and said why it can't answer beats half an answer.
      if (split.some((r) => r.status === 'answered' || r.need) && (!whole.id || split.every((r) => r.status === 'answered'))) parts = split;
    }
  }
  const ok = parts.filter((p) => p.status === 'answered').length;
  return {
    status: ok === parts.length ? 'answered' : ok ? 'partial' : 'declined',
    parts, question: text,
    need: parts.find((p) => p.need)?.need ?? null,
    memory: [...parts].reverse().find((p) => p.memory?.sym)?.memory ?? null,
  };
}
