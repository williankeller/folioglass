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
import { MORE } from './calc-more.js';
import { FACTS } from './calc-facts.js';
import { plain } from './calc-phrase.js';
import { compareTwo, day } from './calc-kit.js';
import { withoutAsides } from './calc-aside.js';
import { suggestionsFor } from './calc-suggest.js';
import { orSuppose } from './calc-suppose.js';

export { makeBook } from './calc-book.js';

/**
 * Tags that change what the right answer is. A calculation may only accept one
 * under `uses`, as a promise that it acts on it; listing one in `may` does
 * nothing, so a forgotten one leads to a decline and not to a wrong answer.
 */
export const SENSITIVE = new Set('NOT OTHER HALF CASH BIGGEST SMALLEST MORE LESS OVER UNDER FIRST LAST AVG PERMONTH PERYEAR DIRECT REALIZED THAN DIFF LIST HOWMANY WHEN PCT MOVERS NTH BANK CLOSE DOUBLE TRIPLE HALVE TOZERO BUY SELL IF EXPECTED TAX DAY'.split(' '));

const prepare = (c) => {
  const need = c.need.split(' ').map((g) => g.split('|'));
  const count = (tag) => need.filter((g) => g.length === 1 && g[0] === tag).length;
  const range = (v, tag) => (v == null ? [count(tag), count(tag)] : Array.isArray(v) ? v : [v, v]);
  return { rank: 0, ...c, need, allowed: new Set([...need.flat(), ...(c.may ?? '').split(' ').filter((t) => !SENSITIVE.has(t)), ...(c.uses ?? '').split(' ')]), syms: range(c.syms, 'SYM'), groups: range(c.groups, 'GROUP'), nums: range(c.nums, 'NUM') };
};
export const CALCULATIONS = [...HOLDINGS, ...RETURNS, ...INCOME, ...HISTORY, ...PLAN, ...MORE, ...FACTS].map(prepare);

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
  if (/^\W*should (?:i|my)\b/i.test(q.text)) return declined(q, 'advice', 'That’s a decision, not a calculation, so I leave it to you. I can work out the numbers behind it.');
  if (q.unknown.length) return declined(q, 'unknown-words', `I don’t know what to do with ${joinAnd([...new Set(q.unknown)].map((w) => `“${w}”`))}, so I’d rather not guess.`);
  if (q.note) return declined(q, 'unclear', q.note);
  if (q.has('SHOULD')) return declined(q, 'advice', 'That’s a decision, not a calculation, so I leave it to you. I can work out the numbers behind it.');
  if (q.has('NEWS')) return declined(q, 'not-in-data', 'That needs the news, which I don’t calculate from.');
  if (q.has('WHY')) return declined(q, 'not-in-data', 'I can show what changed and by how much, but not why.');
  if (q.has('SECTOR')) return declined(q, 'not-in-data', 'Robinhood’s pages don’t say which sector a holding is in, so I can’t add up sectors. I can compare your ETFs, stocks and crypto.');
  if (q.has('YEARLYRATE')) return declined(q, 'not-in-data', 'I don’t work out a yearly rate of return like IRR or CAGR: that needs every deposit and the value on each date. I can say how much you’re up since you bought, or over a period like “this month”.');
  if (q.has('STATS')) return declined(q, 'not-in-data', 'I don’t have market statistics like beta or P/E for a whole portfolio.');
  if (q.has('FEES')) return declined(q, 'not-in-data', 'I only know what funds charge a year. Try “how much do my funds cost me a year?”');
  if (q.has('LOTS', 'LONGTERM', 'REALIZED')) return declined(q, ...(/\ba lot\b/i.test(q.text) ? ['advice', 'Whether something is a lot is for you to judge. I can give the amount, or its share of your account.'] : ['not-in-data', 'I can’t see your tax lots, only the average cost of each holding.']));
  if (q.has('TAX')) return declined(q, 'not-in-data', 'I can’t work out your taxes: they depend on your tax lots and the rest of your income.');
  if (q.has('CLOSE')) return declined(q, 'not-in-data', 'I don’t have official closing prices. Robinhood shows me the price now, and I can give the one I saved on a past day: try “Apple’s price yesterday”.');
  if (q.has('IT')) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.');
  return declined(q, 'unclear', 'I’m not sure what to work out here. Try naming the holding, the number and the period.');
}

const key = (a) => JSON.stringify((a.values ?? []).map((v) => `${v.unit}:${Math.abs(v.v).toFixed(2)}`).sort());

const ITS = /\bits (?=(?:dividends?|divs?|yield|price|value|cost|earnings|returns?|average|avg|weight|share|gain|loss)\b)/i;

/**
 * A period that starts before the first saved snapshot: the same calculation for
 * the part that was saved, saying so, or what came in as income when none of it
 * was. Null when neither can be worked out.
 */
function covered(c, q, book, start) {
  if (q.times.length !== 1) return null;
  const { to } = q.time;
  const run = (calc, x, lead) => {
    try { const r = calc.run(x, book); return { status: 'answered', id: calc.id, reading: calc.read(x, book), notes: [], steps: [], values: [], ...r, headline: `${lead}${r.headline.replace(/^(?:yes|no)(?:, they’re even)?[.:] ?/i, '').replace(/^(?:Your?|Price|The|Leaving|None|It|Only)\b/, (w) => w.toLowerCase())}`, question: q.text, corrections: q.corrections }; } catch (e) { if (e instanceof Decline) return null; throw e; }
  };
  if (Math.min(to, book.now) - start > 86400e3) {
    const label = to >= book.now ? `since ${day(start)}` : `${day(start)} to ${day(to)}`;
    const time = { kind: 'span', from: start, to, label };
    return run(c, { ...q, time, times: [time] }, `Only ${to >= book.now ? `from ${day(start)} on` : 'that part'}: `);
  }
  if (!q.has('GAIN') || q.groups.length || q.has('PCT', 'WORTH', 'WHICH', 'BIGGEST', 'SMALLEST') || q.syms.length > 1) return null;
  const asked = readQuestion(`how much ${q.syms.length ? 'dividends from ' + q.syms[0].symbol : 'income'} did i get`, book);
  const x = { ...asked, time: q.time, times: q.times, set: new Set([...asked.set, 'TIME']) };
  const calc = candidates(x)[0]?.c;
  return calc ? run(calc, x, 'The income from then I can see: ') : null;
}

function answerOne(text, book, memory) {
  const q = readQuestion(text, book, memory);
  q.previous = memory?.sym ?? null;
  // "What's its dividend" is about the holding in the last answer, not the whole account.
  if (ITS.test(text) && !q.syms.length && !q.groups.length && !q.has('PORTFOLIO', 'HOLDINGS', 'BIGGEST', 'SMALLEST', 'CASH', 'WHICH')) {
    if (!memory?.sym) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.');
    const r = answerOne(text.replace(ITS, `${memory.sym} `), book, null);
    return r.status === 'answered' ? { ...r, question: text } : r;
  }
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
      return declined(q, e.code, e.message, { id: c.id, reading: c.read(q, book), need: e.need ?? null, ...(e.historyStart ? { covered: covered(c, q, book, e.historyStart) } : {}) });
    }
  });
  // Two equally good readings with different answers: ask, don't pick.
  if (results.length > 1 && new Set(results.map((r) => (r.status === 'answered' ? key(r) : r.reason))).size > 1) {
    return declined(q, 'unclear', `I can read that two ways: ${joinAnd(results.map((r) => r.reading))}. Which one do you mean?`, { readings: results.map((r) => r.reading) });
  }
  const r = results[0];
  // "Which stock is my worst": "it" is the one named in the answer.
  const first = !q.syms.length && !q.nums.length && q.has('BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS') && !(q.has('BIGGEST', 'WINNERS') && q.has('SMALLEST', 'WORSTS')) ? r.values?.[0]?.label.split(' ')[0] : null;
  const about = r.about ?? (first && book.held(first) ? first : null);
  return { ...r, question: text, corrections: q.corrections, memory: { sym: q.syms.length === 1 ? q.syms[0].symbol : about, syms: q.syms.length > 1 ? q.syms.map((s) => s.symbol) : null, group: !q.syms.length && q.groups.length === 1 && !q.has('NOT', 'EXCEPT') ? q.groups[0] : null, text } };
}

// ---- More than one question at once ----------------------------------------------------

const NEW_QUESTION = /(?<=\?)\s+(?=\S)|(?<!\b(?:vs|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec))[.;\n]\s+(?=\S)|,?\s+(?:and|but|also|plus|then)\s+(?=(?:and\s+|also\s+|then\s+)?(?:how|what|whats|what's|when|whens|which|who|is|are|am|do|does|did|if|last|next)\b)|\s+and\s+(?=(?:(?:this|last|next) (?:week|month|quarter|year)|today|yesterday)\W*$)|,\s*(?=(?:how|what|whats|what's|when|whens|which|who|am|do|does|did)\b)/i;
const ASKS = /^\W*(?:(?:and|so|but|also|then|ok|plus)\s+)*(?:how|what|whats|what's|when|whens|which|who|why|is|are|am|do|does|did|has|have|was|were|will|would|can|could)\b/i;
const POINTS = /\b(?:it|its|it's|that|that's|those|them|they|these|then|there|ones?|this(?! (?:day|week|month|quarter|year|morning|mon|tue|wed|thu|fri|sat|sun)))\b/i;
/** "And how much through QQQM": the rest of the question before it. */
const GOES_ON = /^\W*(?:and |but )?how (?:much|many) (?:of it |is |are |comes? |came )?(?:through|via|from|by|in)\b/i;
const IF_NOT = /^\W*(?:and |but )?if (?:not|so|yes|no)\b/i;
const CONDITION = /\b(?:what if|if|suppose|supposing|say|assuming|assume|imagine|let'?s say)\b.+?(?=,|\s+(?:how|what|whats|what's|when|which|would|do i|am i)\b|[?!]|\.(?:\s|$)|$)/i;
/** Measures without a subject: "how much am I up" after "how much NVDA do I have". */
const NO_SUBJECT = new Set('HOWMUCH HOWMANY WHEN PCT TOTAL PRICE SHARES GAIN LOSS CHANGE RISE FALL WORTH HAVE COST AVG AVGCOST TIME WHICH SINCEBUY IT POINTER DOLLARS UNREALIZED'.split(' '));
const noSubject = (q) => q.tokens.every((t) => NO_SUBJECT.has(t.tag)) && !/\b(overall|account|portfolio)\b/i.test(q.text);
/** "And by how much", "and when": more about the question before it, never a question of its own. */
const MORE_OF_IT = new Set(['HOWMUCH', 'HOWMANY', 'WHEN', 'PCT', 'PRICE', 'SHARES']);
const bare = (q) => q.tokens.length > 0 && q.tokens.every((t) => MORE_OF_IT.has(t.tag));
/** Subjects a what-if on prices doesn't touch. */
const APART = ['DIVIDEND', 'EARNINGS', 'DEPOSIT', 'WITHDRAW', 'INTEREST', 'LENDING', 'LAST'];
const leans = (text, reason = 'This part depends on the part I couldn’t work out.') => ({ status: 'declined', code: 'unclear', question: text, corrections: [], reason });

const sameValue = (x, y) => x.unit === y.unit && Math.abs(Math.abs(x.v) - Math.abs(y.v)) < 0.006;
/** Whether an answer to the whole text also says what one of its parts asks. */
const covers = (whole, part) => (part.values.length ? whole.values.some((v) => sameValue(v, part.values[0])) : whole.headline === part.headline);

/** Words that can take each other's place in a question asked again: "best stock this month", "and worst?". */
const KINDS = [['TIME'], ['SYM', 'GROUP', 'BENCH', 'PORTFOLIO'], ['BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS'], ['BUY', 'SELL'], ['DIVIDEND', 'INTEREST', 'DEPOSIT', 'WITHDRAW', 'INCOME', 'LENDING'], ['GAIN', 'LOSS', 'RISE', 'FALL'], ['NUM']];
const kindFor = (tag) => KINDS.find((k) => k.includes(tag));
const SUPERLATIVE = /\b(?:best|worst|biggest|largest|smallest|top|bottom|highest|lowest|most|least)\b/i;
const FLOWS = ['DIVIDEND', 'INTEREST', 'DEPOSIT', 'WITHDRAW', 'INCOME', 'LENDING', 'TRADE', 'BUY', 'SELL'];
const bareText = (s) => s.replace(/[?.!,\s]+$/, '');

/**
 * "What about Microsoft?", "and last month?", "and worst?": the question before
 * it, about something else. Null when the text is a question of its own.
 */
function sameAbout(text, before, book) {
  if (!before) return null;
  const lead = text.match(/^\W*(?:(?:and|so|ok|but|then)\s+)*(?:(?:what|how) about|and)\s+(?:(?:on|for|from|in|with|the)\s+)?/i);
  const rest = bareText(text.slice(lead?.[0].length ?? 0));
  const [q, old] = [readQuestion(rest, book), readQuestion(before, book)];
  if (!q.tokens.length || q.tokens.length > 3 || q.unknown.length || q.note) return null;
  const tags = q.tokens.map((t) => t.tag);
  const only = (...list) => tags.every((t) => list.includes(t));
  if (!lead && !only('TIME') && !(only('WHEN', 'IT') && q.has('WHEN')) && !(only('HOWMUCH', 'PCT') && q.has('PCT')) && !(q.tokens.length === 1 && (/^(?:best|worst|overall|all time)$/.test(q.tokens[0].low) || (/^(?:smallest|biggest|largest|lowest|highest)$/.test(q.tokens[0].low) && old.has('BIGGEST', 'SMALLEST')))) && !(only('WHICH', 'IT', 'BIGGEST', 'SMALLEST') && q.has('WHICH'))) return null;
  // After "what's my balance", "today?" asks how today went.
  if (tags.length === 1 && q.time?.today && !old.time && !old.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'BEAT', 'BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS', ...FLOWS)) return old.syms.length === 1 ? `how did ${old.syms[0].text} do today` : null;
  const again = bareText(before);
  const time = old.tokens.find((t) => t.tag === 'TIME')?.text;
  const swap = (s, was, now) => { const at = s.toLowerCase().indexOf(was.toLowerCase()); return at < 0 ? null : s.slice(0, at) + now + s.slice(at + was.length); };
  // "And overall?", after a question about a period.
  if (only('TOTAL', 'SINCEBUY')) return time ? swap(before, time, old.has(...FLOWS) ? 'all time' : 'since i bought') : null;
  // "What about without Tesla?"
  if (lead && q.tokens[0].tag === 'NOT' && q.tokens.length > 1) return `${again} ${rest}`;
  // "When was it?", after "largest deposit".
  if (only('WHEN', 'IT') && q.has('WHEN')) return `${again} when`;
  if (only('HOWMUCH', 'PCT') && q.has('PCT')) return `${again} in percent`;
  // "Which is best?", after "how are my ETFs doing": of those, in the same time.
  if (q.has('WHICH') && only('WHICH', 'IT', 'BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS')) {
    const group = old.syms.length ? null : old.groups.length === 1 ? old.groups[0] : old.has('HOLDINGS') ? 'holdings' : null;
    const end = q.tokens.find((t) => SUPERLATIVE.test(t.low))?.low.match(SUPERLATIVE)[0];
    return group && end ? `which of my ${group} is ${/best|top|highest|most/.test(end) ? 'best' : /worst|least|lowest|bottom/.test(end) ? 'worst' : end}${time ? ` ${time}` : ''}` : null;
  }
  let out = before;
  const seen = new Set();
  for (const t of q.tokens) {
    const kind = kindFor(t.tag);
    if (!kind || seen.has(kind)) return null;
    seen.add(kind);
    const was = old.tokens.filter((x) => kind.includes(x.tag) && x.text);
    if (was.length > 1) return null;
    if (was.length) {
      // "Best stock" with "worst" is "worst stock".
      const now = SUPERLATIVE.test(t.low) && SUPERLATIVE.test(was[0].text) && !/^(?:winner|loser)/.test(t.low) && t.low.split(' ').length === 1 ? was[0].text.replace(SUPERLATIVE, t.text) : t.text;
      out = swap(out, was[0].text, now);
      if (!out) return null;
    } else if (t.tag === 'TIME') out = `${bareText(out)} ${t.text}`;
    else if (['SYM', 'GROUP', 'BENCH'].includes(t.tag)) {
      if (old.has('DIVIDEND', 'INCOME') && t.tag !== 'BENCH') out = `${bareText(out)} from ${t.text}`;
      // "How did I do this month", "and VOO?".
      else if (time && old.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') && !old.has('BIGGEST', 'SMALLEST', 'WHICH', ...FLOWS)) out = `how did ${t.tag === 'GROUP' ? 'my ' : ''}${t.text} do ${time}`;
      else return null;
    } else return null;
  }
  return out;
}

/** "How much of that is from KO", after "dividends this year": the same question about KO alone. Null when it isn't that. */
function partOf(text, before, book) {
  const x = text.match(/^\W*(?:and )?how much (?:of (?:that|it|those|them)\b.*?\b(?:from|is|was|are|were|by|in)|(?:is |was |came |comes )?from)\s+(?:from |my |in )*(.+?)[?.!\s]*$/i)?.[1];
  if (!x || !before) return null;
  const [q, old] = [readQuestion(x, book), readQuestion(before, book)];
  return q.tokens.length === 1 && ['SYM', 'GROUP'].includes(q.tokens[0].tag) && !old.syms.length && !old.groups.length ? `${before.replace(/[?.!\s]+$/, '')} from ${x}` : null;
}

const MANY_SALES = 'What you made on a sale depends on what those exact shares cost, which I can’t see. Ask about one holding, like “how much did I make on the Disney I sold”.';
const MANY_BUYS = 'I can’t add up how much only those trades made. Ask “is my last buy up”, or name one holding.';
/** "What did I sell last month and did I make money": on what was sold, never on everything you hold. Null when it doesn't lean on a trade. */
function afterTrade(last, q, mem) {
  if (!last || !/^(?:trades-in|trade-list|last-trade|trade-dates|first-trade|last-paid)$/.test(last.id) || !noSubject(q) || !q.has('GAIN', 'LOSS') || q.time) return null;
  if (/\bsold\b|\bsales?\b/i.test(last.headline) && !/\b(?:bought [\d$]|buys?\b)/i.test(last.headline)) return mem?.sym ? `how much did i make on the ${mem.sym} i sold` : MANY_SALES;
  if (last.id === 'last-trade' || last.id === 'last-paid') return `is my last ${mem?.sym ?? ''} buy up`.replace('  ', ' ');
  return mem?.sym ? null : MANY_BUYS;
}
/** "Two more shares of VOO, what's my average": something to suppose, without an "if". */
function supposed(text, book) {
  const said = text.replace(/^\W*another (?=share\b|coin\b|[a-z.]+,)/i, 'one more ');
  const m = said.match(/^\W*([^,;:?]+?)[,;:]?\s+(?=(?:what|whats|what's|how)\b)/i);
  if (!m || /\b(?:if|i|my)\b/i.test(m[1])) return text;
  const q = readQuestion(m[1], book);
  const more = q.has('MORE', 'OTHER') || /\bmore\b/i.test(m[1]);
  // "5 shares of NVDA, what's that worth": those five, not all you hold.
  if (!more && q.nums.length === 1 && q.syms.length === 1 && q.tokens.length === 2 && q.nums[0].unit === 'shares' && /^\W*(?:how much|what(?:'s| is|s)?)(?: is| are)?(?: that| those| it| they| this)?(?: worth| cost)?(?: now| today)?\W*$/i.test(said.slice(m[0].length))) return `how much is ${m[1]} worth`;
  return more && q.nums.length === 1 && q.syms.length === 1 && q.tokens.every((t) => ['NUM', 'MORE', 'OTHER', 'SHARES', 'SYM'].includes(t.tag)) ? `if i buy ${said}` : text;
}

/**
 * A follow-up that leaves out what it is about: "and cost?" after a holding's
 * worth, "by how much?" after a yes or no. Null when it can stand alone.
 */
function moreOf(text, memory, book) {
  if (!memory?.text) return null;
  const q = readQuestion(text, book, memory);
  if (q.unknown.length || !q.tokens.length || POINTS.test(text)) return null;
  const about = memory.sym ?? memory.syms?.join(' and ') ?? (memory.group ? `my ${memory.group}` : null);
  if (/^\W*and\b/i.test(text) && about && noSubject(q)) return `${bareText(text).replace(/^\W*and\s+/i, '')} on ${about}`;
  if (!bare(q) || q.tokens.length > 2 || !/^\W*(?:and )?(?:by )?(?:how (?:much|many)|when)\W*$/i.test(text)) return null;
  // The answer before may hold the figure already.
  const more = `${bareText(memory.text)} ${bareText(text)}`;
  return answerOne(more, book, memory).status === 'answered' ? more : memory.text;
}

/** Answers each part in order. What a part leaves out ("it", the holding, the "if") comes from the parts before it. */
function answerParts(pieces, book, memory) {
  let mem = memory;
  let condition = null;
  let lost = false; // a part failed: later parts that lean on it can't be read alone
  let event = false; // something was said to happen that couldn't be worked out
  let before = memory?.text ?? null;
  let last = null; // the answer before this part
  const out = pieces.map((text, i) => {
    const q = readQuestion(text, book, mem);
    const points = POINTS.test(text);
    const own = q.has('IF') && !IF_NOT.test(text);
    let asked = text;
    let r;
    // "When is the next KO dividend and how much is it": the dividend, not the shares.
    const flowBefore = i > 0 && before ? readQuestion(before, book) : null;
    // "Dividends this month and how much is still coming".
    const coming = flowBefore?.has('DIVIDEND') && q.has('EXPECTED') && q.tokens.every((t) => ['HOWMUCH', 'EXPECTED', 'MORE', 'TIME', 'WHEN', 'RECEIVED'].includes(t.tag)) ? `${bareText(text)} dividends${flowBefore.syms.length === 1 ? ` from ${flowBefore.syms[0].symbol}` : ''}${q.time || !flowBefore.time ? '' : ` ${flowBefore.tokens.find((t) => t.tag === 'TIME').text}`}` : null;
    const ofFlow = i > 0 && before && /^\W*(?:and )?(?:how much|when)(?: is| was| will)? (?:it|that)(?: be)?\W*$/i.test(text) && readQuestion(before, book).has('DIVIDEND', 'DEPOSIT', 'WITHDRAW', 'INTEREST');
    if (IF_NOT.test(text)) r = leans(text, 'This part depends on the answer before it. Ask it in full.');
    else if (coming) { asked = coming; r = answerOne(asked, book, mem); }
    else if ((bare(q) || ofFlow) && i > 0) {
      asked = ofFlow ? before : `${before ?? ''} ${text}`;
      r = before && !lost ? answerOne(asked, book, mem) : leans(text);
      if (r.status !== 'answered') r = leans(text, 'This part depends on the question before it. Ask it in full.');
    }
    else if (condition && !own && !(q.has(...APART) && !/\b(would|then|still)\b/i.test(text))) {
      // "If NVDA drops 20%, what's my account worth and how much would I lose": the "if" holds for both.
      asked = `${condition}, ${text}`;
      r = answerOne(asked, book, mem);
      if (r.status !== 'answered') r = { ...leans(text, 'This part depends on the “if” before it, and I can’t work it out with that. Ask it on its own.'), need: r.need ?? null };
    } else {
      const again = sameAbout(text, before, book) ?? partOf(text, before, book);
      const alone = !points && noSubject(q) && q.tokens.length > 0;
      const named = alone && mem?.sym ? `${bareText(text)} ${mem.sym}` : null;
      // "How much are my ETFs worth and how much did I gain": on the ETFs. The same for several tickers.
      const all = mem?.sym ? null : mem?.syms ? mem.syms.join(' and ') : mem?.group ? `my ${mem.group}` : null;
      const group = !all ? null : points ? text.replace(POINTS, all) : alone ? `${bareText(text)} on ${all}` : null;
      const sold = afterTrade(last, q, mem);
      for (const t of again ? [again] : sold ? [sold] : [named, group, text]) {
        if (t === MANY_BUYS || t === MANY_SALES) { r = leans(text, t); asked = t; break; }
        if (!t) continue;
        const x = answerOne(t, book, mem);
        if (!r || r.status !== 'answered') { if (x.status === 'answered' || t === text || again || sold) { r = x; asked = t; } }
      }
      // "NVDA fell 10%, how much did I lose": the loss is of what wasn't understood, not of all time.
      if (r.status === 'answered' && ((noSubject(q) && ((lost && asked === text) || event)) || (event && points))) r = leans(text);
    }
    if (own) condition = text.match(CONDITION)?.[0].trim() ?? text;
    else if (/^what-if/.test(r.id ?? '')) condition ??= text.replace(/[?.!\s]+$/, '');
    if (r.memory?.sym || r.memory?.group || r.memory?.syms) mem = r.memory;
    else if (q.syms.length === 1) mem = { sym: q.syms[0].symbol }; // not answered, but what "it" is from here on
    last = r.status === 'answered' ? r : null;
    if (r.status === 'answered') before = asked;
    else { lost = true; event ||= !ASKS.test(text) && !/\?/.test(text) && (q.has('FALL', 'RISE', 'BUY', 'SELL', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO', 'REACH') || (q.nums.length > 0 && q.syms.length > 0)); }
    return { text, points, r: { ...r, question: text }, q };
  });
  // "How much did I make last month and how much did I deposit": the same month for both.
  const times = [...new Set(out.flatMap((p) => p.q.tokens.filter((t) => t.tag === 'TIME').map((t) => t.text)))];
  if (times.length === 1) {
    for (const p of out) {
      if (!p.r.assumed) continue;
      const r = answerOne(`${p.text.replace(/[?.!\s]+$/, '')} ${times[0]}`, book, mem);
      if (r.status === 'answered') p.r = { ...r, question: p.text };
    }
  }
  return out;
}

/** "I sold Disney on Nov 27.": a statement that sets the scene, not a question to answer or decline. */
const scene = (p) => /^\W*(?:i|i'm|im|we|my|the)\b/i.test(p.text) && !/\?|\b(?:how|what|when|which|if)\b/i.test(p.text);

/** The parts to show: the whole text answered as one question only when that leaves nothing out. */
function split(text, whole, book, memory) {
  if (whole.whole) return [whole];
  const pieces = text.split(NEW_QUESTION).map((s) => plain(s?.trim())).filter((s) => s && /[a-z0-9]/i.test(s));
  if (pieces.length < 2) return [whole];
  if (pieces.length > 6) return [{ ...leans(text, 'That’s a lot at once. Ask me a few questions at a time.'), need: null }];
  const parts = answerParts(pieces, book, memory);
  const answered = parts.filter((p) => p.r.status === 'answered' && !scene(p));
  if (whole.status === 'answered') {
    const left = parts.some((p) => {
      if (scene(p)) return false;
      if (p.r.status === 'answered') return !covers(whole, p.r);
      // It couldn't be answered alone. Fine when it leans on the rest; otherwise the whole answer skipped it.
      return ASKS.test(p.text) && !p.points && !GOES_ON.test(p.text) && !IF_NOT.test(p.text) && !noSubject(p.q) && !parts.some((x) => x.q.has('IF'));
    });
    if (!left || !answered.length) return [whole];
  } else if (!answered.length && !(!whole.need && parts.some((p) => p.r.need))) return [whole];
  const shown = parts.filter((p) => p.r.status === 'answered' || p.r.need || !scene(p));
  return shown.map((p) => p.r);
}

const FEW = /\b((?:last|past|previous) )(?:few|several)( (?:days|weeks|months|years))\b/i;
/** "The last few days" has no number: answered only when 3, 4 and 5 all give the same. */
function few(text, book, memory) {
  if (!FEW.test(text)) return null;
  const tries = [3, 4, 5].map((n) => answerOne(text.replace(FEW, `$1${n}$2`), book, memory));
  if (tries.some((r) => r.status === 'declined' && (r.code === 'unknown-words' || !r.id))) return tries[0];
  if (tries.every((r) => r.status === 'answered') && new Set(tries.map(key)).size === 1) return { ...tries[2], notes: ['“A few” isn’t a number, but it’s the same for 3, 4 or 5.', ...tries[2].notes] };
  const unit = text.match(FEW)[2].trim();
  return declined({ text, corrections: [] }, 'unclear', `“A few ${unit}” could be 3 or 5, and the answer isn’t the same. Say how many, like “the last 3 ${unit}”.`);
}

const BETWEEN = /^[\s,]*(?:(?:than|vs\.?|versus|compared? (?:to|with)|against|or|and|to|i did|it was|they were|in|during|over|for|on|the)[\s,]+)*$/i;
/** "Did I spend more this month than last month": the same question for each period, then the two compared. */
function twoPeriods(text, book, memory) {
  const q = readQuestion(text, book, memory);
  const at = q.tokens.filter((t) => t.tag === 'TIME');
  if (at.length !== 2 || q.unknown.length || q.note || q.has('WASH', 'IF', 'DOUBLE', 'TRIPLE', 'HALVE') || !(q.has('MORE', 'LESS', 'DIFF', 'THAN') || /\bcompare[sd]?\b/i.test(text))) return null;
  // Two moves of the account or a holding are compared in calc-history.js.
  if (candidates(q)[0]?.c.id === 'compare-periods') return null;
  const i = text.toLowerCase().indexOf(at[0].text.toLowerCase());
  const j = i < 0 ? -1 : text.toLowerCase().indexOf(at[1].text.toLowerCase(), i + at[0].text.length);
  if (j < 0 || !BETWEEN.test(text.slice(i + at[0].text.length, j) || ' ') || /\d+ times\b/i.test(text)) return null;
  // "My ETFs vs my stocks this month and today" compares ETFs and stocks, not the two periods.
  if (!q.has('MORE', 'LESS', 'DIFF') && !/\b(?:than|vs|versus|compared?|against|or)\b/i.test(text.slice(i + at[0].text.length, j)) && !/^\W*compare\b/i.test(text)) return null;
  const lead = text.slice(0, i); const rest = text.slice(j + at[1].text.length);
  // Taken alone, each half mustn't keep a word that compares.
  const strip = (s) => s.replace(/\b(?:what(?:'s| is| was)? )?(?:the |a )?(?:difference|gap) (?:in|between|of) |\bcompare |\bhow (?:do|does|did) (?=my |how much )|\b(?:how much )?(?:more|less|higher|lower|better|worse|bigger|smaller|larger|fewer|greater)\b(?: money)? ?(?!than)/gi, (m) => (/^how much/i.test(m) ? 'how much ' : ''));
  const alone = [at[0].text, at[1].text].map((t) => answerOne(`${strip(lead)}${t}${strip(rest)}`.replace(/\s+/g, ' ').trim(), book, memory));
  const bad = alone.find((r) => r.status !== 'answered');
  // The same calculation for both, so that the two numbers mean the same thing.
  if (bad) return bad.id || bad.code === 'missing' ? { ...bad, question: text } : null;
  // Today is measured from the page and earlier days from snapshots: both are price moves.
  const alike = (x) => ['today', 'account-change', 'symbol-change'].includes(x.id);
  const both = alone[0].id === alone[1].id || alone.every(alike) ? compareTwo(alone, q, text) : null;
  return both && { status: 'answered', id: 'two-periods', reading: alone.map((r) => r.reading).join(', against '), notes: [...new Set(alone.flatMap((r) => r.notes))], steps: alone.flatMap((r) => r.steps.slice(-2)), ...both, source: alone[0].source, question: text, corrections: q.corrections, memory: alone[0].memory };
}

/** Why the answer shown isn't to every word of the question. */
const leftOut = (list) => `I left out ${joinAnd(list.map((x) => `“${x}”`))}.`;

/**
 * Answers a question: { status: 'answered' | 'partial' | 'declined', parts: [...] }.
 * Each part has headline, values, steps, notes, reading, or a decline reason.
 * memory: the previous answer's `memory`, so "it" can refer to its holding, and
 * "what about Apple" to its question.
 * When it can't be answered as it stands, side remarks ("for college") are left
 * out and said so. A part that is still declined has `suggestions`: at most
 * three questions that do have an answer, for the person to choose from.
 */
export function calculate(question, book, memory = null) {
  const r = work(question, book, memory);
  if (r.status === 'answered') return r;
  const aside = withoutAsides(plain(question));
  const again = aside && work(aside.text, book, memory);
  if (again?.status === 'answered' && !aside.maybe) {
    const [first, ...rest] = again.parts;
    return { ...again, question: r.question, parts: [{ ...first, question: again.parts.length > 1 ? first.question : r.question, leftOut: aside.left, notes: [leftOut(aside.left), ...first.notes] }, ...rest] };
  }
  // Still no answer, but now for the question's own reason.
  if (aside && !aside.maybe && !again.parts.some((p) => p.code === 'unknown-words') && r.parts.some((p) => p.code === 'unknown-words') && again.parts.some((p) => p.id || p.need || p.status === 'answered')) {
    return { ...again, question: r.question, parts: again.parts.map((p, i) => (i ? p : { ...p, question: again.parts.length > 1 ? p.question : r.question, leftOut: aside.left, ...(p.status === 'answered' ? { notes: [leftOut(aside.left), ...p.notes] } : { reason: `${p.reason} ${leftOut(aside.left)}` }) })) };
  }
  const quiet = book.uncounted ?? book;
  const ask = (q) => work(q, quiet, null);
  const parts = r.parts.map((p) => {
    if (p.status !== 'declined') return p;
    const list = suggestionsFor(p, plain(p.question), quiet, ask, again?.status === 'answered' && r.parts.length === 1 ? aside.text : null);
    return list.length ? { ...p, suggestions: list } : p;
  });
  return { ...r, parts, suggestions: [...new Set(parts.flatMap((p) => p.suggestions ?? []))].slice(0, 3) };
}

function work(question, book, memory) {
  const asked = String(question ?? '').trim();
  const text = supposed(plain(asked), book);
  const again = sameAbout(text, memory?.text, book) ?? partOf(text, memory?.text, book) ?? moreOf(text, memory, book);
  const whole = few(text, book, memory) ?? twoPeriods(text, book, memory);
  const first = whole ? [whole] : split(text, answerOne(again ?? text, book, memory), book, memory);
  const shown = orSuppose(first, text, book, memory, readQuestion);
  // What a period's saved part says goes right after why the whole of it can't be answered.
  const parts = shown.flatMap(({ covered: some, ...p }) => (some ? [p, { ...some, memory: { sym: null, group: null, text } }] : [p]));
  // What's shown or passed on is the question as it was written.
  if (parts.length === 1) parts[0] = { ...parts[0], question: asked };
  const ok = parts.filter((p) => p.status === 'answered');
  const last = [...parts].reverse();
  const about = last.find((p) => p.memory?.sym)?.memory ?? last.find((p) => p.memory?.group)?.memory ?? null;
  return {
    status: ok.length === parts.length ? 'answered' : ok.length ? 'partial' : 'declined',
    parts, question: asked,
    need: parts.find((p) => p.need)?.need ?? null,
    memory: ok.length ? { sym: about?.sym ?? null, syms: about?.sym || about?.group ? null : last.find((p) => p.memory?.syms)?.memory.syms ?? null, group: about?.group ?? null, text: ok.at(-1).memory?.text ?? null } : null,
  };
}
