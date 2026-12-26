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
import { Decline, joinAnd, money, needActivity, qty } from './calc-kit.js';
import { HOLDINGS } from './calc-holdings.js';
import { RETURNS } from './calc-returns.js';
import { INCOME } from './calc-income.js';
import { HISTORY } from './calc-history.js';
import { PLAN } from './calc-plan.js';
import { MORE } from './calc-more.js';
import { FACTS } from './calc-facts.js';
import { ASKED } from './calc-answers.js';
import { EACH } from './calc-each.js';
import { plain as plainWords } from './calc-phrase.js';
import { plainPast } from './calc-past.js';
import { resolveEvent } from './calc-time.js';
import { groupName } from './calc-ledger.js';
import { compareTwo, day } from './calc-kit.js';
import { withoutAsides } from './calc-aside.js';
import { joined, withoutChat } from './calc-said.js';
import { asksFor, misses, repaired } from './calc-guard.js';
import { isMeant, notOurs, SAYS, wants } from './calc-refuse.js';
import { because } from './calc-reason.js';
import { changed, pointed, POSITION, REACTION, remark, THAT_TIME } from './calc-altered.js';
import { slotsOf } from './reader-slots.js';
import { cutOut, idle, suggestionsFor } from './calc-suggest.js';
import { orSuppose } from './calc-suppose.js';
import { doubtsOf, isPlain, matchQuestion, talkDoubtsOf } from './reader.js';
import { asOwner } from './calc-owner.js';
import { follow, frameOf, LEAD, LEANS, sceneOf } from './calc-frame.js';
import { onLast } from './calc-last.js';
import { asks, complete, pointsBack, terse } from './calc-terse.js';
import { decide, matchStands, plainer, spelled, standsAlone, WHY_OFFERED } from './calc-sure.js';

export { frameOf, applyFrame } from './calc-frame.js';
export { decide, kindOf, RELIABLE } from './calc-sure.js';

export { makeBook } from './calc-book.js';

/**
 * Tags that change what the right answer is. A calculation may only accept one
 * under `uses`, as a promise that it acts on it; listing one in `may` does
 * nothing, so a forgotten one leads to a decline and not to a wrong answer.
 */
export const SENSITIVE = new Set('NOT OTHER HALF CASH BIGGEST SMALLEST MORE LESS OVER UNDER FIRST LAST AVG PERMONTH PERYEAR DIRECT REALIZED THAN DIFF LIST HOWMANY WHEN PCT MOVERS NTH BANK CLOSE DOUBLE TRIPLE HALVE TOZERO BUY SELL IF EXPECTED TAX DAY'.split(' '));

/** The question in plain words, whatever it asks about. */
const plain = (text) => plainPast(plainWords(text))
  // "Since Sep 1, 2026": the comma belongs to the date, and doesn't start another question.
  .replace(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?), ?(20\d\d)\b/gi, '$1 $2');

const prepare = (c) => {
  const need = c.need.split(' ').map((g) => g.split('|'));
  const count = (tag) => need.filter((g) => g.length === 1 && g[0] === tag).length;
  const range = (v, tag) => (v == null ? [count(tag), count(tag)] : Array.isArray(v) ? v : [v, v]);
  return { rank: 0, ...c, need, allowed: new Set([...need.flat(), ...(c.may ?? '').split(' ').filter((t) => !SENSITIVE.has(t)), ...(c.uses ?? '').split(' ')]), syms: range(c.syms, 'SYM'), groups: range(c.groups, 'GROUP'), nums: range(c.nums, 'NUM') };
};
export const CALCULATIONS = [...HOLDINGS, ...RETURNS, ...INCOME, ...HISTORY, ...PLAN, ...MORE, ...FACTS, ...ASKED, ...EACH].map(prepare);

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
  if (q.unknown.length) return declined(q, 'unknown-words', `I don’t know what to do with ${joinAnd([...new Set(q.unknown)].map((w) => `“${w}”`))}, so I’d rather not guess.`, q.has('SHOULD', 'NEWS', 'TAX') ? {} : { open: true });
  if (q.note) return declined(q, 'unclear', q.note);
  if (q.has('SHOULD')) return declined(q, 'advice', 'That’s a decision, not a calculation, so I leave it to you. I can work out the numbers behind it.');
  if (q.has('NEWS')) return declined(q, 'not-in-data', 'That needs the news, which I don’t calculate from.');
  if (q.has('WHY')) return declined(q, 'not-in-data', 'I can show what changed and by how much, but not why.');
  if (q.has('SECTOR')) return declined(q, 'not-in-data', 'Robinhood’s pages don’t say which sector a holding is in, so I can’t add up sectors. I can compare your ETFs, stocks and crypto.');
  if (q.has('YEARLYRATE')) return declined(q, 'not-in-data', 'I only work out a time-weighted or money-weighted return for your whole account, over the days I saved. For a holding or a group, ask how much you’re up since you bought, or over a period like “this month”.');
  if (q.has('BONDS')) return declined(q, 'unclear', 'I can only say whether you own bond funds, and what they’re worth. Ask “do I own any bonds?”, or name the fund.');
  if (q.has('GOLDS') && q.has('PRICE')) return declined(q, 'not-in-data', 'I only have the prices of what you hold, not of gold itself.');
  if (q.has('GOLDS')) return declined(q, 'unclear', 'I can only say whether you own gold funds, and what they’re worth. Ask “do I own any gold?”, or name the fund.');
  if (q.has('STATS')) return declined(q, 'not-in-data', 'I don’t have market statistics like beta or P/E for a whole portfolio.');
  if (q.has('FEES')) return declined(q, 'not-in-data', 'I only know what funds charge a year. Try “how much do my funds cost me a year?”', { open: true });
  if (q.has('LOTS', 'LONGTERM', 'REALIZED')) return declined(q, ...(/\ba lot\b/i.test(q.text) ? ['advice', 'Whether something is a lot is for you to judge. I can give the amount, or its share of your account.'] : ['not-in-data', 'I can’t see your tax lots, only the average cost of each holding.', { open: true }]));
  if (q.has('TAX')) return declined(q, 'not-in-data', 'I can’t work out your taxes: they depend on your tax lots and the rest of your income.');
  if (q.has('CLOSE')) return declined(q, 'not-in-data', 'I don’t have official closing prices. Robinhood shows me the price now, and I can give the one I saved on a past day: try “Apple’s price yesterday”.');
  if (q.has('IT')) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.', { open: true });
  return declined(q, 'unclear', 'I’m not sure what to work out here. Try naming the holding, the number and the period.', { open: true });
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
  // "Tech as in Nvidia and Apple": the companies are named, so no sector is needed.
  if (q.has('SECTOR') && q.syms.length > 1) {
    const named = text.replace(/\b(?:big )?tech(?:nology)?(?: (?:names|stocks?|companies|ones))?(?:,? (?:as in|like|meaning|i mean|namely|such as))?[\s,:]+/i, '');
    const r = named === text ? null : answerOne(named, book, memory);
    if (r?.status === 'answered') return { ...r, question: text };
  }
  // "What's its dividend" is about the holding in the last answer, not the whole account.
  if (ITS.test(text) && !q.syms.length && !q.groups.length && !q.has('PORTFOLIO', 'HOLDINGS', 'BIGGEST', 'SMALLEST', 'CASH', 'WHICH')) {
    if (!memory?.sym) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.');
    const r = answerOne(text.replace(ITS, `${memory.sym} `), book, null);
    return r.status === 'answered' ? { ...r, question: text } : r;
  }
  // "How much did I pay for that", with nothing it could be.
  if (q.has('COST') && !memory?.sym && !q.syms.length && !q.groups.length && /\bfor (?:that|it|this|them|those)(?: one)?\W*$/i.test(text) && q.tokens.every((t) => ['COST', 'HOWMUCH', 'IT', 'POINTER', 'TOTAL'].includes(t.tag))) return declined(q, 'unclear', 'I’m not sure which holding you mean. Name it and I’ll work it out.');
  if (q.has('HOWTO')) return declined(q, 'advice', 'I can only read and calculate. For how to do something in Robinhood, use its help pages.');
  // "Since my last buy": the date comes from the History page.
  if (q.times.some((t) => t.event)) {
    // Only when it was read today: a newer buy would be the last one.
    if (q.times.some((t) => t.event?.kinds)) try { needActivity(book, null, 'your trades'); } catch (e) { if (e instanceof Decline) return declined(q, e.code, e.message, { need: e.need ?? null }); throw e; }
    q.times = q.times.map((t) => resolveEvent(t, q.syms.length === 1 ? q.syms[0].symbol : null, book));
    const no = q.times.find((t) => t.unclear);
    if (no) return declined(q, 'not-in-data', no.unclear);
    [q.time] = q.times;
  }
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

/** What "one" is, after a question about several. */
const ONE_OF = { DEPOSIT: 'deposit', WITHDRAW: 'withdrawal', DIVIDEND: 'dividend', SELL: 'sale', BUY: 'buy' };

/**
 * "What about Microsoft?", "and last month?", "and worst?": the question before
 * it, about something else. Null when the text is a question of its own.
 */
function sameAbout(text, before, book) {
  if (!before) return null;
  // "Compared to AAPL", after how something did in a time.
  const against = text.match(/^\W*(?:and |but )?(?:how (?:does|did) (?:that|it) )?(?:compared? (?:to|with)|vs\.?|versus|against)\s+(.+?)\W*$/i)?.[1];
  if (against) {
    const [x, was] = [readQuestion(against, book), readQuestion(before, book)];
    const when = was.tokens.find((t) => t.tag === 'TIME')?.text;
    if (when && !x.unknown.length && x.tokens.length === 1 && x.has('SYM', 'GROUP', 'BENCH') && was.syms.length + was.groups.length < 2) return was.syms.length ? `${was.syms[0].symbol} vs ${against} ${when}` : was.groups.length ? `my ${was.groups[0]} vs ${against} ${when}` : `how did i do vs ${against} ${when}`;
  }
  if (/^\W*(?:and )?(?:how much|what) (?:is|was|would) (?:that|it)(?: be)? (?:in (?:percent|%)|as a percent(?:age)?)\W*$/i.test(text)) return `${bareText(before)} in percent`;
  // "When was the last one", after deposits: the last deposit.
  const one = text.match(/\b(?:last|latest|most recent|first|biggest|largest|smallest) one\b/i);
  if (one) {
    const was = readQuestion(before, book);
    const noun = Object.entries(ONE_OF).find(([t]) => was.has(t))?.[1];
    return noun && Object.keys(ONE_OF).filter((t) => was.has(t)).length === 1 ? `${text.replace(/\bone\b/i, noun)}${was.syms.length === 1 ? `${/buy|sale/.test(noun) ? ' of' : ' from'} ${was.syms[0].symbol}` : ''}` : null;
  }
  const lead = text.match(/^\W*(?:(?:and|so|ok|but|then)\s+)*(?:(?:what|how) about|and|any)\s+(?:(?:on|for|from|in|with|the)\s+)?/i) ?? text.match(/^\W*(?:just |only )?(?:from|for|on|in)\s+(?=\S+(?: \S+){0,2}\W*$)/i);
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
      else if (old.has('DAY') && old.has('BIGGEST', 'SMALLEST')) out = `${bareText(out)} for ${t.text}`;
      // "How did I do this month", "and VOO?".
      else if (time && old.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') && !old.has('BIGGEST', 'SMALLEST', 'WHICH', ...FLOWS)) out = `how did ${t.tag === 'GROUP' ? 'my ' : ''}${t.text} do ${time}`;
      else return null;
    } else return null;
  }
  return out;
}

/** "How is it doing since", after a trade: since that trade. */
function sinceThat(text, memory, book) {
  if (!memory?.text || !/\bsince(?: then| that)?\W*$/i.test(text)) return null;
  const old = readQuestion(memory.text, book);
  return old.has('BUY', 'SELL') && old.has('BUY') !== old.has('SELL') ? text.replace(/\bsince(?: then| that)?\W*$/i, `since my last ${old.has('BUY') ? 'buy' : 'sale'}`) : null;
}

/** "How much of that is from KO\", after "dividends this year": the same question about KO alone. Null when it isn't that. */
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

const OF_TRADE = /^\W*(?:and |so |ok )?(?:(?:at|for) )?(?:what|which|how much|how many)(?: was| were)?(?: the| my)? ?(?:price|prices|shares|cost|amount)?(?: (?:did|have) (?:i|we)(?: get| have)? ?(?:pay|paid|spend|spent|buy|bought|sell|sold|get|got)?)?(?: (?:it|them|that|those|each|a share|per share))?(?: (?:for|at)(?: (?:it|them|that|those))?)?\W*$/i;

/**
 * A follow-up that leaves out what it is about: "and cost?" after a holding's
 * worth, "by how much?" after a yes or no. Null when it can stand alone.
 */
function moreOf(text, memory, book) {
  if (!memory?.text) return null;
  const q = readQuestion(text, book, memory);
  const old = readQuestion(memory.text, book);
  // "How much in total", after deposits or trades: the answer said so.
  if (/^\W*(?:and )?(?:(?:how much|what)(?: is| was|'s)? )?(?:that )?(?:in total|altogether|all together|in all|the total|total)\W*$/i.test(text) && old.has(...FLOWS)) return memory.text;
  // "How much did it lose", after the worst stock this month: this month.
  if (memory.sym && old.time && old.times.length === 1 && !old.has(...FLOWS) && !q.time && q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') && !q.has('SINCEBUY', 'TOTAL', 'IF', 'EXPECTED') && !q.nums.length && /\b(?:it|that)\b/i.test(text)) return `${bareText(text)} ${old.tokens.find((t) => t.tag === 'TIME').text}`;
  // "And before that", after the last buy: the last two.
  if (/^\W*(?:and |what about |how about )?(?:the )?(?:one |ones )?before (?:that|it)?(?: one)?\W*$/i.test(text) && /\b(?:last|latest) (?!\d)/i.test(memory.text)) return memory.text.replace(/\b(?:last|latest) (?!\d)/i, 'last 2 ');
  if (q.unknown.length || !q.tokens.length) return null;
  // "Did I make money on it", after a sale: on what was sold.
  if (q.has('GAIN', 'LOSS') && !readQuestion(text, book).syms.length && !q.time && /\b(?:it|that|them|those)\b/i.test(text) && readQuestion(memory.text, book).has('SELL')) {
    const r = answerOne(memory.text, book, memory);
    const sold = afterTrade(r.status === 'answered' ? { ...r, id: r.id === 'trade-list' ? 'trades-in' : r.id } : null, readQuestion(text, book), r.memory);
    if (sold && sold !== MANY_BUYS && sold !== MANY_SALES) return sold;
  }
  // "At what price", "how much did I pay", after a trade: the answer to that has them all.
  if (OF_TRADE.test(text) && !(q.has('SELL') && !old.has('SELL', 'TRADE')) && !(q.has('BUY') && !old.has('BUY', 'TRADE')) && !q.syms.length && !q.groups.length && !q.time) {
    const r = answerOne(memory.text, book, memory);
    if (/^(?:trades-in|trade-list|last-trade|trade-dates|first-trade|last-paid|activity)$/.test(r.id)) {
      // Several trades: each with its price.
      const each = / at \$| at an average/.test(r.headline) ? null : answerOne(`${bareText(memory.text)} each`, book, memory);
      return each?.status === 'answered' && / at \$/.test(each.headline) ? `${bareText(memory.text)} each` : memory.text;
    }
  }
  if (POINTS.test(text)) return null;
  // "What did I last pay", after a question about VOO: for VOO.
  if (memory.sym && !q.syms.length && !q.groups.length && !q.time && q.has('LAST') && q.has('COST', 'PRICE', 'AVGCOST')) return `${bareText(text)} for ${memory.sym}`;
  // "Which stock helped most", after a week's gain: in that week.
  if (q.has('MOVERS') && !q.time && readQuestion(memory.text, book).time) return `${bareText(text)} ${readQuestion(memory.text, book).tokens.find((t) => t.tag === 'TIME').text}`;
  // "From who", "which one": the answer before names it.
  if (/^\W*(?:and )?(?:from |by )?(?:who|whom|which(?: one| stock| company| fund)?|what(?: stock| company| one))\W*$/i.test(text)) {
    const old = readQuestion(memory.text, book);
    if (old.has('LAST', 'BIGGEST', 'SMALLEST', 'BUY', 'SELL', 'TRADE') && old.has(...FLOWS)) return memory.text;
    if (old.has('DIVIDEND', 'RECEIVED', 'INCOME', 'COST') && !old.syms.length) return `who paid me dividends ${old.tokens.find((t) => t.tag === 'TIME')?.text ?? ''}`.trim();
  }
  // "What happened", after the worst day: what moved it.
  if (/^\W*(?:and |so )?(?:what happened|why|how come|what moved)(?: then| that day| on that day)?\W*$/i.test(text)) {
    const r = answerOne(memory.text, book, memory);
    const at = r.id === 'best-day' ? r.values.find((v) => v.unit === 'date')?.v : null;
    if (at) return `what moved my account on ${day(at).replace(',', '')}`;
  }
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
  const shown = parts.filter((p) => p.r.status === 'answered' || p.r.need || !scene(p))
    // "What does he own, then. Just the names.": the same answer once.
    .filter((p, i, all) => p.r.status !== 'answered' || all.findIndex((x) => x.r.headline === p.r.headline) === i);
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
const SPAN = '(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve) ?-?(d|day|days|w|wk|wks|week|weeks|m|mo|month|months|y|yr|year|years)';
const SHORT_UNIT = { d: 'day', w: 'week', wk: 'week', m: 'month', mo: 'month', y: 'year', yr: 'year' };
/** "1w NVDA", "NVDA 1 month", "30 day VOO return": a holding, a group or the account, and how long. Null when it isn't only that. */
function shorthand(text, book) {
  const s = bareText(text);
  const m = s.match(new RegExp(`^(.+?) (?:for |over |in )?${SPAN}(?: (returns?|change|performance|chart|move|gains?|p&l|pnl))?$`, 'i'));
  const w = m ? null : s.match(new RegExp(`^${SPAN} (.+?)(?: (returns?|change|performance|chart|move|gains?|p&l|pnl))?$`, 'i'));
  if (!m && !w) return null;
  const [who, n, u, what] = m ? m.slice(1) : [w[3], w[1], w[2], w[4]];
  const q = readQuestion(who.replace(/ (?:returns?|change|performance|chart|move|gains?|p&l|pnl)$/i, ''), book);
  if (!q.tokens.length || q.tokens.length > 2 || q.note || q.unknown.length || !q.tokens.every((t) => ['SYM', 'GROUP', 'PORTFOLIO', 'BENCH'].includes(t.tag))) return null;
  const unit = SHORT_UNIT[u.toLowerCase()] ?? u.toLowerCase().replace(/s$/, '');
  const one = /^(?:1|one)$/i.test(n);
  return `${/perf|return|change|move|gain|p&l|pnl/i.test(`${what ?? ''} ${who}`) && q.has('PORTFOLIO') ? 'change in ' : ''}${who} last ${one ? '1' : n} ${unit}${one ? '' : 's'}`;
}

/** "Did I spend more this month than last month": the same question for each period, then the two compared. */
function twoPeriods(text, book, memory) {
  const q = readQuestion(text, book, memory);
  const at = q.tokens.filter((t) => t.tag === 'TIME');
  if (at.length !== 2 || q.unknown.length || q.note || q.has('WASH', 'IF', 'DOUBLE', 'TRIPLE', 'HALVE') || !(q.has('MORE', 'LESS', 'DIFF', 'THAN') || /\bcompare[sd]?\b/i.test(text))) return null;
  // Two moves of the account or a holding are compared in calc-versus.js.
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
const LISTED = 'PRICEGAIN WORTH PORTFOLIO CASH PRICE DIVIDEND INCOME INTEREST LENDING DEPOSIT WITHDRAW TRADE BUY SELL GAIN LOSS CHANGE HOLDINGS YIELD AVGCOST COST SHARES MIX FEES'.split(' ');
const TOGETHER = /\b(?:if|between|both|sum|combined|together|ratio|vs|versus|than|compare\w*|difference|split|or|minus|less|plus|if|would|should|will|either|average|total of|percent|share of)\b|%/i;
const ONGOING = ['PRICEGAIN', 'DIVIDEND', 'INCOME', 'INTEREST', 'LENDING', 'DEPOSIT', 'WITHDRAW', 'TRADE', 'BUY', 'SELL', 'GAIN', 'LOSS', 'CHANGE'];
/** "Balance, cash and dividends this year": each on its own. Only when every one of them can be answered; null otherwise. */
function listed(text, book, memory) {
  // "NVDA and Tesla today".
  const every = readQuestion(text, book, memory);
  if (every.syms.length > 1 && every.time?.today && every.tokens.length === every.syms.length + 1) return every.syms.map((s) => ({ ...answerOne(`how did ${s.symbol} do today`, book, memory), question: s.text }));
  if (TOGETHER.test(text)) return null;
  const pieces = text.split(/\s*,\s*(?:and\s+)?|\s+(?:\+|&|and)\s+/i).map((s) => bareText(s.trim())).filter(Boolean);
  if (pieces.length < 2 || pieces.length > 5 || pieces.slice(1).some((p) => ASKS.test(p) || /^(?:at|for|of|in|on|from|to|by)\b/i.test(p))) return null;
  const qs = pieces.map((p) => readQuestion(p, book, memory));
  // "Gains today, this week and this month", "balance now and a week ago": one thing at several times.
  if (qs.slice(1).every((q) => q.tokens.length === 1 && q.time) && !qs[0].unknown.length && !qs[0].note && (qs[0].time || /\bnow$/i.test(pieces[0]))) {
    const was = qs[0].tokens.find((t) => t.tag === 'TIME')?.text;
    const lead = was ? (qs[0].tokens.length === 1 ? '' : pieces[0].replace(was, ' ')) : pieces[0].replace(/ now$/i, '');
    const rows = pieces.map((p, i) => ({ ...answerOne(i ? `${lead} ${p}`.replace(/\s+/g, ' ').trim() : p, book, memory), question: p }));
    return rows.some((r) => r.status === 'answered') && rows.every((r) => r.status === 'answered' || r.covered) ? rows : null;
  }
  if (qs.some((q) => q.unknown.length || q.note || !q.tokens.length || q.tokens.length > 6 || !q.has(...LISTED) || q.nums.length || q.has('IF', 'NOT', 'EXPECTED', 'PCT', 'BIGGEST', 'SMALLEST', 'WHY'))) return null;
  if (qs.some((q) => q.groups.length) && qs.some((q) => !q.groups.length && !q.has('PORTFOLIO', 'CASH', ...FLOWS))) return null;
  if (!qs.every((q) => q.time) && qs.every((q) => q.has('GAIN', 'LOSS') && !q.has(...FLOWS) && !q.syms.length)) return null; // "my gains and losses"
  // What the list shares: "NVDA price and shares", "dividends and trades this month".
  const syms = qs.filter((q) => q.syms.length);
  const sym = syms.length === 1 && [qs[0], qs.at(-1)].includes(syms[0]) && syms[0].syms.length === 1 ? syms[0].syms[0].symbol : null;
  const times = qs.filter((q) => q.time);
  const time = times.length === 1 && times[0] === qs.at(-1) ? times[0].tokens.find((t) => t.tag === 'TIME').text : null;
  // "Earned in November from dividends and interest": the month is for both, not only the first.
  if (times.length === 1 && times[0] === qs[0] && qs[0].has(...FLOWS) && qs.slice(1).some((q) => q.has(...FLOWS))) return null;
  const parts = pieces.map((p, i) => {
    const q = qs[i];
    const more = `${sym && !q.syms.length && !q.groups.length && !q.has('PORTFOLIO', 'CASH', ...FLOWS) ? ` ${sym}` : ''}${time && !q.time && q.has(...ONGOING) ? ` ${time}` : ''}`;
    return { ...answerOne(p + more, book, memory), question: p };
  });
  if (!parts.some((r) => r.status === 'answered') || parts.some((r) => r.status !== 'answered' && !r.covered)) return null;
  return parts.filter((r, i) => parts.findIndex((x) => key(x) === key(r)) === i);
}

/**
 * Answers a question: { status: 'answered' | 'partial' | 'declined', parts: [...] }.
 * Each part has headline, values, steps, notes, reading, or a decline reason.
 * memory: the `memory` of the question before, answered or not: what it was about
 * (see calc-frame.js), so "it" can refer to its holding, and "what about Apple"
 * to its question. What an answer took from it is in its part's `carried`, and
 * in its reading. The result's own `memory` is for the next question.
 * When it can't be answered as it stands, side remarks ("for college") are left
 * out and said so. A part that is still declined has `suggestions`: at most
 * three questions that do have an answer, for the person to choose from.
 * A wording the rules don't know is then matched to a plain question, if
 * loadReader() (reader.js) has finished: the rules answer that one, and the
 * answer's `readAs` says which it was.
 */
export function calculate(question, book, memory = null) {
  // Nothing remembered but the buttons that were shown.
  const only = memory?.only ? memory.offered : null;
  return offering(withReason(byItself(looked(question, book, only ? null : memory, only ?? memory?.offered ?? []), String(question ?? '').trim(), book, only ? null : memory), String(question ?? '').trim(), book, !only && !!memory?.text), book);
}

const flat = (s) => bareText(String(s ?? '').toLowerCase().replace(/[^a-z0-9$%&.' ]+/g, ' ').replace(/\s+/g, ' ').trim());
/**
 * A question that was only offered back, although it can be answered as it
 * stands: "how much is my qqqm up", with "How much is my QQQM up?" as the button.
 * When it says all it needs by itself, or the button would be the very same
 * words, it is answered; what else it may mean stays a button.
 */
function byItself(r, text, book, memory) {
  const quiet = quietly(book);
  // "How much must it go up to recover", after Disney, read as a question about the whole account.
  if (r.status === 'answered' && r.kind === 'own' && r.readAs && memory?.sym && misses(text, r, memory, quiet) === 'the holding') {
    const list = [...new Set([spelled(plainer(`what is my break even on ${memory.sym}`, r, quiet, (q) => work(q, quiet, null))), r.readAs])].filter((q) => work(q, quiet, null).status !== 'declined' && flat(q) !== flat(text));
    return { status: 'declined', parts: [{ ...declined({ text, corrections: [] }, 'unclear', NOT_IT), suggestions: list, offered: true }], suggestions: list, offered: true, question: text, need: null, memory: { ...(r.memory ?? memory), missed: true, offered: list } };
  }
  // "Which quarter was the best", after dividends: theirs, which History has, and not one of gains that the snapshots don't reach.
  const best = r.status === 'declined' && memory?.topic === 'dividend' && !/\b(?:gains?|profits?|made|account|portfolio)\b/i.test(text) && /\b(?:which|what|best|worst)\b/i.test(text) && /\b(?:best|most|strongest|top|highest|worst|least|weakest|lowest)\b/i.test(text) ? text.match(/\b(month|quarter)\b/i)?.[1] : null;
  if (best) {
    const as = `Which ${best.toLowerCase()} did I get the ${/\b(?:worst|least|weakest|lowest)\b/i.test(text) ? 'least' : 'most'} dividends${/\bthis year\b/i.test(text) ? ' this year' : ''}?`;
    const x = work(as, book, null);
    if (x.status === 'answered') return { ...x, question: text, kind: 'own', readAs: as, parts: x.parts.map((p, i) => (i ? p : { ...p, question: text })), memory: frameOf({ ...x, readAs: as }, as, quiet, memory) };
  }
  if (r.status !== 'declined' || !r.offered || r.both) return r;
  const advice = wants(text) === 'advice' && readQuestion(text, quiet).syms.length > 0;
  const whole = advice || complete(plain(text), (t) => readQuestion(t, quiet), !!memory, text);
  const echoed = r.suggestions.some((q) => flat(q) === flat(text));
  // In a conversation, what doesn't say whose it is or what is asked may lean on the last question. The very words that
  // could be answered are, unless they point back, or pick from the holdings just named.
  const leaning = !!memory && !whole && !(echoed && asks(plain(text), (t) => readQuestion(t, quiet), text) && !(/^\W*(?:which|who|what)\b/i.test(text) && memory.syms?.length > 1));
  const twice = r.parts[0].reason === TWO_WAYS;
  if (!whole && !echoed && !twice) return r;
  const own = answer(asOwner(text)?.text ?? text, quiet, null);
  const rest = r.suggestions.filter((q) => flat(q) !== flat(text));
  const without = () => ({ ...r, suggestions: rest, offered: rest.length > 0, parts: r.parts.map((p) => (p.suggestions ? { ...p, suggestions: rest, ...(rest.length ? {} : { reason: LEANS }) } : p)) });
  // "Hold or dump it": the reason it gets on its own says what is asked, and a button for a sale wasn't asked for.
  if (advice) return own.status === 'declined' && own.parts[0].code === 'advice' ? { ...own, question: text, memory: memory ? { ...memory, missed: true } : own.memory } : r;
  if (leaning || own.status !== 'answered' || own.how || misses(text, own, null, quiet)) return echoed ? without() : r;
  // Two readings: the other one stands only when it is of the kind that was asked for.
  const others = rest.filter((q) => { const x = work(q, quiet, null); return x.status !== 'declined' && !sameAnswer(own, x) && !misses(text, { ...x, readAs: q }, null, quiet); });
  // One of the buttons says what these words were taken for, or there is nothing else: only then is the reading sure enough.
  const agreed = echoed || rest.some((q) => { const x = work(q, quiet, null); return x.status === 'answered' && sameAnswer(own, x); });
  if (others.length && !(whole ? agreed : echoed)) return r;
  // "Which stock helped the most", after a question about this year: not the best of today.
  if (['what-moved', 'movers', 'movers-today', 'extremes'].includes(own.parts[0].id) && memory?.period && !memory.period.today && !readQuestion(text, quiet).time && /\btoday\b/.test(own.parts[0].headline) && !/\bcost you|up or down\b/.test(text)) return echoed ? without() : r;
  if (own.readAs && twice) return r;
  // In a conversation the matcher, which knows the question before, has to see the same in it.
  if (memory && talkDoubtsOf() && !(matchQuestion(text, quiet, memory)?.list ?? []).slice(0, 2).some((x) => x.sure >= 0.4 && !x.carried.length && sameAnswer(own, work(x.question, quiet, null)))) return echoed ? without() : r;
  const x = saysSo(withLimit(answer(asOwner(text)?.text ?? text, book, null), text), text, book);
  const known = frameOf(x, text, quiet, memory);
  const { how: _, meant: __, match: ___, leans: ____, ...out } = x;
  return { ...out, question: text, kind: 'own', parts: x.parts.map((p, i) => (i ? p : { ...p, question: text, notes: [...(p.notes ?? []), ...(others.length ? [ALSO] : [])] })), suggestions: others.slice(0, 1), need: null, memory: others.length ? { ...known, offered: others.slice(0, 1) } : known };
}

/** What was understood of a question, to say back. */
const TOPICS = { DIVIDEND: 'dividends', INTEREST: 'interest', DEPOSIT: 'deposits', WITHDRAW: 'withdrawals', CASH: 'cash', EARNINGS: 'earnings', SELL: 'a sale', BUY: 'a buy' };
/** What is asked most about the things in a question: one holding first, then what it was about. */
function likeliest(q) {
  const s = q.syms[0]?.symbol; const g = q.groups[0] ? groupName(q.groups[0]) : null; const when = q.time && !q.time.future ? ` ${q.time.label}` : '';
  const [a, b] = q.syms.map((x) => x.symbol);
  const usd = q.nums.find((n) => n.unit === 'usd')?.v;
  if (b) return [`Which did better for me, ${a} or ${b}?`, `How much are my ${a} and ${b} worth together?`, `Is my ${a} worth more than my ${b}?`];
  const by = {
    SELL: s ? [`What ${s} did I sell?`, `How much have I made on ${s} including the shares I sold?`, `If I sell all my ${s} how much do I get?`] : ['How much did I make on everything I sold?', 'Which of my sales did best?', 'What was my last sale?'],
    BUY: s ? [`What ${s} did I buy?`, `Is my last ${s} buy up?`, `When did I last buy ${s}?`] : ['What did I buy?', 'What was my last buy?', 'Which of my purchases did best?'],
    DIVIDEND: s ? [`How much has ${s} paid me in dividends?`, `When is my next ${s} dividend?`, `What is the dividend yield of ${s}?`] : ['How much did I get in dividends?', 'When is my next dividend?', 'How much do I get in dividends a year?'],
    DEPOSIT: ['How much did I deposit?', 'When was my last deposit?', 'What did I do with my last deposit?'], WITHDRAW: ['How much did I withdraw?', 'When was my last withdrawal?'],
    INTEREST: ['How much interest did I get?', 'Show my interest by month'], EARNINGS: s ? [`When does ${s} report earnings?`] : ['Which of my holdings reports earnings next?'],
    CASH: ['How much cash do I have?', 'What percent of my account is cash?'],
  };
  const topic = Object.keys(by).find((t) => q.has(t));
  if (topic) return by[topic];
  if (s) return [`How much have I made on ${s}?`, `How much is my ${s} worth?`, `How much did ${s} change${when || ' today'}?`];
  if (g) return [`How much are my ${g} worth?`, `How much have I made on my ${g}?`, `Which of my ${g} did best?`];
  if (when) return [`How much did my account change${when}?`, `What happened in my account${when}?`];
  return usd ? [`Is my account over ${money(usd)}?`, `If I deposit ${money(usd)} what is my account worth?`] : [];
}
/** A declined question with the reason that fits its subject (calc-reason.js), instead of the word that stopped the reading. */
function withReason(r, text, book, follows) {
  if (r.status !== 'declined') return r;
  const first = book.records?.[0]?.readAt;
  const likely = !!(r.suggestions?.length) && (matchQuestion(text, quietly(book))?.list?.[0]?.p ?? 0) >= 0.5;
  const q = readQuestion(text, quietly(book));
  const nums = q.nums.map((n) => (n.unit === 'usd' ? money(n.v) : n.unit === 'pct' ? `${n.v}%` : qty(n.v)));
  const understood = [...new Set([...q.syms.map((s) => s.symbol), ...q.groups.map((g) => `your ${groupName(g)}`), ...nums, ...(q.time ? [`“${q.time.label}”`] : []), ...Object.entries(TOPICS).filter(([t]) => q.has(t)).map(([, w]) => w)])];
  const why = because(text, r, { since: first ? day(first) : null, likely, named: q.syms.length, understood, follows });
  if (!why) return r;
  const { suggestions, offered, ...part } = r.parts[0];
  let suggest = why.suggest ?? r.suggestions ?? [];
  // The words were known, and nothing said what to do with them: the likeliest questions about them. Not for a number
  // that none of those would use, or for words that go on from something.
  if (!suggest.length && !pointsBack(text) && !q.nums.some((n) => n.unit !== 'usd') && /^I picked out /.test(why.reason)) suggest = likeliest(q).slice(0, 3);
  return { ...r, parts: [{ ...part, code: why.code, reason: why.reason, ...(suggest.length ? { suggestions: suggest } : {}) }], suggestions: suggest, ...('offered' in r || suggest.length ? { offered: (!!r.offered || /^I picked out /.test(why.reason)) && suggest.length > 0 } : {}) };
}

const LIMIT = 'I can’t see how much of it Robinhood lets you withdraw today: money from recent deposits and sales can take a few days. Look under Transfers in Robinhood.';
/** "How much cash can I take out": the cash is known, what may leave today isn't, so it is only half an answer. */
function withLimit(r, asked) {
  if (r.parts.length !== 1 || r.parts[0].id !== 'cash-out' || r.status !== 'answered') return r;
  return { ...r, status: 'partial', parts: [r.parts[0], { ...declined({ text: asked, corrections: [] }, 'not-in-data', LIMIT), about: 'withdrawable' }] };
}

/** Every button leads to an answer, and a tap on one is known for what it is: a whole question. */
function offering(r, book) {
  const all = [...new Set([...(r.suggestions ?? []), ...r.parts.flatMap((p) => p.suggestions ?? [])])];
  if (!all.length) return r;
  const quiet = quietly(book);
  const good = new Set(all.filter((q) => { const x = answer(asOwner(q)?.text ?? q, quiet, null); return x.status !== 'declined' || !!x.need; }));
  const keep = (list) => list?.filter((q) => good.has(q));
  const parts = r.parts.map((p) => (p.suggestions ? (keep(p.suggestions).length ? { ...p, suggestions: keep(p.suggestions) } : (({ suggestions, offered, ...rest }) => rest)(p)) : p));
  const offered = !!r.offered && good.size > 0;
  return { ...r, parts, ...(r.suggestions ? { suggestions: keep(r.suggestions) } : {}), ...('offered' in r ? { offered } : {}), memory: good.size ? { ...(r.memory ?? { v: 1, text: '', answered: false, only: true }), offered: [...good] } : r.memory?.offered ? { ...r.memory, offered: null } : r.memory };
}

function looked(question, book, memory, buttons) {
  const asked = String(question ?? '').trim();
  const owner = asOwner(asked);
  if (owner?.other) return { status: 'declined', parts: [declined({ text: asked, corrections: [] }, 'not-in-data', 'I can only see the account that’s open here, not someone else’s.')], question: asked, need: null, memory };
  const text = memory ? monthOnly(owner?.text ?? asked, book.now) : owner?.text ?? asked;
  // A "Did you mean" that was tapped is a whole question, whatever was asked before it.
  const tapped = buttons.includes(asked);
  // Not in the account at all, whatever its words look like.
  const barred = tapped ? null : notOurs(text, (t) => readQuestion(t, quietly(book)), (sym) => book.held(sym)?.kind ?? null);
  if (barred) return { status: 'declined', parts: [{ ...declined({ text: asked, corrections: [] }, barred.code, barred.reason), ...(barred.suggest.length ? { suggestions: barred.suggest.map(spelled) } : {}) }], suggestions: barred.suggest.map(spelled), question: asked, need: null, memory };
  // What it gets when asked alone, and as a follow-up by the rules.
  const last = (x, before) => saysSo(withLimit(guarded(bothParts(x, text, before, book), text, before, book), asked), text, book);
  const alone = () => last(settled(lookedAtTwice(answer(text, book, null), text, book), text, null, book), null);
  const after = () => last(settled(answer(text, book, memory), text, memory, book), memory);
  let r = tapped ? withLimit(settled({ ...answer(text, book, null), leans: true }, text, null, book), asked) : !memory ? alone() : altered(after, last, text, memory, book) ?? ((memory.text || memory.lost) && talkDoubtsOf() ? inTalk(alone(), after(), last, text, memory, book) : last(settled(lookedAtTwice(answer(text, book, memory), text, book), text, memory, book), memory));
  r = unrepeated(r, text, asked, book, (others) => (!memory || (others && !/\b(?:the lot|them|those|it|that|all of|these)\b/i.test(text)) ? alone() : null));
  // Said, not asked, and about something else: no answer, and what was spoken of before stays.
  if (!tapped && r.status !== 'declined' && remark(text, readQuestion(text, quietly(book)))) return { status: 'declined', parts: [declined({ text: asked, corrections: [] }, 'unclear', NO_QUESTION)], suggestions: [], question: asked, need: null, memory };
  const said = owner && r.status !== 'declined' ? r.parts.map((p, i) => (i ? p : { ...p, ...(p.notes ? { notes: [`I took “${owner.as}” to be the owner of this account.`, ...p.notes] } : {}) })) : r.parts;
  const { leans: _, how: __, meant: ___, match, twice, guard, ...out } = r;
  if (!talkDoubtsOf()?.tell) for (const k of ['guarded', 'guardedAs', 'signs', 'stands', 'ruled', 'best', 'leaning', 'list', 'own', 'agree', 'alone']) delete out[k];
  if (guard) out.guard = guard; // for the tests and to count what it costs
  const kept = supposedly(r, memory, quietly(book)) ?? frameOf(r, text, quietly(book), memory);
  if (r.readAs) out.match = match; // how sure it was: for scripts/ask-reader
  // The last question got no answer: what the next one leans on is anyone's guess. Not so after "thanks".
  const lost = r.status === 'declined' && !!talkDoubtsOf() && !/^There’s no question/.test(r.parts[0].reason ?? '');
  // The holding that question named: "did I overpay for Microsoft", then "what's my average".
  const [namedOne, two] = lost ? readQuestion(text, quietly(book)).syms : [];
  const keep = (m) => (lost ? { ...(m ?? { v: 1, text: '', answered: false }), ...(namedOne && !two ? { spoken: namedOne.symbol } : {}), lost: true } : m?.lost && r.status !== 'declined' ? { ...m, lost: false } : m);
  return { ...out, question: asked, parts: said.length === 1 ? [{ ...said[0], question: asked }] : said, memory: keep(r.offered ? { ...(kept ?? { v: 1, text: '', answered: false }), missed: true, offered: r.suggestions } : tapped && kept ? { ...kept, missed: false, offered: null } : kept?.offered ? { ...kept, offered: null } : kept) };
}

/**
 * Only a follow-up of a kind that has proved reliable is answered (calc-sure.js).
 * For any other, the whole question it seems to be is offered, one tap away.
 */
function settled(r, text, memory, book) {
  if (!memory && r.how?.via !== 'scene') return r;
  const quiet = quietly(book);
  const offer = (questions, kind) => { const part = { ...declined({ text, corrections: [] }, 'unclear', questions.length ? WHY_OFFERED : LEANS), ...(questions.length ? { suggestions: questions, offered: true } : {}) }; return { status: 'declined', kind, parts: [part], suggestions: questions, offered: questions.length > 0, question: r.question, need: null, memory: null, leans: true }; };
  // Matched to a plain question (reader.js), which may have taken something from the one before.
  // "How much moola do I have in KO" is a question of its own: declined like any other, with what it may mean.
  if (memory && !r.readAs && r.meant?.length && !r.leans && !r.match.leans && !r.match.carried.length) return r;
  if (memory && (r.readAs || r.meant?.length)) return r.readAs && matchStands(text, r.readAs, r.match, memory, quiet) ? { ...r, kind: 'matched' } : offer(r.meant, 'matched');
  if (r.twice) return r;
  if (r.status === 'declined') {
    // What can be made of the follow-up alone isn't what was asked.
    if (!r.leans && (r.need || standsAlone(text, memory, quiet))) return r;
    return { ...r, suggestions: [], parts: r.parts.map(({ suggestions, ...p }) => p) };
  }
  const { answer: sure, kind, questions } = decide(text, r, memory, quiet, (q) => work(q, quiet, null));
  if (sure) return { ...r, kind };
  return offer(questions, kind);
}

const figures = (r) => r.parts.flatMap((p) => p.values ?? []);
/** Whether two answers say the same: the main figure of one is in the other. */
export function sameAnswer(a, b) {
  const [x, y] = [figures(a), figures(b)];
  if (!x.length || !y.length) return a.parts[0]?.headline === b.parts[0]?.headline;
  const has = (list, v) => list.some((w) => w.unit === v.unit && (typeof v.v === 'number' && typeof w.v === 'number' ? Math.abs(Math.abs(w.v) - Math.abs(v.v)) < 0.006 : w.v === v.v));
  return has(y, x[0]) || has(x, y[0]);
}

const TWO_WAYS = 'I can read that in more than one way, so I’d rather check first.';
/**
 * What the rules answered, unless the matcher (reader.js) is sure that something
 * else was asked: then both readings are offered. That it takes a question for one
 * without an answer doesn't count: it cost more right answers than it stopped wrong ones.
 * Not for a question in plain words, a follow-up, or before the matcher is there.
 */
function lookedAtTwice(r, text, book) {
  const limits = doubtsOf();
  if (!limits || r.status === 'declined' || r.readAs || r.leans || r.how) return r;
  // Half an answer, cut out of a question that is read whole after all: "In all, what did I lay out for the QQQM I still hold?"
  const half = r.status === 'partial';
  if (half && !r.parts.every((p) => p.status === 'answered' || ['unknown-words', 'unclear'].includes(p.code) && !p.id && !p.need)) return r;
  const quiet = quietly(book);
  const m = isPlain(text, quiet) ? null : matchQuestion(text, quiet);
  if (!m) return r;
  const ask = (q) => work(q, quiet, null);
  const [best] = m.list;
  const sure = best && !best.no && best.sure >= limits.other;
  if (!sure || (!half && /\bsince yesterday\b/i.test(text))) return r; // since yesterday, or today: nearly the same
  const other = ask(best.question);
  // "My NVDA transactions" are more than its trades, and list those too.
  if (r.parts[0].id === 'activity' && other.parts[0].id === 'trade-list') return r;
  if (sameAnswer(half ? { parts: r.parts.filter((p) => p.status === 'answered') } : r, other)) return r;
  const whole = half && m.status === 'sure' ? matched(m, r, book, [best.question]) : null;
  if (whole) return whole;
  // Only worth asking when the other reading can be worked out.
  if (other.status === 'declined' && !other.need) return r;
  // The rules' reading in plain words; never the question back as it was asked.
  const mine = spelled(plainer(text, r, quiet, ask));
  const known = repeats(mine, text, quiet) ? m.list.slice(0, 12).find((x) => sameAnswer(r, ask(x.question)))?.question ?? null : mine;
  const questions = [...new Set([best.question, known].filter(Boolean))];
  return { status: 'declined', parts: [{ ...declined({ text, corrections: [] }, 'unclear', TWO_WAYS), suggestions: questions, offered: true }], suggestions: questions, offered: true, twice: true, question: r.question, need: null, memory: null, leans: true };
}

/**
 * After a follow-up that was only offered as one whole question, what comes
 * next most likely goes on from that one, so it is what is remembered. The
 * `missed` in it keeps the next follow-up from being answered on a guess: it is
 * offered in full. Null when nothing or several things were offered.
 */
function supposedly(r, memory, quiet) {
  if (!memory || !r.offered || r.suggestions.length !== 1 || r.kind === 'matched' || r.twice) return null;
  const x = work(r.suggestions[0], quiet, null);
  return x.status === 'answered' ? frameOf(x, r.suggestions[0], quiet, memory) : null;
}

/** The question itself, not the answer, when what was worked out isn't what was asked (calc-guard.js): offered, with what else it may be. */
function guarded(r, text, memory, book) {
  const quiet = quietly(book);
  const why = misses(text, r, memory, quiet);
  if (!why) return r;
  const ask = (q) => work(q, quiet, null);
  const good = (q) => { const x = ask(q); return x.status !== 'declined' && !misses(text, { ...x, readAs: q }, memory, quiet); };
  const known = memory ? [] : matchQuestion(text, quiet)?.list?.map((x) => x.question).slice(0, 4) ?? [];
  const own = r.readAs ?? r.how?.text ?? null;
  const better = repaired(own, why);
  if (better && better !== own && good(better)) { const x = work(better, book, null); return { ...r, readAs: r.readAs ? better : r.readAs, parts: x.parts.map((p, i) => ({ ...p, ...(i ? {} : { question: r.question, ...(r.readAs ? { readAs: better } : { restated: better }) }) })) }; }
  // Not the question they typed, said back to them.
  const isNew = (q) => bareText(q.toLowerCase().replace(/,/g, '')) !== bareText(text.toLowerCase().replace(/,/g, ''));
  const list = [...new Set([...known.filter(good), ...(own ? [spelled(own)] : r.parts.length === 1 ? [spelled(plainer(text, r, quiet, ask))] : [])])].filter(isNew).slice(0, 3);
  return { status: 'declined', guard: why, parts: [{ ...declined({ text, corrections: [] }, 'unclear', NOT_IT), ...(list.length ? { suggestions: list, offered: true } : {}) }], suggestions: list, offered: list.length > 0, question: r.question, need: null, memory: null, leans: true };
}
const NOT_IT = 'I’m not sure that what I worked out is what you asked, so I’d rather check first.';

const AND_ASKS = /,?\s+(?:and|but|also|plus)\s+(?=(?:what|whats|what's|when|how|who|which|where|is|are|am|did|do|does|was|were|has|have)\b)/i;
/** "When did I buy Microsoft and what did I pay": an answer to one half is no answer to both. The other half is added, or said to be missing. */
function bothParts(r, text, memory, book) {
  if (memory || r.status === 'declined') return r;
  // "When did I sell Tesla and how much did I get": what the trade came to is in the line about the trade.
  const [t, next] = r.parts;
  if (r.parts.length === 2 && ['trade-dates', 'trades-in', 'last-trade'].includes(t.id) && t.status === 'answered' && (next.status !== 'answered' || ['holding-return', 'got-for', 'trades-in'].includes(next.id)) && /\band (?:for )?(?:what|how much)(?: (?:did|have) i)?(?: (?:pay|paid|spend|spent|get|got|cost|receive))?(?: for (?:it|them|that|those))?\W*$/i.test(text)) return { ...r, status: 'answered', parts: [t] };
  if (r.status !== 'answered') return r;
  // "The last thing I bought, and is it up": that buy, not all there is of it.
  if (r.parts.length === 2 && r.parts[0].id === 'last-trade' && r.parts[1].id !== 'last-buy-return' && /\b(?:and|but)\b(?=.*\b(?:it|that)\b).*\b(?:up|down|ahead|behind|doing|made|make|making|profit|gain|money|green|red)\b/i.test(text)) {
    const x = work(/\b(?:sold|sell|sale)\b/i.test(text) ? 'how much did I make on my last sale' : 'is my last buy up', quietly(book), null);
    if (x.status === 'answered') return { ...r, parts: [r.parts[0], ...x.parts] };
  }
  if (r.parts.length !== 1) return r;
  const halves = plain(text).split(AND_ASKS).map((s) => bareText(s.trim())).filter(Boolean);
  if (halves.length !== 2 || !ASKS.test(halves[0]) || /\b(?:if|between|both)\b/i.test(text)) return r;
  const quiet = quietly(book);
  const [whole] = r.parts;
  const named = readQuestion(halves[0], quiet).syms;
  const sym = named.length === 1 ? named[0].symbol : null;
  // What the first half is about is what the second is about, unless it says otherwise: never everything you hold.
  const [first, second] = halves.map((s) => readQuestion(s, quiet));
  const who = sym ?? (first.syms.length ? first.syms.map((x) => x.symbol).join(' and ') : first.groups.length === 1 ? `my ${first.tokens.find((t) => t.tag === 'GROUP')?.text ?? ''}` : null);
  const one = (s) => { const x = work(s, quiet, null); return x.status === 'answered' && x.parts.length === 1 ? x.parts[0] : null; };
  const own = second.syms.length || second.groups.length || second.has('CASH', 'PORTFOLIO', 'HOLDINGS');
  const whole1 = !who && !own && first.has('PORTFOLIO', 'WORTH') && !first.unknown.length && POINTS.test(halves[1]) ? 'my account' : null;
  if (whole1) { const [x, y] = [one(halves[0]), one(halves[1].replace(POINTS, whole1))]; if (x && y && !(covers(whole, x) && covers(whole, y))) return { ...r, readAs: undefined, parts: covers(y, x) ? [y] : [x, y] }; }
  if (!who && !own && (POINTS.test(halves[1]) || noSubject(second))) { return r; }
  const at = (s) => (sym ? s.replace(/\bare (?:they|those|these)\b/i, `is ${sym}`).replace(/\b(?:they|those|these) are\b/i, `${sym} is`) : s).replace(POINTS, who);
  if (first.has('BUY', 'SELL') && /^(?:and )?(?:what|how much|for how much|at what)\b.*\b(?:pay|paid|spend|cost|get|got|price)\b(?! .*\bnow\b)/i.test(halves[1]) && !own) { const x = one(halves[0]); if (x) return { ...r, readAs: undefined, parts: [x] }; }
  const b0 = own || !who ? one(halves[1]) : POINTS.test(halves[1]) ? one(at(halves[1])) : one(`${halves[1]} for ${who}`) ?? one(`${halves[1]} on ${who}`);
  const [a, b] = [one(halves[0]), b0];
  const covered = (p, s) => (p ? covers(whole, p) || covers(p, whole) : ![...asksFor(s)].length || !misses(s, { status: 'answered', parts: [whole] }, null, quiet));
  if (covered(a, halves[0]) && covered(b, halves[1])) return r;
  const parts = a && b ? [a, b] : [whole, ...[[a, halves[0]], [b, halves[1]]].filter(([p, s]) => !covered(p, s)).map(([p, s]) => p ?? { ...declined({ text: s, corrections: [] }, 'unclear', `I didn’t work out “${s}”. Ask it on its own.`) })];
  return { ...r, readAs: undefined, status: parts.every((p) => p.status === 'answered') ? 'answered' : 'partial', parts };
}

const RANKED = new Set(['extremes', 'movers', 'movers-today', 'ranked', 'who-pays-most', 'payers', 'what-moved', 'top-yield', 'cost-rank', 'nth-biggest']);
/** Says what an answer isn't: a trade, a choice made, or a stock when it's a fund. */
function saysSo(r, text, book) {
  if (r.status === 'declined' || !r.parts.length) return r;
  const kind = wants(text);
  let [p, ...rest] = r.parts;
  // "Better today or yesterday?" has no yes or no.
  if (p.id === 'compare-periods' && /\bor\b/i.test(text)) p = { ...p, headline: p.headline.replace(/^(?:Yes|No)\. /, '') };
  if (p.status === 'answered' && /\b(?:which|what|best|worst|biggest|largest|smallest|top)\b[^?]*\b(?:stock|company|companies)\b/i.test(text) && !/\bindividual\b/i.test(text) && RANKED.has(p.id) && (p.id !== 'payers' || /\bthe (?:most|least)\b/.test(p.headline))) {
    const sym = p.values?.[0]?.label?.split(' ')[0];
    if (sym && book.held(sym)?.kind === 'etf' && !/\bfunds?\b|\bETF\b|individual stock/i.test(p.headline)) {
      const other = work(plain(text).replace(/\b(?:individual )?(?:of my companies|stock|company)\b/i, 'individual stock'), quietly(book), null);
      const [o] = other.parts;
      const named = other.status === 'answered' && o.values?.[0]?.label?.split(' ')[0];
      const more = named && named !== sym && book.held(named)?.kind === 'stock' ? o : null;
      p = { ...p, ...(more ? { values: [...p.values, ...more.values] } : {}), headline: `${p.headline} ${sym} is a fund.${more ? ` Of your individual stocks: ${more.headline}` : ''}` };
    }
  }
  if (kind === 'order' && !isMeant(text)) p = { ...p, notes: ['I can’t trade for you: this is what it would come to.', ...(p.notes ?? [])] };
  else if (kind && p.status === 'answered') p = { ...p, headline: `${SAYS[kind]}${p.headline}` };
  return { ...r, parts: [p, ...rest] };
}

/** "March?", "and in May?", in a conversation: the month, and not the verb. */
function monthOnly(text, now) {
  const m = String(text).match(/^(\W*(?:(?:what|how) about |and |so |just |for |in |during )*)(march|may)\W*$/i);
  if (!m) return text;
  const at = new Date(now);
  return `${m[1]}${m[2]} ${at.getFullYear() - (at.getMonth() < (/march/i.test(m[2]) ? 2 : 4) ? 1 : 0)}`;
}

const has = (xs) => !!xs?.length;
const ALSO = 'I took this as a question of its own.';
const NO_QUESTION = 'There’s no question about your account in that. Ask me about your balance, a holding, dividends or trades.';
/** Answers about one holding that need nothing else from the question before, and those that a period or a "what if" in it would change. */
const OF_IT = new Set(['yield', 'break-even', 'dividend-next', 'dividend-status', 'earnings-for', 'last-trade', 'trades-in', 'trade-dates', 'last-payout', 'price-high-low']);
const OF_IT_NOW = new Set(['holding-return', 'holding', 'today', 'share-price', 'price-extreme', 'to-weight', 'got-for', 'size-against', 'holding-goal', 'payout', 'gain-share', 'what-if-move', 'what-if-sell', 'what-if-buy']);
const TRADES = new Set(['last-trade', 'trades-in', 'trade-list', 'trade-dates', 'buys-ranked', 'got-for', 'sold-worth', 'sale-gain', 'extremes-trade', 'last-buy-gain']);
/** "How much of it do I have", "what drove it?": put in full with what the last answer named (calc-altered.js), when the rules then read it exactly. */
function putInFull(text, memory, quiet) {
  const to = pointed(text, memory, quiet);
  if (!to || text.trim().split(/\s+/).length > 12) return null;
  const traded = TRADES.has(memory.intent);
  // "Am I up on it", after a buy: on that buy.
  const gains = /\b(?:up|down|gain(?:ed|s)?|profit|made|make|lost|losing|loss|green|red|ahead|behind|doing)\b/i.test(text);
  const lot = traded && gains && to.by === 'holding' && /\b(?:buy|bought|trade|purchase)\b/i.test(memory.text) && !/\b(?:sell|sold|sale)\b/i.test(memory.text);
  let q = to.q; let r = work(q, quiet, null);
  if (r.status !== 'answered') return null;
  const id = r.parts[0].id;
  if (r.parts.length !== 1) return null;
  if (id === 'yield' && /\b(?:month|monthly|often|quarter|quarterly)\b/i.test(text)) return null;
  if (to.by === 'day' || to.by === 'lot' || to.by === 'versus') return { q, r };
  if (lot && (id === 'holding-return' || id === 'doing')) { q = `is my last ${to.of} buy up`; r = work(q, quiet, null); return r.status === 'answered' ? { q, r } : null; }
  if (traded && id !== 'share-price' && !OF_IT.has(id)) return null;
  const free = !memory.whatIf && !memory.period;
  if (!OF_IT.has(id) && !(free && OF_IT_NOW.has(id))) return null;
  if (id === 'holding' && ['ex-date', 'last-payout', 'dividend-next', 'dividend-status', 'payout'].includes(memory.intent)) return null; // "how much is that one": the payment
  return { q, r };
}
/** What the rules make of a follow-up that changes one thing in the question just answered. The matcher has no say in these. */
const UNIT_BEFORE = /\b(?:month|week|year|quarter|day) before (?:that|it)\b/i;
const EDITS = /^\W*(?:now |ok |okay |and |so |actually )*(?:swap|switch|change|replace)\b/i;
const COMPARES = /\b(?:better|worse|more|less|bigger|smaller|vs|versus|than|compare[ds]?|together|between)\b/i;
const ONE_CHANGE = new Set(['swap', 'time', 'number', 'figure', 'more', 'last']);
const TENS = { ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
/** "Fifteen", after "ten thousand": thousands, most likely. Not to be answered as $15. */
function scaleOff(text, past, book) {
  const now = slotsOf(text, book).slots.filter((s) => s.kind === 'NUM');
  const old = slotsOf(past ?? '', book).slots.filter((s) => s.name === 'USD');
  const word = text.toLowerCase().match(/^\W*(?:and |or |what about |make it )*(ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)\W*$/);
  const n = word ? TENS[word[1]] : now.length === 1 && now[0].name === 'N' ? now[0].value : null;
  return n && old.length === 1 && old[0].value >= 1000 && n * 50 <= old[0].value ? { n, old: old[0] } : null;
}
function altered(after, last, text, memory, book) {
  if (memory.lost || memory.missed || memory.gap || memory.answered === false) return null;
  const quiet = quietly(book);
  if (scaleOff(text, memory.text, quiet)) return null;
  const q = changed(text, memory.text, quiet);
  if (REACTION.test(text)) return { status: 'declined', parts: [declined({ text, corrections: [] }, 'unclear', NO_QUESTION)], suggestions: [], question: text, need: null, memory, leans: true, kind: 'reaction' };
  const to = putInFull(text, memory, quiet);
  if (to) { const r = last({ ...to.r, parts: to.r.parts.map((p) => ({ ...p, restated: to.q })) }, null); if (r.status === 'answered' && !r.guard) return { ...r, readAs: spelled(to.q), kind: 'pointed' }; }
  const x = after();
  // "Am I beating SPY this month, "and this year": not whether any is held.
  if (x.status === 'answered' && /^You don’t hold any/.test(x.parts[0].headline ?? '') && !readQuestion(text, quiet).syms.length) return null;
  if (x.status === 'answered' && (ONE_CHANGE.has(x.kind) || UNIT_BEFORE.test(text) || (q && sameAnswer(x, work(q, quiet, null))))) return x;
  if (!q || (EDITS.test(text) && !COMPARES.test(memory.text))) return null; // offered instead (inTalk)
  const y = work(q, quiet, null);
  const r = y.status === 'answered' ? last({ ...y, parts: y.parts.map((p) => ({ ...p, restated: q })) }, null) : null;
  return r?.status === 'answered' && !r.guard ? { ...r, kind: 'change' } : null;
}
/** Words no question of its own starts with, when it is short: "and last week", "in dividends", "or Nvidia, how many", "minus 7000". */
const MIDWAY = /^[\s"'.]*(?:net of|excluding|excl|ex|counting|including|incl|not counting|leaving out|after|before)\b|^[\s"'.]*(?:(?:wow|ok|okay|oh|no|yes|yeah|so|hmm|sorry)\W+)*(?:and|or|in|by|with|without|minus|plus|now|just|only|since|of|half of|more than|less than|same|i mean|what about|how about|everything except|instead)\b/i;
/** Words of a question about a holding that is left out; and those that say it is about everything. */
const ELIDED = /\b(?:buy|bought|buying|sell|sold|avg|average|cost|paid|pays?|divs?|dividends?|earnings|reports?|shares?|break ?even|gain|yield|since when|hold(?:ing)? it|own it)\b/i;
const IN_ALL = /\b(?:total|overall|altogether|all|everything|account|portfolio|holdings?|positions?|stocks?|etfs?|funds?|crypto|cash|deposits?|deposited|interest|market|last|biggest|largest|best|worst|which|who|any(?:thing)?|something|a (?:day|week|month|year)|per (?:day|week|month|year)|monthly|yearly|next|did i get in)\b/i;
const POINTERS = /\b(?:it|its|that|those|them|these|they|then)\b/i;
const BARE_DAY = /^\W*(?:and |ok |so )*(?:today|now|yesterday|currently)\W*$/i;
const PART = /^\W*(?:(?:ugh|ok|okay|oh|hm+)\W+)*(?:and|or|plus|also|anything|everything|any|only|just|without|besides|but|nothing)\b/i;
/** 1 for the best, the highest, the most; -1 for the worst, the lowest, the least; 0 for neither, or both. */
const sideOf = (text) => { const up = /\b(?:best|highest|top|biggest|winners?|gained the most)\b/i.test(text ?? ''); const down = /\b(?:worst|lowest|smallest|losers?|lost me the most|least)\b/i.test(text ?? ''); return up === down ? 0 : up ? 1 : -1; };
/** Whether a plain question is the one that was asked, word for word but for capitals, stops and names. */
function repeats(q, text, book) {
  const of = (t) => { const x = slotsOf(t.replace(/[’‘]/g, "'"), book); return `${x.text.replace(/[^a-z0-9{}%$ ]+/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase()} | ${x.slots.map((s) => s.value).join(' ')}`; };
  return of(q) === of(text);
}
/** A button that only asks the same again is no help. Where the rules can answer that question by itself it is answered, with what else it may be as buttons. */
function unrepeated(r, text, asked, book, alone) {
  if (r.status !== 'declined' || !r.suggestions?.length) return r;
  const quiet = quietly(book);
  const list = r.suggestions.filter((q) => !repeats(q, text, quiet) && !repeats(q, asked, quiet));
  if (list.length === r.suggestions.length) return r;
  const x = alone(list.length > 0);
  if (x?.status === 'answered') return list.length ? { ...x, suggestions: list, parts: x.parts.map((p, i) => (i ? p : { ...p, notes: [...(p.notes ?? []), ALSO] })) } : x;
  return { ...r, suggestions: list, ...(r.offered ? { offered: list.length > 0 } : {}), parts: r.parts.map((p) => { if (!p.suggestions) return p; const { suggestions, offered, ...rest } = p; return list.length ? { ...p, suggestions: list } : { ...rest, ...(rest.reason === WHY_OFFERED ? { reason: LEANS } : {}) }; }) };
}
/** What tells a question of its own from one that goes on from the last. */
function ownSigns({ text, m, best, agrees, other, alone, own, says, after, unsure, echo }) {
  const odds = (p) => Math.log(Math.max(p, 0.005) / Math.max(1 - p, 0.005));
  const has = (kind) => (m?.read?.slots?.some((s) => s.kind === kind) ? 1 : 0);
  const said = m?.said ?? 9; const is = (x) => (x ? 1 : 0);
  const like = !!alone && says(alone.question);
  return [1, is(agrees), agrees ? odds(best.sure) : 0, best && !agrees ? odds(best.sure) : 0, other ? odds(other.sure) : -5, is(like), like ? odds(alone.sure) : 0, is(own.readAs), Math.min(said, 12) / 10, is(said <= 1), is(said <= 3),
    is(m?.goesBack), is(m?.leans && !m.goesBack), is(best?.periodOpen), is(after > 0), is(after < 0), is(unsure), has('SYM'), has('TIME'), has('GROUP'), is(echo), is(!best),
    is(/\b(?:i|im|ive|i'm|i've|my|mine|me)\b/i.test(text)), is(/\b(?:what|whats|how|hows|which|when|where|who|did|do|does|is|am|was|were|are|have|has|show|list|if)\b/i.test(text)),
    is(/^\W*(?:and|or|but|so|then|now|just|only|in|on|by|for|from|without|minus|with|the|of|not|ok|wow)\b/i.test(text)), is(said === 0), is(best && alone && best.id === alone.id), agrees && said <= 4 ? odds(best.sure) : 0, odds(m?.none ?? 0.5)];
}
const sureOf = (weights, x) => 1 / (1 + Math.exp(-(weights ?? []).reduce((sum, w, i) => sum + w * x[i], 0)));

/**
 * A question in a conversation: does it go on from the last one, or stand by
 * itself? own: what it gets when asked alone. after: what it gets as a follow-up.
 * last: the last look at an answer.
 * The matcher (reader.js), which read many conversations, says which is meant and
 * how sure it is. A whole question about something else is answered as if it was
 * the first; what it could be as a follow-up is then a button.
 */
function inTalk(own, after, last, text, memory, book) {
  const quiet = quietly(book);
  const ask = (q) => work(q, quiet, null);
  const limits = talkDoubtsOf();
  const m = matchQuestion(text, quiet, memory);
  const [best] = m?.list ?? [];
  const says = best ? ask(best.question) : null;
  const main = (r) => { const [v] = figures(r); return v ? `${v.unit} ${typeof v.v === 'number' ? Math.abs(v.v).toFixed(2) : v.v}` : r.parts[0].headline; };
  // By the very figure asked for, and not only one somewhere in a list.
  const agrees = (r) => !!says && r.status !== 'declined' && says.status !== 'declined' && main(r) === main(says);
  // "Thanks", "go on": the last answer again is seldom what those are after, so it takes more to give it.
  const echo = !!says && says.status !== 'declined' && says.parts[0].id === memory.intent && has(memory.values) && main(says) === main({ parts: [{ values: memory.values }] });
  // "Swap KO for SCHD in that", about dividends from KO: the question with another holding, and no trade. The rules would sell KO.
  const [from] = readQuestion(text, quiet).syms;
  const edits = !!from && EDITS.test(text) && readQuestion(memory.text, quiet).syms.some((s) => s.symbol === from.symbol);
  // "From Tesla only" after money from sales.
  const drops = /\b(?:sales|sold|sell|selling)\b/i.test(memory.text) && /\bdividends\b/i.test(after.parts[0].restated ?? '') && !/\b(?:div|yield|pa(?:y|id))/i.test(text);
  // "How far is it from 80k", after a question about Bitcoin, isn't about the account.
  const holding = (memory.lost ? memory.spoken : null) ?? memory.sym ?? (memory.syms?.length === 1 ? memory.syms[0] : null);
  const named = (q) => readQuestion(q, quiet).syms.length > 0;
  const about = !!holding && (/\b(?:it|its)\b/i.test(text) || POSITION.test(text)) && !/\b(?:is it|does it|was it) (?:possible|true|normal|good|bad|safe|ok|time|too)\b/i.test(text) && !readQuestion(text, quiet).syms.length;
  const astray = about && !!best && !named(best.question);
  const unsure = !!(memory.lost || memory.missed || memory.gap);
  // "Last month" after "my worst holding this month" is about the worst one, whatever the matcher picks.
  const flips = !!best && !sideOf(text) && !!sideOf(memory.text) && !!sideOf(best.question) && sideOf(memory.text) !== sideOf(best.question);
  const sure = !edits && !flips && !astray && !(memory.lost || memory.missed || memory.gap ? !!m?.goesBack && POINTERS.test(text) && (m?.said ?? 9) <= 9 && !readQuestion(text, quiet).syms.length : false) && !(unsure && best?.carried.length) && best && !best.no && best.sure >= (echo ? Math.max(limits.sure, 0.98) : limits.sure);
  // "How many did I buy this year", after Coca-Cola: of it, or in all? Both are offered; leaving the holding out in silence is the one thing not to do.
  const said = m?.said ?? 9;
  const short = !!holding && said <= 7 && ELIDED.test(text) && !IN_ALL.test(text) && !readQuestion(text, quiet).syms.length && !readQuestion(text, quiet).groups.length;
  const ofIt = short ? ((m?.list ?? []).slice(0, 6).map((x) => x.question).concat([`${bareText(text)} for ${holding}`, `${bareText(text)} ${holding}`])).find((q) => readQuestion(q, quiet).syms.some((s) => s.symbol === holding) && ask(q).status === 'answered') : null;
  const drops1 = !!ofIt && !(best?.sure >= limits.sure && named(best.question));
  // After a question without an answer, "it" and "that" are of nobody knows what.
  const adrift = unsure && !!m?.goesBack && POINTERS.test(text) && said <= 9 && !readQuestion(text, quiet).syms.length;
  // "What did I buy after", "total since": since when is in the question before.
  // "Median?", after returns or after values.
  const dangling = (/^\W*(?:and )?(?:the )?(?:median|mean|average|avg|total|sum)\W*$/i.test(text) && !best?.carried.length) || /\b(?:since|after|afterwards|before)\W*$/i.test(text) && !best?.carried.includes('TIME');
  const whole = own.status === 'answered' && !edits && !(about && said < 12) && !drops1 && !adrift && !dangling;
  // "And how much I took out", "anything green at all?", "everything but Nvidia?", after a question about a period: of that one, or in all?
  const when = PART.test(text) && said <= 8 && !readQuestion(text, quiet).time && !/\b(?:today|now|ever|overall|total)\b/i.test(text) ? slotsOf(memory.text ?? '', quiet).slots.find((s) => s.kind === 'TIME')?.fill ?? null : null;
  const timed = when ? (m?.list ?? []).slice(0, 5).filter((x) => x.carried.includes('TIME')).map((x) => x.question).concat([`${bareText(text)} ${when}`]) : [];
  const then = timed.find((q) => { const x = ask(q); return x.status === 'answered' && own.status === 'answered' && !sameAnswer(own, x); }) ?? null;
  const off = scaleOff(text, memory.text, quiet);
  // "List them with weights": them, and not everything.
  // "In that time", "was yesterday better", "only VOO": a word the reading leaves unused says that something else was asked.
  const back = THAT_TIME.test(text);
  const timed1 = (r) => /\b(?:19|20)\d\d\b/.test(r.parts[0].restated ?? '') || !!readQuestion(r.parts[0].restated ?? '', quiet).time;
  const yesterday = /\byesterday\b/i.test(text);
  const tells = (r) => !yesterday || /yesterday|\bDec 15\b/i.test(r.parts[0].headline ?? '') || !/\btoday\b/i.test(r.parts[0].headline ?? '');
  const alone1 = /\b(?:only|just)\b/i.test(text) && !!memory.whatIf;
  const crowd = !!best && !best.carried.length && ((/\b(?:them|those|these)\b/i.test(text) && said <= 6) || /\b(?:of|from|out of|with) that\b/i.test(text));
  // "How many were down?", after a question about yesterday, isn't about now.
  const past = !!memory.period && /\bwere\b/i.test(text) && !readQuestion(text, quiet).time;
  const kept = back || past || alone1 || !tells(own) || !!then || !!off || edits || drops1 || adrift || dangling || (about && !named(best?.question ?? '')) || (!!best?.carried.length && best.sure >= 0.5);
  const other = (m?.list ?? []).find((x) => x.carried.length && !sameAnswer(own, ask(x.question)));
  // Does it stand by itself? Weighed from all of this, by weights learned from conversations (scripts/ask-reader/talk.mjs).
  // A bare name, a word that points back, a start in the middle: never by itself, whatever the matcher makes of it.
  // "Which one", "the ones in profit" and "in there" don't point back; "those" and "it" do, unless the question names it first.
  const leaning = !!m && (m.said === 0 || BARE_DAY.test(text) || (!!(memory.lost || memory.missed || memory.gap) && m.said <= 2) || /\bthis (?:money|one|amount)\b/i.test(text) || (m.said <= 5 && MIDWAY.test(text)) || (m.said <= 6 && m.goesBack && /\b(?:it|its|that|those|them|these|they|em)\b|\b(?:too|also|as well|then|though)\W*$/i.test(text)));
  const signs = whole && !leaning && ownSigns({ text, m, best, agrees: agrees(own), other, alone: matchQuestion(text, quiet)?.list?.[0], own, says: (q) => { const x = ask(q); return x.status !== 'declined' && main(x) === main(own); }, after: after.status !== 'answered' ? 0 : sameAnswer(own, after) ? 1 : -1, unsure, echo });
  const stands = signs ? sureOf(limits.own, signs) : 0;
  const tell = (r) => (limits.tell ? { ...r, signs, stands, ruled: after, best, leaning, list: (m?.list ?? []).slice(0, 4), own, agree: !!best && agrees(after), alone: signs ? !!signs[5] : null } : r);
  const wary = (x) => (unsure ? x + (1 - x) * (limits.wary ?? 0) : x); // surer still after a question without an answer
  if (whole && !then && !past && !(crowd && /\bthat\b/i.test(text)) && !back && !alone1 && tells(own) && stands >= wary(limits.stands)) {
    const x = other && other.sure >= limits.other ? ask(other.question) : null;
    return tell(x && x.status !== 'declined' ? { ...own, kind: 'own', parts: own.parts.map((p, i) => (i ? p : { ...p, notes: [...(p.notes ?? []), ALSO] })), suggestions: [other.question] } : { ...own, kind: 'own' });
  }
  // After a question without an answer: read as one of its own by the rules and by the matcher alike.
  if (unsure && after.status === 'answered' && after.kind === 'own' && agrees(after) && best.sure >= 0.8 && !best.carried.length && !kept && !leaning) return tell({ ...own, kind: 'own' });
  // "Where did it go?", after what there was on one day: how it changed since, not on that day.
  const onDay = !!best && best.carried.includes('TIME') && /\bchange on (?:the \d|[A-Z][a-z]{2})/.test(best.question);
  const same = whole && agrees(own) && !(best.sure >= limits.sure); // what was just found not to stand by itself
  if (after.status === 'answered' && agrees(after) && best.sure >= 0.7 && !(/\bbefore (?:that|it)\b/i.test(text) && !UNIT_BEFORE.test(text)) && !edits && !drops && !unsure && !off && tells(after) && (!back || timed1(after)) && !(same && sameAnswer(own, after))) return tell(after);
  if (sure && !same && !dangling && !off && !crowd && !(past && !best.carried.length) && !alone1 && !onDay && (!back || best.carried.includes('TIME') || /\b20\d\d\b/.test(best.question)) && !(then && !best.carried.length) && best.sure >= wary(limits.sure)) {
    const known = matched(m, own, book, [best.question]);
    if (known) {
      const r = last(known, memory);
      if (!r.guard) return tell({ ...r, kind: 'matched' });
      // The guard compares words with the answer, which the rules' own reading needs. This one was read whole.
      if (best.sure >= limits.sure + (1 - limits.sure) * (limits.guarded ?? 0.5)) return tell({ ...saysSo(withLimit(known, text), text, book), kind: 'matched', guarded: r.guard });
      return tell({ ...r, guardedAs: r.guard });
    }
  }
  // What it asks by itself, in plain words and not in its own again.
  const mine = () => { const q = spelled(plainer(text, own, quiet, ask)); return repeats(q, text, quiet) ? [...(m?.list ?? []), ...(matchQuestion(text, quiet)?.list ?? [])].find((x) => sameAnswer(own, ask(x.question)))?.question ?? null : q; };
  const buttons = (first) => {
    const list = [];
    const put = (q) => { if (!q || list.length > 2) return; const x = ask(q); if ((x.status !== 'declined' || x.need) && !list.some((y) => sameAnswer(ask(y), x))) list.push(q); };
    // What a pointing word stands for, put in full, before anything else.
    const full = pointed(text, unsure && holding ? { text: memory.text || holding, answered: true, sym: holding } : memory, quiet)?.q; if (full) put(spelled(full));
    if (best?.sure >= 0.5 && !echo && !edits) put(best.question); first.forEach(put); (m?.list ?? []).slice(0, 4).forEach((x) => { if (!echo || x !== best) put(x.question); }); (after.suggestions ?? []).forEach(put); (own.suggestions ?? []).forEach(put); if (echo) put(best.question); if (whole && leaning) put(mine());
    for (let i = list.length; i--;) if (repeats(list[i], text, quiet)) list.splice(i, 1);
    return list;
  };
  // A question of its own is declined with its own reason, too: "how much moola do I have in KO".
  if (own.status === 'declined' && (own.suggestions?.length || !['unclear', 'unknown-words'].includes(own.parts[0].code)) && !leaning && !best?.carried.length) return tell(own);
  const list = buttons([then, off ? String(memory.text).replace(off.old.fill, `$${(off.n * 1000).toLocaleString('en-US')}`) : null, edits ? changed(text, memory.text, quiet) : null, drops1 ? ofIt : null, after.status !== 'declined' ? after.parts[0].restated ?? null : null, whole && !leaning ? mine() : null].filter(Boolean));
  if (!list.length) return after.status === 'declined' ? tell(after) : { ...after, status: 'declined', parts: [declined({ text, corrections: [] }, 'unclear', LEANS)], suggestions: [], memory: null };
  return tell({ status: 'declined', kind: 'talk', ...(kept ? { both: true } : {}), parts: [{ ...declined({ text, corrections: [] }, 'unclear', WHY_OFFERED), suggestions: list, offered: true }], suggestions: list, offered: true, question: own.question, need: null, memory: null, leans: true });
}

/** The book without counting what is looked at: remembering a question isn't answering it. */
const quietly = (book) => book.quiet ?? book.uncounted ?? book;

/** Asks what to do, or how. "What Microsoft should pay me" and "where do I break even" don't. */
const ADVICE = /^\W*(?:so |and |but |ok )*should\b|\bshould (?:i|we|he|she|my|you)\b|\bhow (?:do|does|can|could|to|would)\b|\b(?:recommend|advise|advice|suggest)\b|\bworth (?:it|buying|selling|holding|keeping|adding)\b|\bwhere (?:do|can) i (?:find|see|go|click|change|set|turn|get|buy|sell)\b/i;

const SUBJECT = new Set(['SYM', 'GROUP', 'TIME', 'THAN', 'SHARES', 'HOLDINGS', 'PORTFOLIO', 'ALL', 'FILL', 'CASH']);
/** "Coke stock, what did I pay for it?" cut in two, with only the "Coke stock" answered: that is no answer. */
const subjectOnly = (r, book) => r.status === 'partial' && r.parts.every((p) => p.status !== 'answered' || (!ASKS.test(p.question ?? '') && readQuestion(p.question ?? '', book).tokens.every((t) => SUBJECT.has(t.tag))));

function answer(asked, book, memory) {
  const question = withoutChat(asked) ?? asked;
  const back = (x) => (question === asked ? x : { ...x, question: asked, parts: x.parts.length === 1 ? [{ ...x.parts[0], question: asked }] : x.parts });
  // One subject set off by a comma, and one question about it.
  const quiet = quietly(book);
  // "With sales, dividends and interest" of a sentence that is read whole is no second question.
  for (const t of (readQuestion(plain(question), quiet).ask ? null : joined(plain(question), (x) => readQuestion(x, quiet))) ?? []) {
    const x = work(t, quiet, null);
    if (x.status === 'answered' && x.parts.length === 1) { const real = work(t, book, null); return { ...real, question: asked, parts: real.parts.map((p) => ({ ...p, question: asked })) }; }
  }
  return back(answerAs(question, book, memory));
}

function answerAs(question, book, memory) {
  let r = work(question, book, memory);
  if (r.status === 'answered') return r;
  if (subjectOnly(r, quietly(book))) r = { ...r, status: 'declined', memory: null, parts: r.parts.filter((p) => p.status !== 'answered') };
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
  // "Market value of Realty Income.", "p&l by ticker today": no verb, but all there is to ask.
  const short = memory || /\b(?:types?|class(?:es)?|groups?|categor(?:y|ies))\b/i.test(question) ? null : terse(plain(question), (t) => readQuestion(t, quietly(book)));
  const plainly = short && work(short, book, null);
  if (plainly?.status === 'answered') return { ...plainly, question, parts: plainly.parts.map((p, i) => (i ? p : { ...p, question })) };
  // Declined for its wording, not for what it asks: never advice, how-to or what isn't in the data.
  // "How much is it up today", with nothing before: which holding is not for the matcher to guess either.
  const which = !memory?.text && /\b(?:it|its)\b/i.test(question) && r.parts.some((p) => /^I’m not sure which holding you mean/.test(p.reason ?? ''));
  const match = !which && r.parts.every((p) => p.open || (p.code === 'advice' && !ADVICE.test(question)) || (p.code === 'unclear' && !p.id && !p.need)) && !(memory && talkDoubtsOf()) ? matchQuestion(question, book, memory) : null; // in a conversation: inTalk()
  const quiet = quietly(book);
  const ask = (q) => work(q, quiet, null);
  const meant = match && match.status !== 'none' ? match.list.map((x) => x.question).filter((q) => { const x = ask(q); return x.status === 'answered' || !!x.need; }).slice(0, 3) : [];
  const cut = match?.status !== 'sure' ? withoutUnknown(question, r, book, memory, ask) : null;
  if (cut) return cut;
  const known = match?.status === 'sure' ? matched(match, r, book, meant) : null;
  if (known) return known;
  const parts = r.parts.map(({ open, ...p }) => {
    if (p.status !== 'declined') return p;
    if (meant.length) return { ...p, suggestions: meant };
    const list = suggestionsFor(p, plain(p.question), quiet, ask, again?.status === 'answered' && r.parts.length === 1 ? aside.text : null);
    return list.length ? { ...p, suggestions: list } : p;
  });
  return { ...r, parts, meant, match: match?.list[0], suggestions: [...new Set(parts.flatMap((p) => p.suggestions ?? []))].slice(0, 3) };
}

/** The answer to the plain question a wording was matched to (reader.js), or null when the rules can't read that either. */
function matched(match, r, book, meant = []) {
  const readAs = match.list[0].question;
  const known = work(readAs, book, null);
  // Answered, or declined for a reason of its own: a page to read first, a day before the first one saved.
  if (known.status === 'declined' && known.parts.some((p) => p.code === 'unknown-words' || (p.code === 'unclear' && !p.id))) return null;
  const flat = /\bat 0% a year\b/.test(readAs) ? ['You gave no yearly rate, so this counts on no growth at all.'] : [];
  return { ...known, question: r.question, readAs, meant, match: match.list[0], parts: known.parts.map((p, i) => (i ? p : { ...p, question: known.parts.length > 1 ? p.question : r.question, readAs, ...(p.status === 'answered' ? { notes: [...flat, ...p.notes] } : { reason: `I read this as: “${readAs}” ${p.reason}` }) })) };
}

/**
 * Words nobody knows, in a question that is clear without them: "my money in
 * that bitcoin nonsense". Only when the words are ones that never mean anything
 * (calc-suggest.js): any other could be the very thing that is asked. In a try on
 * 3,000 wordings, leaving out whatever wasn't known was wrong as often as right,
 * also where the matcher agreed.
 */
function withoutUnknown(question, r, book, memory, ask) {
  if (memory || r.status !== 'declined' || r.parts.length !== 1 || r.parts[0].code !== 'unknown-words') return null;
  const text = plain(question);
  const q = readQuestion(text, book);
  const words = [...new Set(q.unknown)];
  if (!idle(words) || q.has('NOT', 'EXCEPT', 'SHOULD', 'HOWTO', 'TAX', 'NEWS', 'WHY')) return null;
  const known = q.tokens.filter((t) => t.tag !== 'UNKNOWN' && t.tag !== 'FILL');
  const short = known.length ? cutOut(text, words) : null;
  if (!short) return null;
  const x = ask(short);
  if (x.status !== 'answered' || x.parts.length > 1) return null;
  const real = work(short, book, null);
  if (real.status !== 'answered') return null;
  const note = leftOut(words);
  return { ...real, question: r.question, leftWords: words, parts: real.parts.map((p, i) => (i ? p : { ...p, question: r.question, leftOut: words, notes: [note, ...p.notes] })) };
}

/** An answer to a follow-up put in one whole question: says what came from the question before. */
function carriedOn(r, asked, text, used) {
  const said = used.join(', ');
  const parts = r.parts.map((p) => ({ ...p, question: r.parts.length > 1 ? p.question : asked, restated: r.parts.length > 1 ? p.question : text, ...(said ? { carried: said, ...(p.reading ? { reading: `${p.reading} (from your last question: ${said})` } : {}) } : {}) }));
  return { ...r, question: asked, parts, restated: text, leans: true, memory: r.memory };
}

/** Whether a rewritten follow-up still has the period and the what-if of the question before, or says otherwise itself. */
function keepsAll(again, text, memory, book) {
  const [q, own] = [readQuestion(again, book), readQuestion(text, book)];
  if (memory?.whatIf && !/\bif\b/i.test(again) && !(q.nums.length && q.nums.length === memory.amounts?.length)) return false;
  if (!memory?.period) return true;
  return !!q.time || own.has('SINCEBUY', 'TOTAL', 'LAST', 'FIRST') || !q.has('GAIN', 'LOSS', 'CHANGE', 'BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS', ...FLOWS);
}

/** A follow-up, or a question after a sentence that sets the scene, asked in full. Null when it stands by itself. */
function leaning(text, asked, book, memory) {
  const works = (t) => work(t, quietly(book), null).status === 'answered';
  const sum = memory && onLast(bareText(text).toLowerCase().replace(LEAD, '').replace(/,? (?:then|please|now|though)$/, ''), memory);
  if (sum) return { status: 'answered', parts: [{ status: 'answered', id: 'on-last', notes: [], source: null, ...sum, question: asked, corrections: [] }], question: asked, need: null, leans: true, how: { via: 'last' }, memory: { sym: memory.sym ?? null, syms: null, group: memory.group ?? null, text: memory.text } };
  // "How much cash is left" is "how much cash do I have" in plain words, but not after a what-if.
  const kept = memory?.whatIf && /\bleft\b/i.test(asked) && !/\bleft\b/i.test(text) ? `${text} left` : text;
  const scene = sceneOf(text, quietly(book));
  const found = scene ? follow(scene.question, scene.frame, quietly(book), works) : memory ? follow(kept, memory, quietly(book), works) : null;
  if (!found || (scene && !scene.leans && (found.why || answerOne(text, quietly(book), memory).status === 'answered'))) return null;
  if (found.text) {
    const r = work(found.text, book, null);
    if (r.status !== 'declined' || r.need || r.parts.some((p) => p.id)) return { ...carriedOn(r, asked, found.text, found.used), how: { via: scene ? 'scene' : 'frame', shape: found.shape, text: found.text, clear: !!scene?.leans } };
  }
  return { status: 'declined', parts: [declined({ text: asked, corrections: [] }, 'unclear', found.why ?? LEANS, { open: true })], question: asked, need: null, memory: null, leans: true, ...(found.text ? { restated: found.text } : {}) };
}

function work(question, book, memory) {
  const asked = String(question ?? '').trim();
  // "What did I last pay", about the holding in the last answer. In plain() it becomes any last purchase.
  const said = plain(memory?.sym && /^\W*(?:and )?(?:what|how much) did i last pay\W*$/i.test(asked) ? `${bareText(asked)} for ${memory.sym}` : asked);
  const text = shorthand(said, book) ?? supposed(said, book);
  const older = memory?.answered === false ? null : sinceThat(text, memory, book) ?? sameAbout(text, memory?.text, book) ?? partOf(text, memory?.text, book) ?? moreOf(text, memory, book);
  // The older ways of following on put the follow-up into the text of the question
  // before. They come first where they keep its period and its what-if.
  const again = older && keepsAll(older, text, memory, book) && !follow(text, memory, quietly(book))?.sure ? older : null;
  const lean = again && answerOne(again, quietly(book), memory).status === 'answered' ? null : leaning(text, asked, book, memory);
  if (lean) return lean;
  const whole = few(text, book, memory) ?? twoPeriods(text, book, memory);
  const one = whole ? [whole] : split(text, answerOne(again ?? text, book, memory), book, memory);
  const all = one.length === 1 && one[0].status === 'answered' && !one[0].whole && !whole && !again ? listed(text, book, memory) : null;
  // "VOO price, shares and cost", answered with only the cost: each of them instead.
  const listedOrOne = (all?.length > 1 && all.some((p) => p.status === 'answered' && !covers(one[0], p)) && all) || (one.every((p) => p.status !== 'answered' && !p.need && p.code !== 'advice' && !p.covered) && listed(text, book, memory)) || one;
  const shown = orSuppose(listedOrOne, text, book, memory, readQuestion);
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
    ...(again ? { leans: true, how: { via: 'older', text: again } } : {}),
    memory: ok.length ? { sym: about?.sym ?? null, syms: about?.sym || about?.group ? null : last.find((p) => p.memory?.syms)?.memory.syms ?? null, group: about?.group ?? null, text: ok.at(-1).memory?.text ?? null } : null,
  };
}
