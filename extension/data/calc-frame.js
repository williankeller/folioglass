// What a conversation with Ask's calculator is about, so that "and Tesla?",
// "in percent" or "what if I sold it" can be asked in full.
//
// Every question leaves a frame, also one that was declined: what was
// understood of it (the holding, the period, what is asked for, the what-if)
// still counts for the next one. A follow-up is read as what it changes, laid
// over the frame, and said again as a whole question of its own (`say`), which
// the calculator then answers like any other. So nothing here computes, and a
// follow-up can't give a number that the whole question wouldn't.
//
// Two rules keep it honest. What the last question had and the follow-up
// doesn't change is kept, and named in `used`, which the answer shows. And when
// a follow-up leans on something that can't be put in a whole question, there
// is no answer: it is never answered as if it had stood alone.
//
// The frame is plain data (it can be stored):
//   text      the last question as a whole one, or as it was written when declined
//   intent    the id of the calculation that answered it, or null
//   topic     what was asked for: 'value', 'gain', 'dividend', ... (see TOPICS), or null
//   syms      tickers it was about; sym: the one that "it" means; group: 'ETFs', ...
//   period    { label, from, to } or null; when: the same in words ("since Sep 1 2026")
//   amounts   numbers in the question: [{ v, unit }]
//   figure    'pct', 'usd' or null: which of the two was asked for
//   whatIf    { kind, ... } (see moveOf), { kind: 'unknown' } when it had one that wasn't understood, or null
//   list      tickers the answer named that the question didn't
//   seen      tickers asked about one after the other: "KO?", "and O?", "sum of the two"
//   values    the numbers of the answer: [{ label, v, unit }]
//   answered  whether it had an answer; asked: the question as it was written
// { sym, group, text } and { sym, syms, group, text }, the memory before there
// were frames, are read as well. Pure functions, no browser APIs.

import { readQuestion } from './calc-read.js';
import { plain } from './calc-phrase.js';
import { periodText, money, qty, joinAnd } from './calc-kit.js';
import { calendar, dateLabel } from './calc-time.js';
import { shapeOf } from './calc-follow.js';
import { mainFigure } from './calc-last.js';

// ---- What a question asks for ------------------------------------------------------

/** Calculation -> what it is about, for a question whose words don't say so by themselves (matched, not read). */
const ABOUT = {
  value: 'account-value invested-value cash holding just-the-name sizes group value-on ranked nth-biggest weights own-any list rank-of dollars-of',
  shares: 'shares-before count-shares shares-each', price: 'share-price prices price-rank', gain: 'holding-return total-return today today-alone account-change symbol-change group-change how-is doing movers movers-today extremes side-list biggest-return just-period group-period what-moved side-over cash-change gain-share is-extreme versus versus-when which-better compare-periods best-day',
  cost: 'cost-rank', avgcost: 'from-cost', dividend: 'dividends-received payout group-payout who-pays-most payers income-parts income received-by', nextdiv: 'dividend-next payout-expected dividends-expected', lastdiv: 'last-payout', yield: 'yield top-yield',
  deposit: 'deposits deposit-months net-deposits', withdraw: 'withdrawals', interest: 'interest', lending: 'lending', trade: 'last-trade trades-in trade-list trade-dates activity', earnings: 'earnings-for earnings-list', target: 'target-gap', fees: 'fund-fees fund-cost', breakeven: 'break-even', through: 'through-funds', high: 'high-low price-high-low back-to-peak', streak: 'streak',
};
export const TOPIC_OF = Object.fromEntries(Object.entries(ABOUT).flatMap(([t, ids]) => ids.split(' ').map((id) => [id, t])));
/** Topics that add up over time, topics that are how something stands, and topics that need a holding. */
const FLOW = new Set(['dividend', 'deposit', 'withdraw', 'interest', 'lending', 'buy', 'sell', 'trade']);
const STATE = new Set(['value', 'price', 'shares']);
const OF_A_HOLDING = new Set(['shares', 'price', 'avgcost', 'cost', 'breakeven', 'through', 'oncost', 'yield', 'lastdiv']);
/** Topics with a word of their own: they stay what a question was about whatever else was in it. */
const NAMED_BY = new Set(['dividend', 'nextdiv', 'lastdiv', 'deposit', 'withdraw', 'interest', 'lending', 'earnings', 'fees', 'yield', 'oncost', 'avgcost', 'breakeven']);
/** Words that turn a question into another one: what such a question asked for isn't carried on. */
const TURNED = ['SHOULD', 'WHY', 'NEWS', 'STATS', 'TAX', 'SECTOR', 'HOWTO', 'YEARLYRATE', 'LOTS', 'UNCLEAR', 'EXCEPT', 'WASH'];
/** Unknown words that can't have changed what was asked. */
const HARMLESS = /^(?:also|says?|said|something|else|both|two|together|please|exactly|actually|till|give|gives|gave|did|win|stays?|he|she|his|her|they|out|over|own|much|itself|even|only|just|though|the|that|this|still|too|again|somehow|kindly|lately|anyhow|wats?|wut|cuz|ya|yo|lowkey|afterwards?|went|per|wants?|likes?|tell|told|thinks?|says|wondering|bit|little|dad|daddy|father|mom|mum|mother|grandpa|grandma|gramps|granny|husband|wife|tho|lol|bruh|ugh)$/i;

function topicOf(q, moving) {
  const has = q.has;
  if (has('EARNINGS')) return 'earnings';
  // "What do they pay me": a dividend. "What did I pay": a cost.
  const pays = has('COST', 'RECEIVED') && /\bpa(?:y|ys|ying)\b|\bpaid (?:me|out|us)\b/.test(q.lower) && !/\bi(?: \w+)? (?:pay|paid)\b|\bpay for\b/.test(q.lower) && !has('BUY', 'SELL');
  if (has('FEES')) return 'fees';
  if (has('BREAKEVEN')) return 'breakeven';
  if (has('ONCOST')) return 'oncost';
  if (has('YIELD')) return 'yield';
  if (has('DIVIDEND', 'INCOME') || pays || (has('RECEIVED') && has('SYM', 'EXPECTED') && !moving && !has('SELL', 'BUY', 'DEPOSIT', 'INTEREST', 'LENDING'))) return has('PERYEAR') && !has('TIME') ? 'yield' : has('EXPECTED') || (has('WHEN') && !has('LAST')) ? 'nextdiv' : has('LAST') ? 'lastdiv' : 'dividend';
  if (has('INTEREST')) return 'interest';
  if (has('LENDING')) return 'lending';
  if (has('DEPOSIT') && !moving && !(has('NOT') && has('GAIN', 'CHANGE', 'LOSS'))) return 'deposit';
  if (has('WITHDRAW') && !moving) return 'withdraw';
  if (has('THROUGH', 'DIRECT')) return 'through';
  if (has('TARGET') || (has('OFF') && /\btargets?\b/.test(q.lower))) return 'target';
  if (has('AVGCOST') || (has('AVG') && has('COST', 'PRICE') && !has('TIME'))) return 'avgcost';
  if (!moving && has('SELL')) return has('GAIN', 'LOSS') ? null : 'sell';
  if (!moving && has('BUY')) return 'buy';
  if (!moving && has('TRADE')) return 'trade';
  if (has('PEAK')) return 'high';
  if (has('TROUGH')) return 'low';
  if (has('STREAK')) return 'streak';
  if (has('GAIN', 'LOSS', 'CHANGE', 'WINNERS', 'WORSTS', 'MOVERS', 'BEAT', 'UNREALIZED', 'SINCEBUY') || (!moving && has('RISE', 'FALL'))) return 'gain';
  if (has('COST', 'INVESTED')) return 'cost';
  if (has('PRICE') && !(moving && !has('SYM'))) return 'price';
  if (!moving && has('SHARES')) return 'shares';
  if (has('HOWMANY') && (has('SYM') || moving) && !has('HOLDINGS', 'GROUP')) return 'shares';
  if (has('PCT', 'WORTH', 'PORTFOLIO', 'HAVE', 'CASH', 'HOLDINGS', 'RANK', 'MIX') || (has('SYM', 'GROUP') && has('HOWMUCH'))) return 'value';
  return null;
}

/** "Sep 1, 2026" without the comma, which would split a question in two. */
const noComma = (s) => s.replace(/(\d{1,2}), (20\d\d)/g, '$1 $2');
const onDay = (t) => `on ${noComma(dateLabel(t))}`;
const sinceDay = (t) => `since ${noComma(dateLabel(t))}`;

/** A period in words that read back as the same period; the question's own words when the plain ones don't. */
function whenOf(time, said, book) {
  if (!time) return null;
  const words = noComma(periodText(time));
  const [back] = readQuestion(`dividends ${words}`, book).times;
  if (back && Math.abs(back.from - time.from) < 1000 && Math.abs(back.to - time.to) < 1000 && !!back.since === !!time.since) return words;
  return said ?? null;
}

const UNIT_PRICE = /\b(?:price|per (?:share|unit|coin)|a share|each)\b/i;
/**
 * The what-if in a question: { kind: 'sell'|'buy'|'swap'|'move'|'reach'|'add'|'take', syms, group, num, pct }.
 * Null when it has none; kind 'unknown' when it has one that can't be said again.
 */
function moveOf(q, sym = null) {
  const s = q.lower;
  const [n, ...more] = q.nums;
  const modal = /\b(?:would|could|can|afford|will)\b/.test(s);
  const past = /\b(?:did|have|has|bought|sold|was|were)\b/.test(s) && !q.has('IF');
  const acts = q.has('BUY', 'SELL', 'DEPOSIT', 'WITHDRAW', 'FALL', 'RISE', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO', 'REACH', 'SWAP', 'COST');
  // "He say I have too much" supposes nothing.
  const supposes = q.has('IF') && (/\b(?:if|suppos\w*|assum\w*|imagine|what happens|let'?s say|were to|scenario|hypothetically|in case)\b/.test(s) || /^\W*say\b/.test(s));
  // "Sell half my NVDA, what do I get".
  const part = q.has('SELL') && q.has('HALF', 'ALL') && !past && !q.has('WHEN', 'TIME', 'TRADE', 'SHOULD');
  const selling = q.has('SELL') && modal && !past && (q.syms.length || q.groups.length) && !n;
  if (!supposes && !part && !selling && !(n && acts && modal && !past) && !(n && q.syms.length === 1 && q.has('BUY', 'SELL') && !past && !q.has('WHEN', 'TIME', 'TRADE'))) return null;
  const syms = q.syms.length || !sym || q.groups.length || q.has('PORTFOLIO', 'ALL', 'HOLDINGS', 'BENCH', 'DEPOSIT', 'WITHDRAW') ? q.syms.map((x) => x.symbol) : [sym];
  const group = q.groups[0] ?? null;
  const who = { syms, group: syms.length ? null : group };
  const named = syms.length || group;
  const unknown = { kind: 'unknown', said: q.text };
  if (q.unknown.some((w) => !HARMLESS.test(w)) || more.length || q.has('NOT', 'EXCEPT', 'OTHER')) return unknown;
  if ((q.has('SELL') && q.has('BUY')) || q.has('SWAP')) {
    const at = q.tokens.findIndex((t) => t.tag === 'SELL' || t.tag === 'SWAP');
    const from = q.tokens.slice(at).find((t) => t.tag === 'SYM')?.symbol;
    const to = syms.filter((x) => x !== from);
    return from && to.length === 1 && !n ? { kind: 'swap', from, to: to[0], syms: [to[0]] } : unknown;
  }
  if (q.has('SELL') && !named && !n && q.has('PORTFOLIO', 'ALL') && !q.has('HALF')) return { kind: 'sell', syms: [], group: null, everything: true, num: null };
  if (q.has('SELL')) return named && (!n || (['shares', 'plain'].includes(n.unit) && syms.length === 1)) ? { kind: 'sell', ...who, num: n ? { v: n.v, unit: 'shares' } : null, half: q.has('HALF') } : unknown;
  if (n && syms.length === 1 && q.has('BUY', 'DEPOSIT', 'COST') && n.unit !== 'pct') return { kind: 'buy', syms, num: { v: n.v, unit: n.unit === 'usd' ? 'usd' : 'shares' } };
  if (n && !named && (n.unit === 'usd' || ((q.has('DEPOSIT', 'COST') || /\badd(?:ed|ing)?\b/.test(s)) && n.unit === 'plain')) && q.has('DEPOSIT', 'BUY', 'COST')) return { kind: 'add', num: { v: n.v, unit: 'usd' }, syms: [] };
  if (n && !named && q.has('WITHDRAW') && n.unit !== 'pct') return { kind: 'take', num: { v: n.v, unit: 'usd' }, syms: [] };
  const all = !named && q.has('PORTFOLIO', 'ALL', 'HOLDINGS', 'BENCH');
  const pct = q.has('HALVE') ? -50 : q.has('TOZERO') ? -100 : q.has('DOUBLE') ? 100 : q.has('TRIPLE') ? 200 : n?.unit === 'pct' && q.has('FALL', 'LOSS') ? -n.v : n?.unit === 'pct' && q.has('RISE', 'GAIN') ? n.v : null;
  if (pct != null && (named || all)) return { kind: 'move', ...who, pct, ...(q.has('BENCH') ? { market: true } : q.has('PORTFOLIO') && /\b(?:account|portfolio)\b/.test(s) && !/\b(?:everything|all my \w+|every(?:thing)? i \w+)(?: \w+){0,3} (?:drop|fall|ris|go|went|los|gain|up|down|crash|halv|doubl)/.test(s) ? { account: true } : {}) };
  if (n && syms.length === 1 && n.unit !== 'pct' && (q.has('REACH', 'PRICE', 'FALL', 'RISE') || /\bat \$?\d/.test(s))) return { kind: 'reach', syms, num: { v: n.v, unit: 'usd' } };
  return unknown;
}

export const NAMES = { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' };
const whoIs = (m) => (m.syms?.length ? joinAnd(m.syms).replace(/, /g, ' and ') : m.group ? `my ${NAMES[m.group] ?? m.group}` : null);
const plainNumber = (v) => String(Number(v.toFixed(6)));
const amount = (n) => (n.unit === 'usd' ? `$${plainNumber(n.v)}` : `${plainNumber(n.v)} ${n.v === 1 ? 'share' : 'shares'}`);

/** A what-if as the start of a question: "if i sell all my NVDA". Null when it can't be said. */
function ifClause(x) {
  const who = whoIs(x);
  switch (x.kind) {
    case 'sell': if (x.everything) return 'if i sell everything';
      return x.num ? `if i sell ${amount(x.num)} of ${who}` : x.half ? `if i sell half my ${x.syms.length ? who : who.slice(3)}` : `if i sell all my ${x.syms.length ? who : who.slice(3)}`;
    case 'buy': return x.num.unit === 'usd' ? `if i put ${amount(x.num)} into ${who}` : `if i buy ${amount(x.num)} of ${who}`;
    case 'swap': return `if i sell all my ${x.from} and buy ${x.to}`;
    case 'add': return `if i add ${amount(x.num)} cash`;
    case 'take': return `if i withdraw ${amount(x.num)}`;
    case 'move': return `if ${who ?? (x.market ? 'the market' : x.account ? 'my account' : 'everything')} ${x.pct < 0 ? 'drops' : 'rises'} ${plainNumber(Math.abs(x.pct))}%`;
    case 'reach': return `if ${who} goes to ${amount(x.num)}`;
    default: return null;
  }
}
/** The same for the person: "with your $2,800.00 added". */
function ifSaid(x) {
  const who = x.syms?.length ? joinAnd(x.syms) : x.group ? `your ${NAMES[x.group]}` : x.market ? 'the market' : x.account ? 'your account' : 'everything';
  const n = x.num && (x.num.unit === 'usd' ? money(x.num.v) : qty(x.num.v));
  return { sell: `with ${x.num ? `${n} ` : x.half ? 'half your ' : 'your '}${who.replace(/^your /, '')} sold`, buy: `with ${x.num?.unit === 'usd' ? `your ${n} in ${who}` : `${n} more ${who}`}`, swap: `with your ${x.from} swapped for ${x.to}`, add: `with your ${n} added`, take: `with your ${n} taken out`, move: `with ${who} ${x.pct > 0 ? 'up' : 'down'} ${plainNumber(Math.abs(x.pct ?? 0))}%`, reach: `with ${who} at ${n}` }[x.kind] ?? 'the what-if';
}

const SIDE = { LOSS: 'down', FALL: 'down', WORSTS: 'down', GAIN: 'up', RISE: 'up', WINNERS: 'up' };
/** The best or the worst end a question asks for: 'best', 'worst' or null. */
const endOf = (q) => {
  const t = q.tokens.find((x) => ['BIGGEST', 'SMALLEST', 'WINNERS', 'WORSTS'].includes(x.tag));
  if (!t) return null;
  if (['BIGGEST', 'WINNERS'].includes(t.tag) && q.tokens.some((x) => ['SMALLEST', 'WORSTS'].includes(x.tag))) return null;
  const top = t.tag === 'WINNERS' || t.tag === 'BIGGEST';
  // "Biggest loser", "lost the most", "hurt me the most": the worst.
  return /loser/.test(t.low) || (top && /\b(?:hurt\w*|drag\w*|pull\w*|weigh\w*|sank|sinking|cost me)\b/.test(q.lower)) || (top && t.tag === 'BIGGEST' && q.has('LOSS', 'FALL')) ? 'worst' : top ? 'best' : 'worst';
};

const OF_WHOLE = /\b(?:how much|what part|how big a part) of (?:my|the) (?:whole |entire |total )?(?:portfolio|account|money)\b/;
/** A question as slots: what for, of whom, when, and the what-if. */
export function modelOf(text, book, id = null, sym = null) {
  const q = readQuestion(plain(text), book);
  const move = moveOf(q, sym);
  const time = q.times.length === 1 ? q.time : null;
  const not = q.has('NOT', 'EXCEPT');
  const topic = (q.has(...TURNED) && !id ? null : topicOf(q, !!move)) ?? TOPIC_OF[id] ?? null;
  const past = q.unknown.filter((w) => !HARMLESS.test(w));
  return {
    q, move, topic, id,
    syms: not ? [] : q.syms.map((x) => x.symbol), group: not || q.syms.length ? null : q.groups[0] ?? null, cash: q.has('CASH') && !not,
    without: not ? [...q.syms.map((x) => x.symbol), ...q.groups] : [],
    netOfDeposits: not && q.has('DEPOSIT'),
    time, when: whenOf(time, q.tokens.find((t) => t.tag === 'TIME')?.text, book), times: q.times.length,
    figure: q.has('PCT') || OF_WHOLE.test(q.lower) ? 'pct' : /\b(?:in|how many) (?:dollars|usd|\$|money)\b|\$ *$/i.test(text) ? 'usd' : null,
    end: endOf(q), side: endOf(q) ? null : SIDE[q.tokens.find((t) => SIDE[t.tag] && t.tag !== 'GAIN')?.tag] ?? (/\b(?:up|winn|gain|green)/.test(q.lower) && q.has('WHICH', 'HOLDINGS', 'WINNERS', 'LIST', 'HOWMANY') ? 'up' : null),
    lostTime: q.times.length > 1 || (!time && q.tokens.some((t) => t.tag === 'UNKNOWN' && /^(?:summer|winter|spring|autumn|fall|weekend|period|between|before|after|until)$/i.test(t.text))),
    each: q.has('LIST'), byMonth: q.has('BYMONTH'), monthly: q.has('PERMONTH'), last: q.has('LAST'), lastN: q.has('LAST') && q.nums.length === 1 && q.nums[0].unit === 'plain' ? q.nums[0].v : null, whole: q.has('PORTFOLIO') && !q.has('PCT') && !OF_WHOLE.test(q.lower) && !q.syms.length && !q.groups.length,
    unsure: past.length > 0 || (!id && q.has(...TURNED)),
  };
}

// ---- Saying it again ----------------------------------------------------------------

const ONE_OF = { ETFs: 'ETF', Stocks: 'stock', Crypto: 'coin' };
/** The whole question a model stands for, in words the calculator reads; null when there are none. */
export function say(m) {
  const who = whoIs(m);
  const many = (m.syms?.length ?? 0) > 1 || (!m.syms?.length && !!m.group);
  const [is, was, does] = many && m.group !== 'Crypto' ? ['are', 'were', 'do'] : ['is', 'was', 'does'];
  const when = m.when ? ` ${m.when}` : '';
  const future = !!m.time?.future;
  const past = m.time && m.time.kind === 'point' && !m.time.today && !future;
  const pct = m.figure === 'pct' ? ' in percent' : m.figure === 'usd' ? ' in dollars' : '';
  if (m.move) {
    const lead = ifClause(m.move);
    if (!lead || m.when || m.end || m.without?.length) return null;
    const about = who ?? null;
    switch (m.topic) {
      case 'value': if (m.cash) return `${lead} ${m.figure === 'pct' ? 'what percent of my account is cash' : 'how much cash do i have'}`;
        return about ? `${lead} ${m.figure === 'pct' ? `what percent of my portfolio is ${about}` : `how much ${is} ${about} worth`}` : m.figure === 'pct' ? null : `${lead} how much is my account worth`;
      case 'gain': return ['move', 'reach'].includes(m.move.kind) ? (about ? `${lead} how much would i be up on ${about}` : `${lead} how much do i lose`) : m.move.kind === 'sell' ? `${lead} how much would i gain` : null;
      case 'loses': return ['move', 'reach'].includes(m.move.kind) ? `${lead} how much do i lose` : null;
      case 'get': return m.move.kind === 'sell' ? `${lead} how much do i get` : null;
      case 'avgcost': return m.move.kind === 'buy' ? `${lead} what is my new average cost` : null;
      case 'cost': return m.move.kind === 'buy' ? `${lead} how much would it cost` : null;
      case 'shares': return m.move.kind === 'swap' ? `${lead} how much ${m.move.to} would i have` : null;
      case 'afford': return m.move.kind === 'buy' ? `can i afford ${amount(m.move.num)} of ${whoIs(m.move)}` : null;
      case 'yield': case 'dividend': return m.move.kind === 'buy' && m.move.syms.length === 1 ? `${lead} how much dividends would i get a year` : null;
      default: return null;
    }
  }
  const without = m.without?.length ? ` without ${joinAnd(m.without).replace(/, /g, ' and ')}` : '';
  if (without && (!['value', 'gain', 'cost'].includes(m.topic) || (m.figure === 'pct' && m.topic === 'value'))) return null;
  // One question for each, where there is none for several.
  if (m.syms?.length > 1 && m.syms.length < 5 && ['earnings', 'nextdiv', 'lastdiv', 'breakeven', 'through', 'high', 'low'].includes(m.topic) && !m.end) { const each = m.syms.map((x) => say({ ...m, syms: [x] })); return each.includes(null) ? null : each.join('? '); }
  if (m.end) {
    const noun = ONE_OF[m.group] ?? 'holding';
    if (m.syms?.length || without) return null;
    if (m.topic === 'gain') return future ? null : m.byDay ? `${m.end} day${when}` : `${m.end} ${noun}${when || ' since i bought'}`;
    if (m.topic === 'dividend') return m.group ? null : `who paid the ${m.end === 'best' ? 'most' : 'least'} dividends${when || ' this year'}`;
    if (['deposit', 'withdraw', 'buy', 'sell'].includes(m.topic)) return `${m.end === 'best' ? 'largest' : 'smallest'} ${{ deposit: 'deposit', withdraw: 'withdrawal', buy: 'buy', sell: 'sale' }[m.topic]}${when}`;
    if (m.topic === 'yield') return `which ${noun} has the ${m.end === 'best' ? 'highest' : 'lowest'} dividend yield`;
    if (m.topic === 'value' && !m.when) return `which is my ${m.end === 'best' ? 'largest' : 'smallest'} ${noun}`;
    if (['high', 'low'].includes(m.topic)) return `${m.end === 'best' ? 'highest' : 'lowest'} value of my account${when}`;
    return null;
  }
  switch (m.topic) {
    case 'value':
      if (future || (m.time && !past && !m.time.today)) return null;
      if (m.cash) return past ? `how much cash did i have${when}` : `how much cash do i have${pct}`;
      if (past) return without || m.figure === 'pct' || many ? null : `how much was ${who ?? 'my account'} worth${when}`;
      if (without) return `how much is my account worth${without}`;
      if (!who) return m.noCash ? 'what are my investments worth without cash' : m.figure === 'pct' ? null : 'how much is my account worth';
      return m.figure === 'pct' ? `what percent of my portfolio ${is} ${who}` : `how much ${is} ${who} worth${m.syms.length > 1 ? ' together' : ''}`;
    case 'shares': return m.syms?.length && !future && (!m.time || past || m.time.today) ? (past ? (many ? null : `how many shares of ${who} did i have${when}`) : `how many shares of ${who} do i have`) : null;
    case 'price': return m.syms?.length && !future && (!m.time || past || m.time.today) && !(past && many) ? `what ${is} the share price${many ? 's' : ''} of ${who}${past ? when : ''}` : null;
    case 'gain':
      if (future) return null;
      if (m.side && !m.syms?.length) return without ? null : `which ${m.group ? `of my ${m.group === 'Stocks' ? 'stocks' : NAMES[m.group]}` : 'holdings'} are ${m.side}${when}`;
      if (m.each) return m.syms?.length || without ? null : `gain of each ${ONE_OF[m.group] ?? 'holding'}${when}`;
      if (m.cash) return m.when ? `how did my cash change${when}` : null;
      if (!m.when) return who && without ? null : who ? `how much am i up on ${who}${pct}` : without ? `how much am i up on everything except ${without.slice(9)}` : `how much am i up overall${pct}`;
      if (who && without) return null;
      if (m.netOfDeposits) return who ? null : `how did my account do${when} not counting deposits`;
      return who ? (m.group ? `how did ${who} do${when}` : `how much did ${who} change${when}`) : `how did my account do${when}${without}`;
    case 'cost': return m.when ? null : who ? `how much did i pay for ${who}` : `how much did i pay for all my holdings${without && ` except ${without.slice(9)}`}`;
    // What was paid in a time is on the buys of that time.
    case 'avgcost': return m.syms?.length === 1 && m.when && m.paidThen ? `list my buys of ${who}${when}` : m.syms?.length && !m.when ? `average cost of ${who}` : null;
    case 'dividend':
      if (future) return `dividends${who ? ` from ${who}` : ''}${when}`;
      if (m.payers) return who ? null : `who paid me dividends${when || ' this year'}`;
      if (m.monthly) return who ? null : `average ${m.income ? 'income' : 'dividends'} per month${when ? when.replace(/^ in /, ' over ') : ' this year'}`;
      if (m.figure === 'pct') return m.syms?.length ? `what percent of my dividends${when || ' this year'} is from ${who}` : null;
      return `${m.income && !who ? 'income' : 'dividends'}${who ? ` from ${who}` : ''}${when || ' this year'}${m.byMonth ? ' by month' : ''}`;
    case 'nextdiv': return m.when ? (m.syms?.length === 1 || !who ? `dividends${who ? ` from ${who}` : ''}${when}` : null) : many ? null : `when is the next ${who ? `${who} ` : ''}dividend`;
    case 'lastdiv': return many || m.when ? null : `last dividend${who ? ` from ${who}` : ''}`;
    case 'yield': return m.when || (m.group && !m.syms?.length) ? null : who ? m.syms.map((x) => `dividend yield of ${x}`).join('? ') : 'dividend yield of my portfolio';
    case 'oncost': return m.when || (m.group && !m.syms?.length) ? null : who ? m.syms.map((x) => `yield on cost of ${x}`).join('? ') : 'yield on cost of my portfolio';
    case 'deposit': case 'withdraw': case 'interest': case 'lending': {
      if (who || future) return null;
      const noun = { deposit: 'deposits', withdraw: 'withdrawals', interest: 'interest', lending: 'stock lending income' }[m.topic];
      if (m.last) return m.topic === 'deposit' || m.topic === 'withdraw' ? `last ${m.lastN ? `${m.lastN} ` : ''}${m.lastN ? noun : noun.slice(0, -1)}` : null;
      if (m.monthly) return `average ${noun} per month${when || ' this year'}`;
      if (m.byMonth) return `${noun} by month${when || ' this year'}`;
      if (m.each) return `list my ${noun}${when || ' this year'}`;
      return m.topic === 'deposit' ? `how much did i deposit${when || ' this year'}` : m.topic === 'withdraw' ? `how much did i withdraw${when || ' this year'}` : `${noun}${when || ' this year'}`;
    }
    case 'buy': case 'sell': case 'trade': {
      if (future || many) return null;
      const noun = { buy: 'buy', sell: 'sale', trade: 'trade' }[m.topic];
      if (m.last) return m.when ? null : `last ${m.lastN ? `${m.lastN} ${noun}s` : noun}${who ? ` of ${who}` : ''}`;
      if (m.each) return `list my ${noun}s${who ? ` of ${who}` : ''}${when || ' this year'}`;
      if (m.topic === 'trade') return `my trades${who ? ` of ${who}` : ''}${when || ' this year'}`;
      return who && !m.when ? `when did i ${m.topic} ${who}` : `what did i ${m.topic}${who ? ` of ${who}` : ''}${when || ' this year'}`;
    }
    case 'earnings': return m.group || many ? null : who ? `when is ${who} earnings` : `which of my holdings report earnings${when}`;
    case 'target': return m.when || m.syms?.length ? null : m.cash ? 'how far is my cash from my target' : m.group ? `how far ${is} ${who} from my target` : 'how far off my targets am i';
    case 'fees': return m.when ? null : who ? `fund fees of ${who}` : 'how much do my funds cost a year';
    case 'breakeven': return m.syms?.length === 1 && !m.when ? `break even price of ${who}` : null;
    case 'through': return m.syms?.length === 1 && !m.when ? `how much ${who} do i own including through my funds` : null;
    case 'high': case 'low': return m.syms?.length > 1 || m.group ? null : m.syms?.length ? `${m.topic === 'high' ? 'highest' : 'lowest'} price of ${who}${when}` : `${m.topic === 'high' ? 'highest' : 'lowest'} value of my account${when}`;
    default: return null;
  }
}

// ---- The frame ------------------------------------------------------------------------

const SLOTS = ['topic', 'syms', 'group', 'cash', 'without', 'when', 'figure', 'end', 'side', 'each', 'byMonth', 'monthly', 'last', 'unsure', 'netOfDeposits', 'income', 'payers', 'byDay', 'lastN', 'noCash', 'whole', 'lostTime'];
/** Slots a calculation's id says more about than the words. */
export function byId(m, id) {
  const out = { ...m };
  const s = m.q.lower;
  if (id === 'payers' || id === 'who-pays-most') out.payers = true;
  if (/^income/.test(id ?? '') && m.q.has('INCOME') && !m.q.has('DIVIDEND')) out.income = true;
  if (['trades-in', 'trade-list'].includes(id) && out.topic === 'cost') out.topic = 'buy';
  if (['deposit', 'withdraw'].includes(TOPIC_OF[id]) && ['cost', 'buy', null].includes(out.topic) && !out.move) out.topic = TOPIC_OF[id];
  if (id === 'holding-return' && m.q.has('BUY') && out.topic === 'buy') out.topic = 'avgcost';
  if (id === 'best-day') { out.topic = 'gain'; out.byDay = true; }
  if (id === 'invested-value') out.noCash = true;
  if (id === 'side-over' && !out.side) out.side = m.q.has('LOSS', 'FALL') ? 'down' : 'up';
  if (id === 'last-trade') { out.last = true; out.lastN = m.q.nums[0]?.v ?? null; if (!['buy', 'sell'].includes(out.topic)) out.topic = 'trade'; }
  if (id === 'last-paid') { out.last = true; out.topic = 'buy'; }
  if (id === 'cash' || /^cash-/.test(id ?? '')) out.cash = true;
  // "4 shares of NVDA": buying them, as a what-if.
  if ((id === 'shares-worth' || id === 'n-shares') && m.syms.length === 1 && m.q.nums.length === 1) out.move = { kind: 'buy', syms: m.syms, num: { v: m.q.nums[0].v, unit: m.q.nums[0].unit === 'usd' ? 'usd' : 'shares' } };
  if (id === 'high-low' && m.end) { out.topic = m.end === 'best' ? 'high' : 'low'; out.end = null; }
  if (out.topic === 'high' && /\b(?:lowest|low|trough)\b/.test(s)) out.topic = 'low';
  if (id === 'price-high-low') { out.topic = /\b(?:lowest|low|bottom)\b/.test(s) ? 'low' : 'high'; out.end = null; }
  return out;
}

const TICKER = /(?<![A-Za-z$.])[A-Z]{1,5}(?:\.[A-Z])?(?![A-Za-z])/g;
/** The holdings an answer names, in its order. */
function namedIn(part, book) {
  const from = [...(part.values ?? []).map((v) => v.label), part.headline ?? ''].join(' ; ');
  return [...new Set(from.match(TICKER) ?? [])].filter((x) => book.held(x));
}

/** The memory from before there were frames, as slots; and a frame's own slots. What a declined question with words nobody knew asked for isn't certain, so it isn't gone on with. */
export function slotsOf(f, book) {
  if (f.v) return { ...Object.fromEntries(SLOTS.map((k) => [k, f[k]])), syms: f.syms ?? (f.sym && !f.last ? [f.sym] : []), time: f.period, move: f.whatIf, ...(!f.answered && f.amounts?.length ? { side: null } : {}), ...(f.unsure && !f.answered ? { topic: NAMED_BY.has(f.topic) ? f.topic : null, end: null } : {}) };
  const m = f.text ? byId(modelOf(f.text, book), null) : { topic: null, syms: [], group: null };
  delete m.q;
  if (m.syms.length || m.group) return m;
  return { ...m, syms: f.syms ?? (f.sym ? [f.sym] : []), group: f.group ?? null };
}

/**
 * What to remember after a question. result: what calculate() (or the matcher)
 * returned. question: as it was asked, or as a whole question when it was put
 * in one. book: when it's there, the question is read for its parts; without
 * it the frame holds what the result says. before: the frame until now, kept
 * when nothing of this question was understood.
 */
export function frameOf(result, question, book = null, before = null) {
  const parts = result.parts ?? [result];
  const ok = parts.filter((p) => p.status === 'answered');
  const last = ok.at(-1) ?? null;
  const old = ok.length ? result.memory ?? null : null;
  const whole = last?.restated ?? result.restated ?? null;
  const text = whole ?? (ok.length ? old?.text ?? question : question);
  const values = ok.flatMap((p) => p.values ?? []).slice(0, 40).map(({ label, v, unit }) => ({ label, v, unit }));
  const base = { v: 1, sym: old?.sym ?? null, syms: old?.syms ?? null, group: old?.group ?? null, text, intent: last?.id ?? null, asked: result.question ?? question, answered: ok.length > 0, values };
  if (!book) return { ...base, topic: TOPIC_OF[last?.id] ?? null, period: null, when: null, amounts: [], figure: null, whatIf: null, list: [], seen: base.syms ?? (base.sym ? [base.sym] : []) };
  const read = ok.length > 1 ? ok.map((p) => byId(modelOf(ok.length > 1 && whole ? p.question : p.restated ?? p.memory?.text ?? p.question, book, p.id), p.id)) : null;
  const m = byId(modelOf(text, book, last?.id, base.sym), last?.id);
  const nothing = !m.topic && !m.syms.length && !m.group && !m.cash && !m.time && !m.move && !m.end && !m.figure;
  // Not understood at all: a remark leaves things as they were, but after a real question "that" could be anything in it.
  // A follow-up that couldn't be answered leaves what it leaned on as it was.
  // gap: a question in between wasn't understood ("and the Schwab one?"), so what follows may be about that: offered, not answered.
  // Except that what it asked for itself ("how many of those would give me 50") was missed, which the next one may lean on.
  if (!ok.length && result.leans && before) return m.q.nums.length || m.move || /\b(?:would|if|could)\b/i.test(text) ? { ...before, missed: true } : text.trim().split(/\s+/).length > 1 ? { ...before, gap: true } : before;
  if (!ok.length && nothing) return !m.q.unknown.some((w) => !HARMLESS.test(w)) || result.leans || m.q.tokens.length <= 3 || m.q.has('SHOULD', 'WHY', 'TAX', 'IT', 'POINTER') ? (before && m.q.unknown.some((w) => !HARMLESS.test(w)) ? { ...before, gap: true } : before) : null;
  // One question about several things: every holding it was about, and what else it asked.
  if (m.without.length) Object.assign(base, { sym: null, syms: null, group: null });
  const syms = m.syms.length ? m.syms : read ? [...new Set(read.flatMap((x) => x.syms))] : base.sym && !m.group && !m.last ? [base.sym] : [];
  // The last two trades: "it" could be either.
  if (m.last && m.lastN > 1) base.sym = null;
  const sym = base.sym ?? (syms.length === 1 ? syms[0] : null);
  const list = last ? namedIn(last, book).filter((x) => !m.syms.includes(x)) : [];
  const goesOn = before?.v && result.leans;
  const slots = Object.fromEntries(SLOTS.map((k) => [k, m[k] ?? null]));
  const days = ok.length === 1 ? [...new Set((last.headline.match(/\b[A-Z][a-z]{2} \d{1,2}, 20\d\d/g) ?? []))] : [];
  const figure = ok.length === 1 && !m.move ? mainFigure(last, m.topic, m.figure) : null;
  const sideOf = m.side ?? (last?.id === 'side-list' && figure ? (figure.v < 0 ? 'down' : 'up') : null);
  const said = figure && { text, topic: m.topic, side: sideOf, when: m.when ?? null, of: syms.join(' ') || m.group || (m.cash ? 'cash' : 'account'), label: figureName({ ...m, side: sideOf }, figure, syms), v: figure.v, unit: figure.unit };
  // The one holding an answer named ("your second largest is NVDA") was asked about too.
  const one = !syms.length && list.length === 1 ? list : [];
  return {
    ...base, ...slots, day: days.length === 1 && !/\bsince [A-Z][a-z]{2} \d/.test(last.headline) ? days[0] : null,
    trail: said ? [...(before?.trail ?? []), said].slice(-3) : (before?.trail ?? []).slice(-2), trailEnd: said ? text : null, syms: syms.length ? syms : null, sym, group: m.group ?? (syms.length ? null : base.group),
    period: m.time ?? read?.find((x) => x.time)?.time ?? null, when: m.when ?? read?.find((x) => x.time)?.when ?? null,
    amounts: m.q.nums.map(({ v, unit }) => ({ v, unit })), whatIf: m.move, list,
    also: read ? [...new Set(read.map((x) => x.topic))].filter((t) => t && t !== m.topic) : m.topic === 'cost' && m.q.has('WORTH') && m.syms.length ? ['value'] : [],
    seen: [...new Set([...(goesOn ? before.seen ?? [] : []), ...syms, ...one])].slice(-6),
  };
}

const FIGURES = { value: 'worth', price: 'price', avgcost: 'average cost', cost: 'paid', gain: 'gain', dividend: 'dividends', interest: 'interest', lending: 'stock lending', deposit: 'deposits', withdraw: 'withdrawals', buy: 'buys', sell: 'sales', shares: 'shares' };
/** What a figure is, in a few words: "NVDA paid", "interest this year". */
const figureName = (m, x, syms) => [joinAnd(syms) || (m.group ? NAMES[m.group] : m.cash ? 'cash' : m.topic === 'value' ? 'account' : null), m.side ? (m.side === 'up' ? 'up' : 'down') : FIGURES[m.topic] ?? x.label, m.when ? noComma(m.when) : null].filter(Boolean).join(' ');

// ---- Reading a follow-up ---------------------------------------------------------------

export const LEAD = /^(?:(?:and|but|so|then|ok|okay|also|oh|well|right|alright|cool|hang on|actually|yeah|yes|now(?= (?:what|how|do|the|for|just))|next(?=,)|hm+|erm?|uh)\b[\s,.:;-]*)+(?=\S)/i;
/** "No, I meant November", "sorry, the other one": the last question, put right. */
export const RIGHTED = /^(?:(?:no|nah|nope|sorry|wait|oops|not that(?: one)?|i mean|hang on)\b[\s,.:;-]*)*(?:(?:i (?:meant|mean|ment|was (?:asking|talking) about)|make (?:it|that)|rather|let's say|it'?s|no|nah|sorry|not that(?: one)?)\b[\s,.:;-]*)+(?:to (?:say|ask) )?(?=\S)/i;
export const ABOUT_IT = /^(?:what about|how about|what of|(?:the )?same(?: thing| question| one| q| again)?(?: for| with| but| on| about)?|(?:do|try|show|give)(?: me)?(?: the same| that| it)?(?: for| with)|now(?: do| for)?|just|only|for|on|with|from|in|of|about)\s+(?=\S)/i;
const ADDS = /^(?:plus|(?:add|adding|including|together with|with)|as well as|along with)\s+/i;
const TAIL = /[\s,]+(?:then|too|as well|also|though|tho|instead|again|on top(?: of that)?|please|pls|lol|right|huh|alone|only|exactly|actually|by itself|altogether|for me|if you can)(?=\s*$)/i;
const TINY = /\b(?:actually|really|exactly|still|just|only|even|now then|anyway|roughly|about|please)\b/gi;

/** Everyday words for what the calculator calls something else, in a follow-up. */
const SAME_AS = [
  [/^(?:what|how much) (?:would|will|does|did) (?:that|it|this) (?:make|bring|put|leave)(?: (?:it|that))?(?: (?:to|at))? my (?=(?:percent(?:age)?|share|average|avg|cash|total|account|stake)\b)/i, 'my '], [/\bw\/o\b/gi, 'without'], [/\bw\/(?=\s|$)|\bw(?= (?:that|it|this|those)\b)/gi, 'with'], [/\b(?:walk away|end up|come out|be left) with\b/gi, 'get'], [/\b(?:before|pre)[- ]tax(?:es)?\b/gi, ''],
  [/\b(?:would |does |did )?(?:that|it|they) set me back\b/gi, 'would it cost'], [/\bthe outlay\b/gi, 'the cost'], [/\bgain or loss\b/gi, 'gain'],
  [/(?<!\b(?:start|beginning|end|rest|half|part|middle|first|last|day|days|close|one) )\b(?:of|for|in|over) the (week|month|quarter|year)\b(?! (?:of|before|after|to))/gi, 'this $1'], [/\bthe (?:whole|entire|full) (week|month|quarter|year)\b/gi, 'this $1'],
  [/\b(pay|paid|cost)\b(.*?),? (?:originally|initially|back then|at first)\b/gi, '$1$2'],
  [/\b(?:riding on|tied up in|parked in|sitting in|sunk into)\b/gi, 'in'], [/\b(?:would|will|am) i (?:be )?able to (?:pay for|afford|buy|cover) (it|that|them)\b/gi, 'can i afford $1'], [/\bdo i have (?:the )?(?:cash|money) for (it|that|them)\b/gi, 'can i afford $1'], [/^(?:the )?(?:past |last )?1 ?m$/i, 'the last 1 month'], [/[\s,]+(?:not|and not)(?: in)? (?:%|\$|percent|dollars|percentages?)$/i, ''],
];

const NUMBERS = { two: 2, both: 2, three: 3, four: 4, five: 5, 2: 2, 3: 3, 4: 4, 5: 5 };
/** What a follow-up points at with. The longest ones first. */
export const REFS = [
  ['other', /\b(?:the |my )?other (?:one|stock|holding|fund|etf|company)\b|\bthe other\b(?= *$)/i],
  ['first', /\b(?:the )?(?:first|former)(?: one| of (?:them|those|the two))?\b(?! (?:buy|trade|deposit|purchase|time|half|quarter|week|day|of))/i],
  ['second', /\bthe (?:second|latter)(?: one| of (?:them|those|the two))?\b(?! (?:biggest|largest|half|quarter|best|worst|week))/i],
  ['rest', /\b(?:all )?the (?:rest|others|other ones)(?: of (?:them|it|my (?:holdings|account|portfolio)))?\b/i],
  ['count', /\b(?:(?:all |the |those |these |of )*(?:two|three|four|five|2|3|4|5)(?: of them| together)?(?= *$| (?:together|combined|worth|cost|up|down|in|with|and|plus|pay|give|make|bring|today|this|now|are|is|were|was|have|did|do|of my))|both(?: of (?:them|those|these))?(?: together)?)\b/i],
  ['many', /\b(?:(?:each|all|any|some|every one|the sum|the total) of (?:them|those|these)|(?:those|these)(?: ones| stocks| holdings| funds| companies| names| etfs)?|them|they|they're|em|their|the ones)\b/i],
  ['one', /\b(?:all of (?:it|that)|(?:this|that)(?: one| stock| holding| company| fund| etf| coin| position)|the same (?:one|stock|holding|company|fund|etf|coin)|its|it's|it|that's|thats|that|this|mine)\b(?! (?:week|month|quarter|year|morning|time|day|much|many|mon|tue|wed|thu|fri|sat|sun))/i],
];

const has = (xs) => !!xs?.length;
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** The holdings that are up or down, today or since they were bought, when a question about them had no answer to take them from. */
function onSide(b, book) {
  const sign = b.side === 'down' ? -1 : 1;
  const of = (kind) => !b.group || { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' }[b.group] === kind;
  if (b.time?.today) return book.analysis?.positions.filter((p) => of(p.kind) && Math.sign(p.changePct) === sign).map((p) => p.symbol) ?? null;
  if (b.time || book.symbols.some((x) => !book.returnOf(x))) return null;
  return book.symbols.filter((x) => of(book.held(x).kind) && Math.sign(book.returnOf(x).gain ?? book.returnOf(x).amount ?? 0) === sign);
}

/** The holdings, group or account a pointer stands for: { syms, group }, or null when it can't be told. */
function pointed(kind, said, b, f, book) {
  const pair = has(b.syms) && b.syms.length > 1 ? b.syms : (f.seen ?? []).length > 1 ? f.seen : (f.list ?? []).length > 1 ? f.list : null;
  const list = has(b.syms) && b.syms.length > 1 ? b.syms : (f.list ?? []).length && !has(b.syms) ? f.list : (f.seen ?? []).length > 1 ? f.seen : null;
  if (kind === 'other') {
    const now = f.sym ?? (has(b.syms) && b.syms.length === 1 ? b.syms[0] : null);
    const rest = pair && now ? pair.filter((x) => x !== now) : [];
    return rest.length === 1 ? { syms: rest } : null;
  }
  if (kind === 'first' || kind === 'second') return pair ? { syms: [pair[kind === 'first' ? 0 : 1]] } : null;
  if (kind === 'count') {
    const n = NUMBERS[said.toLowerCase().match(/\b(two|both|three|four|five|[2-5])\b/)?.[1]];
    const at = [b.syms, f.list, f.seen].find((x) => x?.length === n);
    return at ? { syms: at } : (f.seen ?? []).length > n ? { syms: f.seen.slice(-n) } : null;
  }
  if (kind === 'many' && b.side && !has(b.syms) && !(f.list ?? []).length) { const syms = onSide(b, book); return syms?.length ? { syms, listed: true } : null; }
  if (kind === 'many') {
    if (has(b.syms) && b.syms.length > 1) return { syms: b.syms };
    // "They" for one holding is its shares; "those stocks" isn't. The old memory doesn't say whether there were more.
    if (has(b.syms)) return f.v && !/stocks|holdings|funds|companies|etfs|names|ones/i.test(said) ? { syms: b.syms } : list ? { syms: list } : null;
    if (b.group && !b.side && !((f.list ?? []).length > 1)) return { group: b.group };
    if (b.end) return (f.list ?? []).length > 1 ? { syms: f.list, listed: true } : null;
    return list ? { syms: list, listed: true } : b.group ? { group: b.group } : null;
  }
  // One thing: the holding, or else the group or the whole account.
  if (f.sym) return { syms: [f.sym] };
  if (has(b.syms)) return { syms: b.syms };
  if (b.move?.syms?.length) return { syms: b.move.syms };
  if (b.group) return { group: b.group };
  if (b.end || b.side || b.last || ['buy', 'sell', 'trade', 'earnings'].includes(b.topic)) return f.list?.length === 1 ? { syms: f.list } : null;
  // The account, when that is what it was about; not for a question that wasn't understood.
  return !has(b.without) && (f.answered || b.whole || b.time) ? { account: true } : null;
}

/** What a period of the last question means for something else asked now. */
function periodFor(topic, b) {
  if (!b.time) return null;
  const point = b.time.kind === 'point';
  if (STATE.has(topic)) return point && !b.time.today && !b.time.future ? 'keep' : null;
  if (FLOW.has(topic)) return b.time.future && topic !== 'dividend' ? null : 'keep';
  if (topic === 'gain') return FLOW.has(b.topic) || b.time.future ? null : 'keep';
  if (['high', 'low', 'streak'].includes(topic)) return ['gain', 'high', 'low', 'value'].includes(b.topic) && !b.time.future ? 'keep' : null;
  if (topic === 'nextdiv') return b.time.future && (b.topic === 'nextdiv' || b.topic === 'dividend') ? 'keep' : null;
  return topic === b.topic ? 'keep' : null;
}
/** Topics a what-if changes nothing about. */
const UNTOUCHED = new Set(['earnings', 'nextdiv', 'lastdiv', 'deposit', 'withdraw', 'interest', 'lending', 'sell', 'buy', 'trade', 'fees', 'high', 'low', 'streak']);

/** The tags a follow-up's slots hold. With any other, it isn't put in other words: that would drop something without a word. */
const HELD = new Set('SYM GROUP TIME CASH PCT IT POINTER UNKNOWN HOWMUCH HOWMANY WHEN WHICH HAVE WORTH TOTAL PORTFOLIO HOLDINGS COMPANY ALL LIST BYMONTH PERMONTH PERYEAR LAST BIGGEST SMALLEST WINNERS WORSTS GAIN LOSS RISE FALL CHANGE MOVERS SINCEBUY UNREALIZED COST AVG AVGCOST PRICE SHARES DIVIDEND INCOME RECEIVED EXPECTED INTEREST LENDING DEPOSIT WITHDRAW YIELD ONCOST EARNINGS TARGET FEES BREAKEVEN THROUGH DIRECT PEAK TROUGH STREAK BUY SELL TRADE INVESTED NOT EVER NUM RANK MIX EXCEPT'.split(' '));
/** Whether a question has something its slots don't hold. */
const more = (d) => [...d.q.set].some((t) => !HELD.has(t) && !(d.topic === 'breakeven' && ['NEED', 'REACH'].includes(t)) && !(d.topic === 'target' && ['OFF', 'OVER', 'UNDER'].includes(t)));

/** What was taken from the last question, for the person: "NVDA", "since Sep 1 2026", "with your $2,800.00 added". */
function usedOf(m, d) {
  const out = [];
  if (m.syms?.length && !same(m.syms, d.syms ?? []) && !m.move?.syms?.includes(m.syms[0])) out.push(joinAnd(m.syms.filter((x) => !(d.syms ?? []).includes(x))));
  if (!m.syms?.length && m.group && m.group !== d.group) out.push(`your ${NAMES[m.group]}`);
  if (m.when && m.when !== d.when) out.push(m.when);
  if (m.move && m.move !== d.move) out.push(ifSaid(m.move));
  if (m.without?.length && !d.without?.length) out.push(`without ${joinAnd(m.without)}`);
  return out;
}

export const LEANS = 'This leans on the question before it, and I can’t put the two together. Ask it in full.';
const whyNot = (b) => (b.move?.kind === 'unknown' ? 'Your last question had a “what if” that I couldn’t work out, so I can’t go on from it. Ask the whole of it again, with the amount in numbers.' : b.move ? `I kept “${ifSaid(b.move)}” from your last question, and I can’t work this out with it. Ask it in full, without the “what if” if you don’t mean it.` : b.time && b.when ? `I kept “${b.when}” from your last question, and I can’t work this out for that time. Ask it in full.` : LEANS);

const NUM_ONLY = /^(?:(?:just|only|say|make (?:it|that)|what if (?:it'?s|it (?:drops|falls|rises|goes (?:up|down|to))|i (?:sell|buy|put|add)(?: in)?)|at|to|by|with)\s+)*(\$)?(\d[\d,]*(?:\.\d+)?)\s*(k|m|mil|million|thousand|grand|%|percent|shares?|dollars|bucks)?(?: (?:of (?:it|them)|more|instead))?$/i;
const SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };

/**
 * A follow-up as a whole question. Returns { text, used } when it leans on the
 * frame and can be asked in full; { why } when it leans on it and can't, so it
 * must not be answered as it stands; null when it is a question of its own.
 * works(text): whether the calculator has an answer to a whole question, to
 * choose between two ways of saying it. sure: the follow-up has a shape of its
 * own ("in percent", "sum of the two"), so no other way of reading it comes first.
 */
export function follow(text, frame, book, works = null) {
  if (!frame || (!frame.text && !frame.sym && !frame.syms && !frame.group)) return null;
  const b = slotsOf(frame, book);
  const f = { list: [], seen: [], values: [], ...frame };
  let s = String(text).replace(/\s+/g, ' ').replace(/[?.!,;\s]+$/, '').trim();
  const righted = RIGHTED.test(s);
  const lead = LEAD.test(s) || righted;
  s = s.replace(righted ? RIGHTED : LEAD, '').replace(LEAD, '');
  // "Then" is a day when the last question had one.
  for (let was; was !== s;) { was = s; const t = b.when && !b.move && /\bthen$/i.test(s) ? s : s.replace(TAIL, ''); if (/\S/.test(t)) s = t; }
  for (const [re, to] of SAME_AS) s = s.replace(re, to);
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const then = /\bthen\b/i.test(text);
  const ctx = { s, said0: String(text), b, f, book, then, lead, righted, works };
  // "No, I mean my biggest company": a question of its own, put right.
  if (righted && works && !frame.topic && !THIN.test(s) && works(s)) return { text: s, used: [] };
  const own = special(ctx);
  const shape = own ? ctx.shape : 'general';
  const out = own ?? general(ctx);
  if (!out) return null;
  if (out.why) return { why: out.why === true ? whyNot(b) : out.why, sure: !!own };
  const asked = out.text ?? say(out.m);
  if (!asked) return { why: whyNot(b) };
  return { text: asked, shape, sure: !!own || !!out.sure, used: [...new Set(out.used ?? usedOf(out.m, out.d ?? {}))].filter(Boolean) };
}

/** The same, for whoever only wants the question: { text, used } or null. */
export function applyFrame(text, frame, book, works = null) {
  const r = follow(text, frame, book, works);
  return r && !r.why ? r : null;
}

/** Nothing but a day, a name or a number: only means something with the question before. */
const THIN = /^(?:\S+|(?:in|on|the|last|this|since) .{1,18})$/i;
const only = (b, over = {}) => ({ ...b, ...over });
/** The day a frame is about: its date, the start of its "since", or the one date in the answer. */
function dayOf(b, f) {
  if (!b.time?.event && (b.time?.kind === 'point' || b.time?.since)) return b.time.from;
  const dates = [...new Set(f.values.filter((v) => v.unit === 'date').map((v) => v.v))];
  return dates.length === 1 ? dates[0] : null;
}
const jan1 = (t) => new Date(new Date(t).getFullYear(), 0, 1).getTime();
const spanWords = (from, to) => `from the start of ${noComma(dateLabel(from))} to ${noComma(dateLabel(to))}`;
const mainUsd = (f) => f.values.find((v) => v.unit === 'usd')?.v ?? null;
const reads = (m, book) => (m.when ? { ...m, time: readQuestion(`dividends ${m.when}`, book).time } : m);

/** Follow-ups with a shape of their own. Null: none of these. */
function special(ctx) {
  const { s, b, f, book, lead, righted, works } = ctx;
  let m;
  // "What about ETFs" isn't "what ETFs".
  const low = s.toLowerCase().replace(/^(?:what|how) about (?=\S)/, '').replace(/\b(?:actually|really|still|just|(?<!\b(?:break|breaking|to|get|be|me) )even|exactly|roughly|about|though|tho|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
  // A time that wasn't understood is never swapped for the usual one.
  const again = (over, used) => (b.lostTime && !b.time && !f.answered && !over.when && !['nextdiv', 'lastdiv'].includes(over.topic) ? { why: true } : { m: only(b, over), d: over, used });

  const other = shapeOf(low, { b, f, book, say, ifSaid, modelOf, set: (name) => { ctx.shape = name; } });
  if (other) return other;

  // ---- A number for the what-if: "20", "what about 50%", "make it 200" ----
  ctx.shape = 'number-if';
  const number = low.replace(/^(?:what|how) about /, '').replace(/\b(?:[a-z]+)\b(?=(?: percent| shares?| of (?:it|them)| more| instead)?$)/, (w) => SMALL[w] ?? w);
  if ((m = number.match(NUM_ONLY)) && b.move && b.move.kind !== 'unknown' && (b.move.num || b.move.pct != null)) {
    const scale = { k: 1e3, thousand: 1e3, grand: 1e3, m: 1e6, mil: 1e6, million: 1e6 }[m[3]] ?? 1;
    const v = Number(m[2].replace(/,/g, '')) * scale;
    const unit = m[1] || /dollar|buck/.test(m[3] ?? '') ? 'usd' : /share/.test(m[3] ?? '') ? 'shares' : /%|percent/.test(m[3] ?? '') ? 'pct' : null;
    if (b.move.pct != null) { if (unit && unit !== 'pct') return { why: true }; const pct = Math.sign(b.move.pct || -1) * v; return done({ ...b.move, pct }); }
    if (unit === 'pct' || (unit && unit !== b.move.num.unit && b.move.kind !== 'buy')) return { why: true };
    return done({ ...b.move, num: { v, unit: unit ?? b.move.num.unit } });
  }
  function done(move) { const x = only(b, { move, topic: b.topic === 'cost' || b.topic ? b.topic : null }); const t = say(x) ?? ifClause(move); return { text: t, used: [x.syms?.length ? joinAnd(x.syms) : null, 'the “what if”'].filter(Boolean) }; }

  // "65k?", after "how far am I from 60k".
  if (m && !b.move && f.amounts?.length === 1 && !b.last && f.intent && !['cash', 'last-trade'].includes(f.intent)) {
    const was = f.amounts[0];
    const unit = m[1] || /dollar|buck/.test(m[3] ?? '') ? 'usd' : /share/.test(m[3] ?? '') ? 'shares' : /%|percent/.test(m[3] ?? '') ? 'pct' : null;
    if (unit && unit !== was.unit && was.unit !== 'plain') return { why: true };
    let v = Number(m[2].replace(/,/g, '')) * ({ k: 1e3, thousand: 1e3, grand: 1e3, m: 1e6, mil: 1e6, million: 1e6 }[m[3]] ?? 1);
    // "60k", then "70": thousands too.
    if (!m[3] && !m[1] && v < 1000 && was.v >= 1e4) v *= 1000;
    const t = f.text.replace(/\$?\d[\d,]*(?:\.\d+)?(?: ?(?:k|m|mil|million|thousand|grand)\b)?/i, (x) => (/^\$/.test(x) || was.unit !== 'pct' && v >= 1000 && was.unit !== 'shares' ? `$${plainNumber(v)}` : plainNumber(v)));
    return t === f.text ? { why: true } : { text: t, used: ['the rest of the question'] };
  }

  // ---- The figure: "in percent?", "as a percentage", "$ wise" ----
  ctx.shape = 'figure';
  if ((m = low.match(/^(?:(?:how much|what)(?:'s| is| was| would)?(?: (?:that|it|this))?(?: be)? )?(?:in|as)(?: an?| the)? (percent(?:age)?s?|%|dollars?(?: terms| amount)?|\$|usd|money|actual dollars)$/)) || (m = low.match(/^(percent(?:age)?|%|dollars?)$/)) || (m = low.match(/^(\$|%|dollars?|percent)[ -]?wise(?:,? not (?:%|\$|percent|dollars))?$/))) {
    const figure = /^(?:p|%)/.test(m[1]) ? 'pct' : 'usd';
    if (!b.topic) return { why: true };
    const x = only(b, { figure });
    const t = b.move ? f.text : say(x) ?? null;
    return t ? { text: t, used: usedOf(x, { figure }) } : f.answered ? { text: `${f.text} in ${figure === 'pct' ? 'percent' : 'dollars'}`, used: [] } : { why: true };
  }

  // ---- Yield, on what was paid ----
  ctx.shape = 'yield-on-paid';
  if (/^(?:on|against|over|vs|versus) (?:what i (?:have )?paid(?: for (?:it|them))?|(?:my |the )?cost(?: basis)?|my average(?: cost)?)$/.test(low)) return b.topic === 'yield' && !b.unsure ? again({ topic: 'oncost' }) : b.topic === 'gain' && !b.time ? { text: f.text, used: [] } : { why: true };
  // ---- Higher or lower than it was then ----
  ctx.shape = 'higher-lower-than';
  if (/^(?:(?:is|was) (?:it|that) |(?:it|that)(?:'s| is| was) )?(?:(?:more|less|higher|lower|up|down|better|worse) now(?: or (?:less|more|higher|lower|up|down|not))?|now (?:more|less|higher|lower|up|down)(?: or (?:less|more|higher|lower|up|down))?|(?:higher|lower|up|down|more|less) or (?:lower|higher|down|up|less|more) (?:now|since(?: then)?))$/.test(low)) {
    const from = dayOf(b, f);
    if (from == null || b.group || b.cash || b.syms?.length > 1) return { why: true };
    const one = f.sym ?? b.syms?.[0] ?? null;
    return { text: one ? `how much did ${one} change ${sinceDay(from)}` : `how did my account do ${sinceDay(from)}`, used: [one ?? 'your account', sinceDay(from)] };
  }
  // ---- More than half ----
  ctx.shape = 'more-than-half';
  if ((m = low.match(/^(?:is|are) (?:that|it|those|they|these)(?: (?:all )?together)? (more|less|over|under|above|below)(?: than)? (half|a (?:quarter|third)|\d+ ?%|\d+ percent)(?: of (?:it|everything|my (?:account|portfolio|money)|the (?:account|portfolio|whole(?: thing)?)))?$/)) && b.topic === 'value' && (has(b.syms) || b.group) && !b.time && !b.move) return again({ figure: 'pct' });

  // ---- Overall, in total ----
  ctx.shape = 'overall-total';
  if (/^(?:overall|in total|all time|all together|altogether|in all|total|(?:the )?total|since i (?:bought|got|started|opened)(?: (?:it|them))?|ever|lifetime|from the (?:start|beginning))$/.test(low) || (righted && /^over ?all$/.test(low))) {
    if (!b.topic) return b.time || has(b.syms) ? { why: true } : null;
    if (b.topic === 'gain' && b.time && b.group) return { why: true };
    if (b.topic === 'gain' && b.time) return again({ time: null, when: null }, [...(has(b.syms) ? [joinAnd(b.syms)] : [])]);
    if (FLOW.has(b.topic) && !has(b.syms) && /total|all together|altogether|in all/.test(low)) return { text: say(b) ?? f.text, used: [b.when] };
    if (FLOW.has(b.topic) && b.time) { const x = only(b, { time: null, when: 'all time' }); return { m: x, d: x }; }
  }

  // ---- Sums: "sum of the two", "total for those three", "both together" ----
  ctx.shape = 'sums';
  if ((m = low.match(/^(?:(?:what(?:'s| is)|how much (?:is|are)|give me) )?(?:the )?(?:(?:sum|total|combined)(?: (?:value|cost|amount|worth))?(?: (?:of|for|on|from))? ?)?((?:those |these |all |the )*(?:two|three|four|five|[2-5]|both|them|those|these|them all|everything)?(?: of them)?)(?: (?:together|combined|in total|summed|added up|added together))?$/)) && /sum|total|together|combined|added/.test(low) && m[1].trim()) {
    const who = pointed(/\b(?:two|both|three|four|five|[2-5])\b/.test(m[1]) ? 'count' : 'many', m[1], b, f, book);
    if (!who || !b.topic) return { why: true };
    if (FLOW.has(b.topic) && b.topic !== 'dividend') return { text: f.text, used: [b.when] };
    const x = only(b, { ...who, group: who.group ?? null, end: null, side: null, each: false, move: null });
    const more = (f.also ?? []).map((topic) => say(only(x, { topic }))).filter(Boolean);
    const t = say(x);
    return t ? { text: [...more, t].join('? '), used: [who.syms ? joinAnd(who.syms) : `your ${NAMES[who.group]}`, x.when] } : { why: true };
  }

  if (/^(?:and )?(?:add|sum) (?:them|those|these|both|it|the two)(?: all)?(?: up| together)?$|^(?:what|how much) (?:do|does|did|would) (?:they|those|these|them|all of them|it|that)(?: all)? (?:add up to|come to|total|amount to|make)(?: (?:together|in total|altogether|in all))?$/.test(low)) {
    if (f.answered && FLOW.has(b.topic) && !(f.seen.length > 1 && b.syms?.length === 1)) return { text: f.text, used: [b.when] };
    const all = b.syms?.length > 1 ? b.syms : f.list.length > 1 && !has(b.syms) ? f.list : f.seen.length > 1 ? f.seen : null;
    const x = all && b.topic && !b.move ? only(b, { syms: all, group: null, end: null, side: null, each: false, figure: null }) : null;
    return x && say(x) ? { m: x, d: {} } : { why: true };
  }

  // ---- One by one, by month, a month ----
  ctx.shape = 'by-by-month';
  if (/^(?:(?:can you )?(?:split|break)(?: (?:it|that|them))? (?:out|down|up)? ?)?(?:by month|month by month|per month each|each month|(?:it |that )?out by month|which months?)$/.test(low) && FLOW.has(b.topic)) return again({ byMonth: true, monthly: false, each: false, end: null, last: false });
  if (/^(?:(?:as|on|what(?:'s| is)|how much(?: is)?)(?: (?:that|it))? ?)?(?:an? )?(?:(?:on |the )?average(?: then)?,? ?)?(?:monthly(?: figure| amount| average| number)?|per month|a month|each month(?: on average)?|by the month)(?: on average|,? average)?$/.test(low) && ['dividend', 'deposit', 'yield', 'interest', 'withdraw'].includes(b.topic)) return b.topic === 'yield' ? (has(b.syms) || b.unsure ? { why: true } : { text: 'how much do i get in dividends a month', used: ['your dividends'] }) : again({ monthly: true, byMonth: false, each: false, end: null, last: false });
  if (/^(?:(?:list|show|itemi[sz]e|give me|name) (?:them|it|those|each|all)(?: (?:one by one|out|separately|individually))?(?: with (?:the |their )?dates?)?|(?:list(?:ed)? )?with (?:the |their )?dates?|one by one|each(?: one)?|itemi[sz]ed|individually|separately|by (?:holding|stock|company)|broken down|list|a list|(?:which|what) (?:dates|days))$/.test(low)) {
    if (['deposit', 'withdraw', 'interest', 'buy', 'sell', 'trade'].includes(b.topic)) return again({ each: true, last: false, end: null });
    if (b.topic === 'dividend' && !has(b.syms)) return /date/.test(low) ? { why: true } : again({ payers: true, end: null });
    if (b.topic === 'gain' && !has(b.syms) && !b.side) return again({ each: true, end: null });
    if (b.topic === 'value' && !has(b.syms) && !b.move && !b.time) return b.group ? { text: `what ${NAMES[b.group]} do i have`, used: [`your ${NAMES[b.group]}`] } : { text: 'value of each holding', used: [] };
    if (f.answered && (f.list.length > 1 || (has(b.syms) && b.syms.length > 1))) return { text: f.text, used: [] };
  }
  if (/^(?:broken down |split |divided )?by (?:group|type|class|stocks?,? (?:etfs?|funds?),?(?: and)? crypto)$/.test(low) && b.topic === 'value' && !has(b.syms) && !b.move && !b.time) return { text: 'split of my portfolio', used: [] };

  // ---- "And the ones that are down?" ----
  ctx.shape = 'ones-are-down';
  if ((m = low.match(/^(?:what about )?(?:the |those |which )?(?:ones|others|holdings|stocks|losers|winners)(?: (?:that|which))?(?:'s|'re| are| is| went| have gone)? ?(up|down|green|red|in the (?:green|red)|losing|winning)?(?: ones)?$/)) && (m[1] || /losers|winners/.test(low)) && b.topic === 'gain' && !has(b.syms) && !b.move) return again({ side: /down|red|los/.test(m[1] ?? low) ? 'down' : 'up', end: null, each: false });

  // ---- All of it, half of it, after selling part ----
  ctx.shape = 'all-half-after';
  if (b.move?.kind === 'sell' && (m = low.match(/^(?:what if i sell |only |if i (?:only )?sell )?(?:(all|everything|the lot|the whole thing|the whole lot)|(half))(?: of (?:it|them|that))?$/))) return { m: only(b, { move: { ...b.move, num: null, half: !!m[2] }, topic: b.topic ?? 'get' }), d: {}, used: [has(b.move.syms) ? joinAnd(b.move.syms) : null] };
  // "How much would I get for it": if it were sold.
  if (!b.move && f.sym && /^(?:(?:how much|what) would (?:i|that|it) (?:get|fetch|bring(?: in)?|make)(?: (?:for|from) (?:it|them|that|those|all of (?:it|them)))?|if i sold (?:it|them)(?: all)?)$/.test(low)) return { text: `if i sell all my ${f.sym} how much do i get`, used: [f.sym] };

  // ---- "Which companies", "from who" ----
  ctx.shape = 'which-companies-from';
  if (/^(?:from |by |of )?(?:who|whom|which|what)(?: (?:ones?|stocks?|company|companies|holdings?|funds?|etfs?|names))?(?: (?:were|was|are|is) (?:they|it|that|those))?$/.test(low) && !/^(?:what|which)$/.test(low)) {
    if (b.lostTime) return { why: true };
    if (b.topic === 'dividend' && !has(b.syms) && !b.group && !b.time?.future) return again({ payers: true, end: null, monthly: false, byMonth: false });
    if (f.answered && (f.list.length || has(b.syms))) return { text: f.text, used: [b.when] };
    if (!/^(?:from |by )?(?:who|whom|which one|what one)$/.test(low)) return { why: true };
  }

  // ---- "By how much together", "how much more": the answer said so ----
  ctx.shape = 'answer-said-so';
  if (/^(?:by )?how much(?: (?:more|less|better|worse|higher|lower))?(?: (?:together|in total|in all|combined|altogether))?(?: is (?:that|it))?$/.test(low) && /^by|more|less|better|worse|higher|lower/.test(low) && f.answered && b.topic !== null) return { text: b.side && b.topic === 'gain' ? say(b) ?? f.text : f.text, used: [b.when] };

  // ---- The highest or lowest it has been ----
  ctx.shape = 'highest-lowest-has';
  if ((m = low.match(/^(?:what(?:'s| is| was) )?(?:the |its |my )?(lowest|highest|high|low|peak)(?: (?:it|that|its|it's|i|i've)(?:'s| has| is| have)?(?: ever)?(?: been)?| ever| point| price)?$/)) && (f.sym || !has(b.syms)) && !b.group && !b.move && ['value', 'price', 'gain', 'high', 'low', 'avgcost', 'shares'].includes(b.topic) && !b.end && (!b.side || ['high', 'low'].includes(b.topic))) return { m: { topic: /low/.test(m[1]) ? 'low' : 'high', syms: f.sym ? [f.sym] : [], time: periodFor('high', b) ? b.time : null, when: periodFor('high', b) ? b.when : null }, d: {} };

  // ---- How often, how much a year, when last ----
  ctx.shape = 'often-much-year';
  if (/^(?:does|do|is|are) (?:it|they|that)(?: (?:pay|paid|paying|pays))?(?: me)? (?:(?:every|each|per|a|once a) (?:month|quarter|year)|monthly|quarterly|yearly)$|^how often(?: (?:is that|does it|do they)(?: pay)?(?: me)?)?$/.test(low)) return f.sym ? { text: `how often does ${f.sym} pay dividends`, used: [f.sym] } : { why: true };
  if (/^(?:(?:and |so )?how much(?: is (?:that|it)| does (?:it|that) (?:pay|come to|make))?(?: me)? )?(?:a|per|each|every) year$|^(?:yearly|annually)$/.test(low) && ['dividend', 'nextdiv', 'lastdiv', 'yield'].includes(b.topic)) return f.sym ? { m: { topic: 'yield', syms: [f.sym] }, d: {} } : { why: true };
  if (/^when (?:was|were|is|did i(?: do (?:it|that))?)? ?(?:the |my |it )?(?:last|latest|most recent)(?: (?:time|one|payment|payout|dividend|deposit))?$/.test(low) && ['deposit', 'withdraw', 'buy', 'sell', 'trade', 'dividend', 'lastdiv'].includes(b.topic)) return b.topic === 'dividend' ? again({ topic: 'lastdiv', time: null, when: null, end: null, payers: false }) : again({ last: true, lastN: null, time: null, when: null, end: null, each: false, monthly: false, byMonth: false });

  // ---- The day, week or month before it ----
  ctx.shape = 'day-week-month';
  if ((m = low.match(/^(?:what about |how about )?(?:in |on )?(?:the )?(day|week|month|quarter|year) before(?: (?:that|it))?$/)) && b.time && b.topic && !b.time.event) {
    const unit = b.time.kind === 'point' ? 'day' : b.time.unit;
    if (unit !== m[1] || b.time.future || b.time.rolling) return { why: true };
    const [from, to] = calendar(b.time.from - 1, unit);
    const when = unit === 'day' ? onDay(from) : unit === 'month' ? `in ${new Date(from).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).replace(',', '')}` : unit === 'year' ? `in ${new Date(from).getFullYear()}` : spanWords(from, to);
    const x = reads(only(b, { when }), book);
    return { m: x, d: { when }, used: [has(b.syms) ? joinAnd(b.syms) : null, when] };
  }

  // ---- With what cash there is ----
  ctx.shape = 'with-cash-there';
  if ((m = low.match(/^(?:can|could|would) i (?:buy|get|afford) (.+?) (?:with|for|out of|using) (?:it|that|this|them)$/)) && b.cash && !b.time) return { text: `can i afford ${m[1]}`, used: ['your cash'] };

  // ---- A gain with the dividends in it ----
  ctx.shape = 'gain-with-dividends';
  if (/^with (?:the |my |its )?(?:dividends?|payments|payouts)(?: (?:it|they) (?:has |have )?paid(?: me)?| included| too)?$/.test(low) && b.topic === 'gain') return { why: 'I don’t add dividends into your return. Ask for each on its own.' };

  // ---- After trades or money moved: its price, its total ----
  ctx.shape = 'after-trades-money';
  if (f.answered && ['buy', 'sell', 'trade'].includes(b.topic) && /^(?:(?:at|for) )?(?:what |which |the )?prices?$/.test(low)) return b.last ? { text: f.text, used: [] } : again({ each: true, end: null });
  if (f.answered && FLOW.has(b.topic) && /^(?:(?:the )?(?:total|amount)|how much (?:was|is|were|are) (?:it|that|they|those)(?: (?:in total|altogether|for))?)$/.test(low)) return { text: f.text, used: [b.when] };
  if (/^(?:so )?net$/.test(low) && ['deposit', 'withdraw'].includes(b.topic)) return { text: `net deposits${b.when ? ` ${b.when}` : ' this year'}`, used: [b.when] };
  if (f.sym && /^when did i (?:buy|get|sell)(?: (?:it|them|that|those))?$/.test(low)) return { text: `when did i ${/sell/.test(low) ? 'sell' : 'buy'} ${f.sym}`, used: [f.sym] };
  // ---- "How's that done lately" ----
  ctx.shape = 's-done-lately';
  if (/^how(?:'s|s| is| has| have| are| did| do| does)? (?:it|that|they|those|this|that one) (?:been )?(?:done|doing|do|performed|performing|perform|fared|going|held up)(?: (?:lately|recently|so far|for me))*$/.test(low) && !(b.time && b.topic === 'gain') && !b.move) { const who = has(b.syms) ? b.syms : f.sym ? [f.sym] : null; return who ? { text: who.length === 1 ? `how is ${who[0]} doing` : `how much am i up on ${joinAnd(who)}`, used: [joinAnd(who)] } : b.group ? { text: `how are my ${NAMES[b.group]} doing`, used: [`your ${NAMES[b.group]}`] } : { why: true }; }
  // ---- Selling it ----
  ctx.shape = 'selling';
  if (f.sym && !b.move && /^(?:sell|dump|get rid of|unload|liquidate|cash out) (?:it|them|that|those|all of it|all of them|it all|them all|the lot|everything)(?:,? (?:how much|what)(?: (?:do|would|will|does) (?:i|that) (?:get|make|have|bring in))?(?: is that)?)?$/.test(low)) return { text: `if i sell all my ${f.sym} how much do i get`, used: [f.sym] };
  // ---- What it is of the stocks, or of all of it ----
  ctx.shape = 'stocks-all';
  if ((m = low.match(/^(?:(?:as |and )?(?:a |the )?|(?:what|how big a) )(?:share|percent(?:age)?|part|%|portion|proportion|slice)(?: (?:is (?:it|that)))? of (?:my |the |all my )?(?:whole |entire |total )?(stocks|etfs|funds|crypto|account|portfolio|total|money|everything)$/)) && !b.move && !b.time) {
    const who = has(b.syms) ? b.syms : f.sym ? [f.sym] : null;
    const all = /account|portfolio|total|money|everything/.test(m[1]);
    if (who && all) return { m: { topic: 'value', syms: who, figure: 'pct' }, d: {} };
    if (who?.length === 1) return { text: `how much of my ${m[1] === 'stocks' ? 'individual stocks' : m[1]} is ${who[0]}`, used: who };
    if (all && b.group) return { m: { topic: 'value', syms: [], group: b.group, figure: 'pct' }, d: {} };
    if (all && b.cash) return { m: { topic: 'value', syms: [], cash: true, figure: 'pct' }, d: {} };
    return { why: true };
  }
  if (/^(?:vs\.?|versus|against|compared? (?:to|with)) (?:my |the )?(?:targets?|goal|plan)$/.test(low) && b.topic === 'value' && (b.cash || b.group) && !b.time && !b.move) return { m: { topic: 'target', syms: [], cash: b.cash, group: b.group }, d: {} };
  if ((m = low.match(/^(?:is (?:that|it) )?enough (?:for|to buy) (.+)$/)) && b.cash && !b.time && !b.move && !/^(?:it|that|this|them)$/.test(m[1])) return { text: `can i afford ${m[1]}`, used: ['your cash'] };
  if (/^(?:how much )?(?:profit|gain|loss|up|down|made)(?: (?:is that|do i make|have i made|am i))? (?:per|a|for each|each) (?:share|unit|coin)$/.test(low) && f.sym && !b.move && !(b.time && b.topic === 'gain')) return { text: `gain per share on ${f.sym}`, used: [f.sym] };
  // ---- Another name, for a share of the gains or a comparison ----
  ctx.shape = 'another-name-share';
  if (low.split(' ').length <= 4 && ['gain-share', 'versus'].includes(f.intent)) {
    const one = modelOf(low.replace(/^(?:what about|how about|and) /, ''), book);
    if (f.intent === 'gain-share' && has(one.syms) && !one.topic && !one.time) return { text: `what percent of my gains is from ${joinAnd(one.syms)}`, used: ['your gains'] };
    if (f.intent === 'gain-share' && one.q.has('LOSS', 'WORSTS')) return { why: true };
    if (f.intent === 'versus' && one.syms.length === 1 && !one.topic && !one.time && b.when && b.syms?.length === 1) return { text: `how did my account do ${b.when} vs ${one.syms[0]}`, used: ['your account', b.when] };
  }
  if (/^(?:which|what|who)(?: (?:one|company|stock|holding|fund))?(?: (?:did|paid|gave|was|is))?(?: me)? (?:the )?(most|least)$/.test(low)) {
    if (b.topic === 'dividend' && !b.lostTime) return again({ end: /least/.test(low) ? 'worst' : 'best', payers: true, syms: [], group: null, monthly: false });
    if (b.topic !== 'gain' || has(b.syms)) return { why: true };
  }

  // ---- Which one did that ----
  ctx.shape = 'which-did';
  if (!b.byDay && /^(?:which|what)(?: (?:one|ones|stock|stocks|holding|holdings))? (?:did|caused|drove|is behind|was behind) (?:that|it|this|most of (?:it|that))$/.test(low)) return b.topic === 'gain' && !has(b.syms) && !b.cash ? { text: `what moved my account${b.when ? ` ${b.when}` : ' today'}`, used: [b.when] } : { why: true };
  // ---- So many of them ----
  ctx.shape = 'so-many-them';
  if (f.sym && !b.move && (m = number.match(/^(\d[\d,]*(?:\.\d+)?) (?:of (?:those|them|these|it)|shares(?: of (?:it|them))?)$/)) && ['price', 'value', 'shares', 'gain', 'avgcost'].includes(b.topic) && !b.time) return { text: `how much is ${m[1]} shares of ${f.sym}`, used: [f.sym] };
  if (/^how many(?: shares| units| coins)? (?:did|does|would|will) (?:that|it) (?:get|buy|make|come to|give)(?: me)?$/.test(low)) return ['buy', 'trade'].includes(b.topic) && f.answered ? { text: f.text, used: [b.when] } : { why: true };
  // ---- How much of a holding an amount buys: "how much SCHD is that" ----
  ctx.shape = 'much-holding-amount';
  if ((m = low.match(/^(?:so )?how (?:much|many)(?: shares| units)?(?: of)? (.+?) (?:is|would|does|will|for|(?:can|could|would) i (?:buy|get|have) (?:with|for)) (?:that|it|this)(?: (?:buy|get|be|make)(?: me)?)?$/)) || (m = low.match(/^how much (?:can|could|would) i (?:put|get) (?:in|into|of) (.+?) with (?:that|it|this)$/))) {
    const one = modelOf(m[1], book);
    if (one.syms.length === 1 && !one.unsure) {
      const n = f.amounts?.length === 1 && ['usd', 'plain'].includes(f.amounts[0].unit) && !f.answered ? f.amounts[0].v : f.answered && (b.cash || b.move?.kind === 'sell' || FLOW.has(b.topic)) ? mainUsd(f) : null;
      if (b.move?.kind === 'sell' && b.move.syms?.length === 1 && !b.move.num && !b.move.half) return { m: { topic: 'shares', move: { kind: 'swap', from: b.move.syms[0], to: one.syms[0], syms: [one.syms[0]] } }, d: {}, used: [ifSaid(b.move)] };
      return n > 0 ? { text: `how much ${one.syms[0]} can i buy with $${plainNumber(n)}`, used: [money(n)] } : { why: true };
    }
  }
  if (f.intent && /^(?:what|how much) (?:would|will|do|could) i (?:get|make|have) (?:for|from|by|if i) (?:selling|sell|sold) (?:it|them|those|that|these)(?: all)?$/.test(low) && !b.move) { const who = pointed(/\b(?:it|that)\b/.test(low) ? 'one' : 'many', 'them', b, f, book); return who?.syms ? { m: { topic: 'get', move: { kind: 'sell', syms: who.syms, num: null } }, d: {}, used: [joinAnd(who.syms)] } : { why: true }; }
  // ---- The next day, week or month ----
  ctx.shape = 'next-day-week';
  if ((m = low.match(/^(?:what about |how about )?(?:in |on )?(?:the )?(?:(?:next|following) (day|week|month)|(day|week|month) after(?: (?:that|it))?)$/)) && b.time && b.topic && !b.time.event && !b.time.future && f.answered) {
    const unit = b.time.kind === 'point' ? 'day' : b.time.unit;
    const [from, to] = unit ? calendar((b.time.calendarTo ?? b.time.to) + 1, unit) : [];
    if (unit !== (m[1] ?? m[2]) || b.time.rolling || from > book.now) return { why: true };
    const when = unit === 'day' ? onDay(from) : unit === 'month' ? `in ${new Date(from).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).replace(',', '')}` : spanWords(from, Math.min(to, book.now));
    return { m: reads(only(b, { when }), book), d: { when }, used: [has(b.syms) ? joinAnd(b.syms) : null, when] };
  }
  // ---- The other way: "down 15%" after "up 15%" ----
  ctx.shape = 'other-way-after';
  if (b.move?.pct != null && (m = low.match(/^(?:what if )?(?:it )?(?:(?:goes|is|went|go) )?(up|down|drops?|falls?|rises?|gains?|loses?)(?: by)? (\d+(?:\.\d+)?) ?(?:%|percent)$/))) return done({ ...b.move, pct: (/^(?:up|ris|gain)/.test(m[1]) ? 1 : -1) * Number(m[2]) });
  // ---- For another number of years ----
  ctx.shape = 'another-number-years';
  if (f.intent === 'what-if-growth' && (m = number.match(/^(?:over |in |for |after )?(\d{1,2}) years?$/)) && /\b\d{1,2} years?\b/i.test(f.text)) return { text: f.text.replace(/\b\d{1,2} years?\b/i, `${m[1]} years`), used: ['the rate'] };
  // ---- The last one, the first one ----
  ctx.shape = 'last-first';
  if (/^(?:the |my )?(?:last|latest|most recent)(?: one)?$/.test(low) && ['deposit', 'withdraw', 'buy', 'sell', 'trade', 'dividend'].includes(b.topic)) return b.topic === 'dividend' ? again({ topic: 'lastdiv', time: null, when: null, end: null, payers: false, monthly: false }) : again({ last: true, lastN: null, time: null, when: null, end: null, each: false, monthly: false, byMonth: false });
  // ---- The difference of the last two things asked of a holding ----
  ctx.shape = 'difference-last-two';
  if (/^(?:(?:what(?:'s| is) )?the )?(?:difference|gap)$/.test(low)) return f.sym && !b.time && !b.move && ['price', 'avgcost'].includes(b.topic) ? { text: `how far is ${f.sym} from my cost`, used: [f.sym] } : { why: true };
  // ---- All but one of them ----
  ctx.shape = 'all-but-them';
  if (b.syms?.length > 1 && !b.move && (m = low.match(/^(?:minus|without|excluding|except(?: for)?|not counting|less|but not|leaving out) (.+)$/))) { const out = modelOf(m[1], book); const rest = b.syms.filter((x) => !out.syms.includes(x)); return has(out.syms) && !out.unsure && rest.length && rest.length < b.syms.length ? { m: only(b, { syms: rest }), d: {} } : { why: true }; }
  // ---- What the answer already said ----
  ctx.shape = 'answer-already-said';
  if (f.answered && ((b.topic === 'nextdiv' && /^how much (?:will|would|is|does) (?:it|that)(?: (?:be|pay))?$/.test(low)) || (b.topic === 'target' && /^(?:by )?how (?:many|much)(?: dollars| money| points| percent)? (?:over|under|above|below|off)(?: (?:am i|is (?:it|that)))?$/.test(low)) || (b.side && /^(?:the )?(?:sum|total|in total|together|added up)$/.test(low)) || (FLOW.has(b.topic) && /^(?:the )?total (?:spent|paid|received|deposited|cost)$/.test(low)))) return { text: f.text, used: [b.when] };
  if (b.move?.kind === 'buy' && /^(?:how much|by how much)(?: (?:cash|money))? (?:am i )?short(?: am i)?$|^how much(?: cash| money)? short am i$/.test(low)) return { m: only(b, { topic: 'afford' }), d: {}, used: [ifSaid(b.move)] };
  if (/^(?:both |in total |all )?(?:in total |together )?(?:with|including|plus|counting) (?:my own|what i (?:hold|own)(?: directly| myself)?|the ones i own)$/.test(low) && b.topic === 'through' && f.sym) return { m: { topic: 'through', syms: [f.sym] }, d: {} };
  if (/^(?:so )?(?:that'?s |that is |which is )?(?:what|how (?:much|big)(?: a)?|as a) ?(?:percent(?:age)?|part|share|%)(?: of (?:the |my )?(?:total|account|portfolio|whole|everything|money))?(?: is (?:that|it))?$/.test(low) && b.topic === 'value' && !b.move && !b.time && (b.cash || b.group || has(b.syms))) return again({ figure: 'pct' });

  // ---- What it is above or below what was paid ----
  ctx.shape = 'above-below-paid';
  if (['avgcost', 'cost'].includes(b.topic) && f.sym && !b.time && /^(?:how (?:far|much)|what) (?:above|below|over|under|off)(?: (?:that|it))?(?: (?:is (?:it|that)|am i|are we))?(?: now)?$/.test(low)) return { text: `how far is ${f.sym} from my cost`, used: [f.sym] };
  // ---- What was behind the best or worst day ----
  ctx.shape = 'behind-best-worst';
  if (b.byDay && /^(?:what|who) (?:caused|moved|drove|was behind|did) (?:it|that|this)$|^what(?:'s| was| is) behind (?:it|that)$|^what happened$/.test(low)) { const at = dayOf({ time: null }, f); return at == null ? { why: true } : { text: `what moved my account ${onDay(at)}`, used: [onDay(at)] }; }
  // ---- Where they are now ----
  ctx.shape = 'where-they-are';
  if (/^(?:where|what) are (?:they|those|these|both)(?: (?:at|trading at))?(?: (?:now|today))?$/.test(low) && !b.move) { const two = b.syms?.length > 1 ? b.syms : f.seen.length > 1 ? f.seen : null; return two ? { text: `what are the share prices of ${joinAnd(two).replace(/, /g, ' and ')}`, used: [joinAnd(two)] } : { why: true }; }
  // ---- The same company in another fund ----
  ctx.shape = 'same-company-another';
  if (f.intent === 'inside-fund' && b.syms?.length === 2 && (m = low.match(/^(?:and |what about )?(?:in |of )?(.+)$/))) { const one = modelOf(m[1], book); if (one.syms.length === 1 && !one.topic && !one.time) return { text: `how much ${b.syms.find((x) => book.held(x)?.kind !== 'etf') ?? b.syms[0]} is in ${one.syms[0]}`, used: [b.syms[0]] }; }
  // ---- All the cash into one ----
  ctx.shape = 'all-cash-into';
  if (b.cash && !b.time && !b.move && (m = low.match(/^(?:and |so )?(?:what )?if i (?:put|invest|invested|threw|stick) (?:it|that|all of it|it all|all that)(?: all)? (?:in|into) (.+)$/))) return { text: `if i put $${plainNumber(mainUsd(f) ?? 0)} into ${m[1]}`, used: ['your cash'] };

  // ---- "How much from Microsoft", after dividends ----
  ctx.shape = 'after-dividends';
  if ((m = low.match(/^how much (?:from|via) (?:my )?(.+)$/)) && ['dividend', 'nextdiv'].includes(b.topic) && !b.lostTime) {
    const one = modelOf(m[1], book);
    if ((has(one.syms) || one.group) && !one.topic && !one.time && !one.unsure) return again({ syms: one.syms, group: one.group, end: null, payers: false, figure: null, monthly: false, byMonth: false }, [b.when]);
  }

  // ---- What it is at ----
  ctx.shape = 'at';
  if (/^(?:what|where|how much)(?:'s|s| is| are)? (?:it|that|they|this)(?: (?:trading|selling|going))? (?:at|for)(?: (?:now|today|right now))?$|^where(?:'s|s| is) (?:it|that)(?: at)?(?: (?:now|today|right now))?$/.test(low) && f.sym) return { m: { topic: 'price', syms: [f.sym] }, d: {} };

  // ---- The next one, the one before ----
  ctx.shape = 'next-before';
  if (/^(?:(?:when|what)(?:'s|s| is| will)?(?: the| my| its)? )?(?:the )?next(?: one| payment| dividend| check| payout)?(?: be| due| is| (?:gonna |going to )?(?:arrive|come|pay|land)| coming)*$|^when (?:will|does|is)(?: the| my)? next(?: one| payment| dividend)? (?:arrive|come|coming|land|landing|due|be)(?: in)?$|^(?:the )?next(?: one)?,? when$|^when(?:'s|s| is| does| will)? (?:it|they|that one)(?: pay)? next$|^when (?:does|will) it pay(?: again| next)?$/.test(low)) {
    if (['dividend', 'nextdiv', 'lastdiv', 'yield', 'oncost'].includes(b.topic)) return again({ topic: 'nextdiv', time: null, when: null, end: null, payers: false, monthly: false, figure: null, group: null });
    if (b.topic === 'earnings') return again({ time: null, when: null });
    if (/pay/.test(low) && f.sym) return { m: { topic: 'nextdiv', syms: [f.sym] }, d: {} };
    if (/^(?:the )?next/.test(low)) return { why: true };
  }
  if (/^(?:the )?(?:one|ones) before(?: (?:that|those|it))?$|^before that(?: one)?$|^previous one$|^the previous(?: one)?$/.test(low) && b.last && ['buy', 'sell', 'trade', 'deposit', 'withdraw'].includes(b.topic)) return again({ lastN: (b.lastN ?? 1) + 1 });

  // ---- After it, before it, since then: a period from a day ----
  ctx.shape = 'after-before-since';
  const day = dayOf(b, f);
  const span = day == null && b.time?.kind === 'span' && !b.time.future && !b.time.event;
  if ((day != null || span) && (m = low.match(/^(?:(.*?)[\s,]+)?(since(?: then| that(?: day| date)?| it)?|from there|after(?: that(?: day| date)?| it| then)?|from then(?: on)?|before(?: that(?: day| date)?| it| then)|(?:up )?(?:un)?til then)(?:[\s,]+(?:this year|then))?$/)) && !/^(?:how long|how many days)/.test(low)) {
    const before = /before|til/.test(m[2]);
    const head = (m[1] ?? '').replace(/^(?:nothing|anything|any)$/, '').trim();
    const d = head ? modelOf(head, book) : null;
    if (d && (d.unsure || d.time || d.move || more(d))) return { why: true };
    const topic = d?.topic === 'cost' && /\bput in\b/.test(head) && !d.syms.length ? 'deposit' : d?.topic ?? b.topic;
    if (!topic || (topic === 'gain' && ['buy', 'sell', 'trade'].includes(b.topic) && !f.sym && !has(d?.syms) && !d?.group)) return { why: true };
    const at = !span ? day : before ? b.time.from : b.time.to + 1;
    if (before ? at <= jan1(at) : at > book.now) return { why: true };
    const when = before ? spanWords(jan1(at), at - 1) : sinceDay(at);
    if (before && !FLOW.has(topic)) return { why: true };
    // "How has it done since", after a sale or a buy of one holding.
    const who = d?.syms.length || d?.group ? { syms: d.syms, group: d.group } : FLOW.has(topic) && topic !== 'dividend' && !['buy', 'sell', 'trade'].includes(topic) ? { syms: [], group: null } : { syms: f.sym ? [f.sym] : b.syms ?? [], group: b.group };
    const x = reads({ topic: STATE.has(topic) ? 'gain' : topic, ...who, when, end: d?.end ?? null, each: d?.each ?? b.each, figure: null }, book);
    return { m: x, d: { syms: d?.syms }, used: [has(who.syms) && !d?.syms.length ? joinAnd(who.syms) : null, when] };
  }

  // ---- Now, after a day that has passed ----
  ctx.shape = 'now-after-day';
  if (/^(?:(?:how much|what) (?:is it|about) )?(?:right )?(?:now|today|currently|at the moment)(?:,? (?:less|more|higher|lower|up|down),?(?: or (?:less|more|higher|lower|up|down))?)?$/.test(low) && STATE.has(b.topic) && b.time?.kind === 'point' && !b.time.today && !b.time.future) return again({ time: null, when: null }, [has(b.syms) ? joinAnd(b.syms) : b.cash ? 'your cash' : 'your account']);

  // ---- Enough for it ----
  ctx.shape = 'enough';
  if (/^(?:(?:do|would|will) i (?:even )?have enough(?: cash| money| buying power| in there)?(?: (?:for|to (?:buy|do|cover|pay for)) (?:that|it|this|them|those|all that))?|(?:can|could) i (?:even )?afford (?:that|it|this|them|those)|(?:does|would|will) (?:my )?cash cover (?:that|it|this|them)|(?:is|do i have) (?:the |enough )?cash (?:enough )?(?:for (?:that|it|this|them))?|got enough(?: cash)?(?: for (?:that|it))?)$/.test(low)) {
    if (b.move?.kind === 'buy') return { m: only(b, { topic: 'afford' }), d: {}, used: [ifSaid(b.move).replace(/^with /, '')] };
    if (b.topic === 'price' && b.syms?.length === 1 && !b.time) return { m: { topic: 'afford', move: { kind: 'buy', syms: b.syms, num: { v: 1, unit: 'shares' } } }, d: {}, used: [`one share of ${b.syms[0]}`] };
    return { why: true };
  }

  // ---- "There", "to that", "at that price": the amount in the last question or its answer ----
  ctx.shape = 'amount-last-question';
  if (/\b(?:back )?(?:up |down )?(?:there|to that(?: price)?|at that price|to it)\b/.test(low) && /\b(?:if|goes|gets|go|get|drops|falls|rises|climbs|back|put|buy|at)\b/.test(low) && f.sym && (f.amounts?.length === 1 || ['high', 'low', 'price', 'avgcost', 'breakeven'].includes(b.topic))) {
    const v = ['high', 'low', 'price', 'avgcost', 'breakeven'].includes(b.topic) && f.answered ? (b.topic === 'breakeven' ? null : mainUsd(f)) : ['usd', 'plain'].includes(f.amounts[0]?.unit) ? f.amounts[0].v : null;
    if (v > 0 && /\b(?:goes|gets|go|get|drops|falls|rises|climbs)\b/.test(low)) return { text: `if ${f.sym} goes to $${plainNumber(v)} how much ${/\b(?:make|gain|up|profit)\b/.test(low) ? `would i be up on ${f.sym}` : /\b(?:lose|loss|down)\b/.test(low) ? 'do i lose' : 'is my account worth'}`, used: [f.sym, money(v)] };
    return { why: true };
  }

  // ---- "The Disney one, when was that" ----
  ctx.shape = 'disney-when';
  if ((m = low.match(/^(?:the |and the )?(?:one (?:of|for|in) )?([a-z.&' ]+?)(?: one)?,? when(?: (?:was|is) (?:that|it))?$/)) && ['buy', 'sell'].includes(b.topic)) {
    const one = modelOf(m[1], book);
    if (one.syms.length === 1 && !one.unsure) return { m: { topic: b.topic, syms: one.syms }, d: { syms: one.syms } };
  }

  // ---- "What about October", after which month paid the most: that month's dividends ----
  ctx.shape = 'after-which-month';
  if (f.intent === 'best-income-month') {
    const at = modelOf(low.replace(/^(?:what|how) about /, ''), book);
    if (at.time && !at.topic && !at.unsure) return { m: { topic: 'dividend', syms: b.syms, time: at.time, when: at.when }, d: { when: at.when }, used: ['dividends', b.syms?.[0]] };
  }

  // ---- "Which month was best", after dividends ----
  ctx.shape = 'after-dividends2';
  if ((m = low.match(/^(?:which|what|best|biggest|worst) month(?: (?:was|is|paid))?(?: (?:me )?(?:the )?(best|most|biggest|highest|worst|least|lowest))?$/)) && b.topic === 'dividend' && !b.group && !(b.syms?.length > 1)) return { text: `which month paid the ${/worst|least|lowest/.test(low) ? 'least' : 'most'} dividends${b.syms?.length ? ` from ${b.syms[0]}` : ''} this year`, used: ['dividends', b.syms?.[0]] };

  // ---- "Bottom 5", after the top 5 ----
  ctx.shape = 'after-top';
  if ((m = low.match(/^(?:the )?(top|bottom|best|worst|biggest|largest|smallest) (\d{1,2}|two|three|four|five|ten)(?: (?:stocks|holdings|ones))?$/)) && ['value', 'gain'].includes(b.topic) && !has(b.syms) && !b.move && !b.group) {
    const n = SMALL[m[2]] ?? m[2];
    const low5 = /bottom|worst|smallest/.test(m[1]);
    if (b.topic === 'value' && !/best|worst/.test(m[1])) return b.time ? { why: true } : { text: `${low5 ? 'smallest' : 'largest'} ${n} holdings`, used: ['your holdings by size'] };
    return { text: `${low5 ? 'worst' : 'best'} ${n} holdings${b.when ? ` ${b.when}` : ''}`, used: [b.when] };
  }

  // ---- The second one, after the largest ----
  ctx.shape = 'second-after-largest';
  if ((m = low.match(/^(?:the )?(?:(second|third|fourth|fifth|2nd|3rd|4th|5th)(?: (?:one|biggest|largest|place))?|runner[- ]?up|next (?:biggest|largest))$/)) && b.end === 'best' && b.topic === 'value' && !b.group) return { text: `${m[1] ?? 'second'} biggest holding`, used: ['your largest holdings'] };

  // ---- How far below it ----
  ctx.shape = 'far-below';
  if (['high', 'low'].includes(b.topic) && f.answered && /^(?:(?:how (?:far|much)|what|by how much)(?: am i| is it| are we| is that)? ?)?(?:%|percent)? ?(?:off|below|down|under|away|above|up|far)(?: from)?(?: (?:that|it|the high|there|then))?(?: (?:am i|are we|is it|is that))?(?: now)?$/.test(low)) return { text: f.text, used: ['the ' + (b.topic === 'high' ? 'high' : 'low')] };

  // ---- Part of it: "how much of that is profit", "how much came from deposits", "what % of that is NVDA" ----
  ctx.shape = 'part';
  if ((m = low.match(/^(how much|what (?:percent|percentage|%|part|share|portion)|%)(?: of (?:it|that))? (?:is|was|come|comes|came)(?: just| only)? (?:from|because of|due to) (?:my |the )?(.+)$/)) && !/^(?:it|that|this|them|those)$/.test(m[2])) return partOf(m[2], !/^how/.test(m[1]), { b, f, book, s });
  if ((m = low.match(/^(how much|what (?:percent|percentage|%|part|share|portion)|%) of (?:that|it|those|them|this|the total|the money) (?:is|are|was|were|come|comes|came|did|has|have)(?: (?:come|been))?(?: (?:just|only|really|from|my|in|the|to|due|because|of|own|through))* ?(.*)$/))) return partOf(m[2], !/^how/.test(m[1]), { b, f, book, s });

  // ---- The best or worst day of that time ----
  ctx.shape = 'best-worst-day';
  if ((m = low.match(/^(?:(?:what|which) (?:is|was) )?(?:my |the )?(best|worst) day$/) ?? low.match(/^(?:which|what) day (?:was|is|did)(?: the| my)? (best|worst)$/)) && b.topic === 'gain' && b.when && !has(b.syms) && !b.group) return { text: `${m[1]} day ${b.when}`, used: [b.when] };

  // ---- Which of the two ----
  ctx.shape = 'which-two';
  if (/^which(?: one| of (?:them|those|the two|these))?(?: is| are| has| have| did| does| was| pays?| paid| gives?| made| costs?| went)?(?: me)? .*\b(?:more|better|higher|bigger|larger|most|best|less|worse|lower|smaller|least|worst|ahead)\b|^which (?:pays|paid|made|is|did|has) (?:me )?(?:more|better|bigger|higher|less|worse|lower)$|^(?:the )?(?:better|best|worse|worst|bigger|biggest|smaller) (?:one )?of (?:the two|both|them|those)$/.test(low) && !b.move) {
    // After the best and the worst, "those" is more than the two that were named.
    const pair = b.syms?.length === 2 ? b.syms : f.seen.length === 2 && f.answered && !(b.syms?.length > 1) && !b.end && !/\b(?:own|have|hold)\b/.test(low) ? f.seen : null;
    const asks = modelOf(low.replace(/^which(?: one| of (?:them|those|the two|these))?/, 'which'), book).topic;
    const topic = /\bpa(?:ys?|id)\b/.test(low) ? 'dividend' : /\bworth\b/.test(low) ? 'value' : asks && asks !== 'value' ? asks : b.topic === 'nextdiv' ? 'dividend' : b.topic;
    if (pair && topic) {
      const when = periodFor(topic, b) ? b.when : null;
      const t = topic === 'gain' ? (when ? `${pair[0]} vs ${pair[1]} ${when}` : `is ${pair[0]} up more than ${pair[1]}`) : topic === 'value' ? (b.time && !/\bworth\b/.test(low) ? null : `is ${pair[0]} worth more than ${pair[1]}`) : say(reads({ topic, syms: pair, when }, book));
      return t ? { text: t, used: [joinAnd(pair), when] } : { why: true };
    }
  }

  // ---- How many ----
  ctx.shape = 'many';
  if (/^(?:(?:how many|number)(?: (?:of (?:them|those|units|shares|coins)|is (?:that|it)|are (?:that|those|there|they|these)|units|shares|coins|do i (?:have|own|hold|got)|have i got|did i get)){0,2}|how many shares (?:is|are|was|were) (?:that|it|those|they)|(?:share|unit) count)$/.test(low)) {
    if (['buy', 'sell', 'trade'].includes(b.topic) && /share|unit|coin/.test(low) && f.answered) return { text: f.text, used: [b.when] };
    if (has(b.syms) && !b.end) return b.move ? { why: true } : { m: { topic: 'shares', syms: b.syms, time: STATE.has(b.topic) ? b.time : null, when: STATE.has(b.topic) ? b.when : null }, d: {} };
    if (/share|unit/.test(low) && f.sym) return { m: { topic: 'shares', syms: [f.sym] }, d: {} };
    if (b.side) return { text: `how many ${b.group ? `of my ${NAMES[b.group]}` : 'holdings'} are ${b.side}${b.when ? ` ${b.when}` : ''}`, used: [b.when, b.side] };
    if (b.topic === 'value' && !b.move && !b.time) return { text: `how many ${b.group ? NAMES[b.group] : 'holdings'} do i have`, used: [b.group && `your ${NAMES[b.group]}`] };
    if (FLOW.has(b.topic) && b.topic !== 'dividend') return { text: `how many ${{ deposit: 'deposits', withdraw: 'withdrawals', buy: 'buys', sell: 'sales', trade: 'trades', interest: 'interest payments', lending: 'lending payments' }[b.topic]} did i make${b.when ? ` ${b.when}` : ' this year'}`, used: [b.when] };
  }

  // ---- What cash, or the amount just given, buys ----
  ctx.shape = 'cash-amount-just';
  if (/^with (?:the |my )?cash(?: i have)?(?: now| right now)?,? how (?:many|much)(?: (?:shares|of (?:it|them|those)))? (?:can|could) i (?:buy|get|afford)(?: with it)?$/.test(low)) { const one = f.sym ?? (b.syms?.length === 1 ? b.syms[0] : null); return one ? { text: `how much ${one} can i buy with my cash`, used: [one] } : { why: true }; }
  if (!/\bdid\b|\bfor the\b/.test(low) && (m = low.match(/^(?:(?:how (?:many|much)|max)(?: more)?(?: (?:shares|units|of (?:it|them|those)|coins))? ?(?:of )?(.*?) ?(?:can|could|would|will|do|does)? ?(?:i|that|it)? ?(?:buy|get|afford|shares?)?(?: me)?)(?: (?:with|w|for|using) (that|it|this|my cash|the cash(?: i have)?|my buying power|cash))?$/)) && /\b(?:buy|get|afford|max)\b/.test(low) && !b.move) {
    const named = m[1] ? modelOf(`how much ${m[1]} do i have`, book).syms : [];
    const sym = named.length === 1 ? named[0] : !m[1] ? f.sym ?? (has(b.syms) && b.syms.length === 1 ? b.syms[0] : null) : null;
    const cash = !m[2] || /cash|power/.test(m[2]);
    const sum = mainUsd(f);
    if (sym && cash) return { text: `how much ${sym} can i buy with my cash`, used: named.length ? [] : [sym] };
    if (sym && sum > 0 && !['price', 'high', 'low'].includes(b.topic)) return { text: `how much ${sym} can i buy with $${plainNumber(sum)}`, used: [money(sum), named.length ? null : sym] };
    if (m[2]) return { why: true };
  }

  // ---- Against another time or holding ----
  ctx.shape = 'against-another-time';
  if ((m = low.match(/^(?:how (?:does|do|did) (?:that|it|this|those|they) )?(?:(?:is|was|are) (?:that|it|this|those) )?(?:(more|less|better|worse|higher|lower|bigger|smaller|larger|up|down)(?: or (?:less|more|worse|better|lower|higher|down|up))? )?(?:than|vs\.?|versus|compared? (?:to|with)|against)(?: (?:in|it was|for|the one))? (.+)$/)) && b.topic && !b.move && !/target/.test(m[2])) return against(m[2], { b, f, book });

  // ---- Left out: deposits ----
  ctx.shape = 'left-out-deposits';
  if (/^(?:(?:minus|without|excluding|exclude|discounting|not counting|net of|ex|less|leaving out|leave out|taking out|take out|ignoring|w\/o|don't count|if (?:you|i) (?:ignore|take out|leave out|don't count))\s+)(?:(?:what|the money|the|my|any|new) )*(?:i )?(?:deposit(?:s|ed)?|deps|put in|added|new money|money|contributions)$/.test(low) && b.topic === 'gain' && b.time && !has(b.syms) && !b.group) return again({ netOfDeposits: true });
  if (/^(?:without|excluding|not counting|minus|ex|w\/o|leaving out) (?:the |my |any )?cash$/.test(low) && b.topic === 'value' && !has(b.syms) && !b.group && !b.move && !b.time) return again({ noCash: true, cash: false, figure: null });

  // ---- Through the funds, directly ----
  ctx.shape = 'through-funds-directly';
  if (/^(?:(?:if|when|once) (?:you|i|we) (?:count|include|add)|counting|including|with)(?: in)? (?:what(?:'s| is) (?:inside|in)(?: of)? )?(?:the|my|those|these)? ?(?:funds|etfs|fund part)(?: too)?$|^(?:through|inside|via) (?:the |my )?(?:funds|etfs)$|^direct(?:ly)?$|^counting (?:the )?(?:inside|insides)$/.test(low) && f.sym && ['value', 'shares', 'through'].includes(b.topic) && !b.move && !b.time) return { m: { topic: 'through', syms: [f.sym] }, d: {} };

  // ---- Per share ----
  ctx.shape = 'per-share';
  if (/^(?:(?:what(?:'s| is)|how much(?: is| was)?)(?: (?:that|it))? )?(?:per|a|for each|each) (?:share|unit|coin|one)$|^each$/.test(low) && has(b.syms) && !b.move) {
    if (b.topic === 'cost' || b.topic === 'avgcost') return again({ topic: 'avgcost', time: null, when: null });
    if (b.topic === 'value' || b.topic === 'shares') return again({ topic: 'price', figure: null });
    if (b.topic === 'gain' && !b.time && b.syms.length === 1) return { text: `gain per share on ${b.syms[0]}`, used: [b.syms[0]] };
    return { why: true };
  }
  return null;
}

/** "How much of that is X". */
function partOf(x, pct, { b, f, book }) {
  const who = has(b.syms) ? { syms: b.syms } : { group: b.group };
  if (/^(?:profit|profits|gains?|a gain|return|returns|made|money i made|growth)$/.test(x)) {
    if (b.move?.kind === 'sell') return { m: only(b, { topic: 'gain' }), d: {} };
    if (b.move || (b.time && b.topic !== 'gain')) return { why: true };
    if (!['value', 'shares', 'cost'].includes(b.topic) || b.cash) return { why: true };
    return { m: { topic: 'gain', ...who, figure: pct ? 'pct' : null }, d: {} };
  }
  if (/^(?:mine|me|(?:me )?(?:adding|putting in) (?:the )?money|(?:me )?depositing|(?:my |the )?(?:own )?contributions|money i added|what i added|money|deposits?|deposited|(?:money )?i (?:put in|deposited|added|paid|invested)|what i (?:put in|deposited|added|paid|invested)|new money|cost|market|price(?:s| moves| gains)?)$/.test(x)) {
    if (b.topic === 'gain' && b.time && !has(b.syms) && !b.group && !b.move) return { text: `how much of my gain ${b.when} is deposits`, used: [b.when] };
    if (b.topic === 'value' && !b.time && !b.move && !b.cash && !/market|price|deposit/.test(x)) return { m: { topic: 'cost', ...who }, d: {} };
    return { why: true };
  }
  if (x === 'cash' && b.topic === 'value' && !has(b.syms) && !b.group) return { m: only(b, { cash: true, figure: 'pct' }), d: { cash: true } };
  const d = modelOf(x, book);
  if (d.unsure || d.time || d.move || d.without.length || (!d.syms.length && !d.group) || (d.topic && d.topic !== 'value')) return { why: true };
  if (b.move || has(b.syms) || b.end || b.last) return { why: true };
  // Of the ETFs, how much is VOO.
  if (b.group) return d.syms.length === 1 && b.topic === 'value' && !b.time ? { text: `how much of my ${NAMES[b.group]} is ${d.syms[0]}`, used: [`your ${NAMES[b.group]}`] } : { why: true };
  const over = { syms: d.syms, group: d.group, payers: false, end: null, side: null, each: false, figure: ['dividend', 'value'].includes(b.topic) ? 'pct' : null, income: false };
  if (b.topic === 'gain' && !b.time && d.syms.length) return { text: `what percent of my gains is from ${joinAnd(d.syms)}`, used: ['your gains'] };
  return ['dividend', 'value', 'gain', 'buy', 'sell', 'cost'].includes(b.topic) ? { m: only(b, over), d: over } : { why: true };
}

/** "Than last month", "compared to Tesla". */
function against(x, { b, f, book }) {
  // "Compared to the market this month": the account's own period, or the one given.
  const bench = x.match(/^(?:the )?(?:market|s&p(?: 500)?|sp ?500|index|stock market)(?: (.+))?$/);
  if (bench && b.topic === 'gain' && !has(b.syms) && !b.group) {
    const when = bench[1] ? modelOf(bench[1], book).when : b.when;
    return when ? { text: `how did my account do ${when} vs the market`, used: [bench[1] ? 'your account' : when] } : { why: true };
  }
  const d = modelOf(x, book);
  if (d.unsure || d.move || d.without.length) return { why: true };
  // One group against another, or against a holding, over the same time.
  const them = d.syms.length === 1 ? d.syms[0] : d.group ? `my ${NAMES[d.group]}` : null;
  if (them && !d.time && b.topic === 'gain' && b.when && (d.group || b.group)) return { text: `${has(b.syms) ? (b.syms.length === 1 ? b.syms[0] : null) : b.group ? `my ${NAMES[b.group]}` : 'my account'} vs ${them} ${b.when}`, used: [has(b.syms) ? b.syms[0] : b.group ? `your ${NAMES[b.group]}` : 'your account', b.when] };
  if (d.time && !d.syms.length && !d.group && b.time && !has(b.syms) && !b.end && !b.side) {
    if (FLOW.has(b.topic)) { const one = say(b); return one ? { text: `${one} vs ${d.when.replace(/^(?:in|from|on) /, '')}`, used: [b.when] } : { why: true }; }
    if (b.topic === 'gain' && !b.group) return { text: `how did my account do ${b.when} vs ${d.when.replace(/^(?:in|from|on) /, '')}`, used: [b.when] };
  }
  // "Versus a week ago", after what something is worth: how much it changed since.
  if (d.time && !d.syms.length && !d.group && d.time.kind === 'point' && !d.time.future && b.topic === 'value' && (!b.time || b.time.today) && !b.cash && !b.group && !(b.syms?.length > 1)) {
    const since = d.time.ago ? `since ${d.when}` : d.time.yesterday ? 'since yesterday' : sinceDay(d.time.from);
    return { text: has(b.syms) ? `how much did ${b.syms[0]} change ${since}` : `how did my account do ${since}`, used: [has(b.syms) ? b.syms[0] : 'your account'] };
  }
  if (d.syms.length === 1 && !d.time) {
    const mine = f.sym ?? (has(b.syms) && b.syms.length === 1 ? b.syms[0] : null);
    const other = d.syms[0];
    if (mine && mine !== other) {
      if (b.topic === 'gain') return { text: b.when ? `${mine} vs ${other} ${b.when}` : `is ${mine} up more than ${other}`, used: [mine, b.when] };
      if (b.topic === 'value' && !b.time) return { text: `is ${mine} worth more than ${other}`, used: [mine] };
      if (b.topic === 'dividend') return { m: only(b, { syms: [mine, other] }), d: { syms: [other] } };
      if (['avgcost', 'yield', 'price', 'cost', 'shares', 'oncost'].includes(b.topic) && !b.time) return { m: only(b, { syms: [mine, other] }), d: { syms: [other] } };
    }
    if (!mine && !b.group && b.topic === 'gain' && b.when) return { text: `how did my account do ${b.when} vs ${other}`, used: [b.when] };
  }
  return { why: true };
}

/** "On that day", "in the same period", "what was it then". */
const SAME_TIME = /\b(?:(?:on|at|for|in|over|during|within|by) )?(?:(?:that|the same|those same|this same) (?:day|date|time|period|month|week|year|stretch|span|timeframe)|back then|at that point)\b|(?<=\S )then$/i;
/** Topics that are never about one holding. */
const WHOLE_ONLY = new Set(['deposit', 'withdraw', 'interest', 'lending', 'target', 'streak']);
const QUESTION = /\b(?:should|how|what|whats|what's|which|when|whens|who|did|do|does|is|are|am|was|were|have|has|can|could|would|will|if|show|list)\b/i;
/** Topics that are about the whole account when no holding is named. */
const WHOLE = new Set(['gain', 'dividend', 'nextdiv', 'deposit', 'withdraw', 'interest', 'lending', 'buy', 'sell', 'trade', 'target', 'fees', 'high', 'low', 'streak', 'earnings']);

const newTopicOf = (d) => d.topic && d.topic !== 'value';
/** What is read of a follow-up that only points. */
const NOTHING = { syms: [], group: null, without: [], q: { has: () => false, tokens: [], nums: [], unknown: [], lower: "", set: new Set() } };
/** Everything else: what the follow-up says, laid over the frame. */
function general({ s, said0, b, f, book, then, lead, righted, works }) {
  let rest = s;
  const onTop = ['sell', 'move'].includes(b.move?.kind) && b.move.syms?.length > 0 && /\b(?:too|as well|also|on top(?: of that)?)\W*$/i.test(said0);
  const adds = (ADDS.test(rest) || onTop) && (b.syms?.length || b.move?.syms?.length) && !/^with (?:my|the|that|it)\b/i.test(rest);
  if (adds) rest = rest.replace(ADDS, '');
  const about = !adds && ABOUT_IT.test(rest);
  if (about) { const t = rest.replace(ABOUT_IT, '').replace(ABOUT_IT, ''); if (t) rest = t; }
  // "On that day", "in the same month": the frame's own time.
  let timed = false;
  if (b.when) {
    // "That day", after the best day of a month: the day in the answer.
    if (/\b(?:that|the same) (?:day|date)\b/i.test(rest) && b.time?.kind !== 'point') {
      const at = dayOf({ time: null }, f);
      return at == null ? { why: true } : { text: rest.replace(SAME_TIME, onDay(at)), used: [onDay(at)] };
    }
    const t = rest.replace(SAME_TIME, () => { timed = true; return ' '; }).replace(/\s+/g, ' ').trim();
    rest = t || rest;
  }
  // What it points at.
  let ref = null;
  let said = null;
  let open = rest;
  for (const [kind, re] of REFS) {
    const m = open.match(re);
    if (!m) continue;
    const t = open.replace(re, ' ').replace(/\s+/g, ' ').trim();
    if (!ref) { ref = kind; [said] = m; }
    open = t;
  }
  const bare = open.replace(/^(?:the|my|a|an|for|on|in|of|with|from|about)\s+(?=\S)/i, '').replace(TINY, ' ').replace(/\s+/g, ' ').trim();
  // "What would it be worth", after a what-if, asks what the what-if gives.
  const plainly = b.move ? bare.replace(/\b(?:would|could|will|might|after(?:wards?)?|left(?: over)?)\b/gi, ' ').replace(/\s+/g, ' ').trim() : bare;
  // "Which was worst", of a time the last question gave.
  const inTime = b.time && !b.move ? plainly.replace(/\b(was|were|had)\b/gi, (w) => ({ was: 'is', were: 'are', had: 'have' })[w.toLowerCase()]) : plainly;
  const d = plainly ? modelOf(inTime, book) : NOTHING;
  const full = modelOf(b.move && !/\b(?:if|suppose|say)\b/i.test(s) ? s.replace(/\b(?:would|could|will|might)\b/gi, ' ') : s, book);
  const words = s.split(' ').length;
  const asks = QUESTION.test(s);
  const own = has(d.syms) || d.group || d.cash || d.whole;
  // "One" and "ones" after best or worst are what is ranked, not a holding from before.
  const oneOf = /\b(?:one|ones)\b/i.test(open) && !!d.end;
  const pieces = !asks && words <= 5;
  const after = then || /\b(?:would|be|left|still)\b/i.test(s);
  // "What would my VOO be then": what it is worth.
  const valued = b.move && !d.topic && d.syms.length === 1 && b.move.syms?.includes(d.syms[0]) && after;
  const asked = valued ? 'value' : d.end && b.topic === 'gain' && b.time && !own && /\bdid\b/i.test(s) && (d.topic === 'value' || !d.topic) ? 'gain' : d.topic === 'cost' && /\bput in\b/i.test(s) && !own && FLOW.has(b.topic) ? 'deposit' : b.move?.kind === 'buy' && d.q.has('AVG') && !own ? 'avgcost' : d.topic;
  // "How much am I losing", after Disney: the account isn't losing, Disney is.
  const itsLoss = d.topic === 'gain' && SIDE[d.q.tokens.find((t) => SIDE[t.tag])?.tag] === 'down' && !own && !d.time && !d.end && b.syms?.length === 1 && !b.move && !(b.time && b.topic === 'gain') && onSide({ side: 'down' }, book)?.includes(b.syms[0]);
  const lacks = itsLoss || asked && OF_A_HOLDING.has(asked) && !own && !d.move && !d.end && (d.topic !== 'cost' || !d.time) && !d.q.has('HOLDINGS', 'ALL', 'PORTFOLIO', 'TOTAL');
  const thin = !d.topic && !d.move && (own || d.time || d.end || d.figure || d.without?.length);
  const inIt = valued || (b.move && d.topic && !UNTOUCHED.has(d.topic) && !d.move && after);
  const pointer = ref && !(ref === 'one' && has(d.syms) && !lead && asks) ? ref : null;
  const ofThat = !!(d.end && b.topic === 'gain' && b.time && !has(d.syms) && !d.cash && !d.whole && !d.time && !d.q.has('DAY', 'PERIODS') && (d.topic === 'gain' || (d.topic !== 'dividend' && /\bdid\b|^\W*(?:which|what)(?: one| stock| holding| of (?:them|those))? (?:is|was)(?: the| my)? (?:best|worst|biggest|largest|smallest)(?: one)?$/i.test(s))));
  // "Did I buy any", after sales of Apple this year: of Apple, this year.
  const TRADES = ['buy', 'sell', 'trade'];
  const ofTrades = TRADES.includes(b.topic) && TRADES.includes(d.topic) && !own && !d.time && !d.last && !d.move && (!!b.time || has(b.syms));
  const leans = !!(ofThat || ofTrades || pointer || timed || about || righted || adds || oneOf || lacks || (thin && (pieces || lead)) || (lead && (b.move || b.time || !d.topic || (d.topic === 'gain' && has(b.syms) && !own && words <= 7))) || inIt || (pieces && !own && d.topic && !d.time && words <= 4 && (has(b.syms) || b.group) && (!FLOW.has(d.topic) || d.topic === 'dividend') && !WHOLE_ONLY.has(d.topic)) || (!own && !d.time && b.time && d.topic && FLOW.has(d.topic) && FLOW.has(b.topic) && (pieces || d.topic === b.topic) && !full.whole));
  // A word or two that mean nothing by themselves ("total", "price"): never answered as if they did.
  if (!pointer && ref === 'one' && has(d.syms) && /\b(?:with|for|from|into|than) (?:that|it|this)\b/i.test(s) && !d.move && !full.move) return { why: true };
  // A name alone, after something that isn't followed by one: "in QQQM", after what a fund holds.
  if (!leans || (thin && has(d.syms) && !newTopicOf(d) && !b.topic && !b.move && f.answered && f.intent && !['just-the-name', 'holding'].includes(f.intent))) return thin && has(d.syms) && f.answered && !b.topic && !b.move ? { why: true } : pieces && words <= 3 && !own && !d.time && !d.move && (!d.topic || lacks) && has(d.q.tokens) && f.answered && !d.q.has('SUMMARY', 'OFF', 'TARGET', 'SPREAD', 'HOLDINGS', 'BENCH', 'WASH', 'HARVEST', 'RICH', 'NTH', 'IT', 'DAY', 'DRAWDOWN', 'STATS', 'TAX', 'WHY', 'UNCLEAR') ? { why: true } : null;
  // A whole question that only opens with "and", or names its own holding: carried only what fits, below.
  const strong = !!(ofThat || ofTrades || pointer || timed || about || righted || adds || lacks || oneOf || inIt || pieces);
  const no = () => (strong ? { why: true } : null);

  // Whoever isn't the owner by now (calc-owner.js) is someone else.
  if (d.q.unknown.some((w) => !HARMLESS.test(w) || /^(?:he|she|his|her)$/i.test(w))) return pointer || timed || righted ? { why: `${LEANS}` } : null;

  // "If I withdraw 4% a year, how much is that": the sum in the question itself.
  if (pointer === 'one' && full.q.nums.length && /\b(?:how much|what)(?:'s| is| would| does)? (?:that|it|this)(?: be| come to| make)?$/i.test(s) && s.split(' ').length > 5) return null;

  // ---- A new what-if about what was named: "what if it drops 10%", "if I sold it" ----
  if (d.move || full.move) {
    if (b.move?.kind === 'swap' && d.move?.kind === 'sell' && d.move.syms.length === 1 && !d.move.num && d.move.syms[0] !== b.move.to) { const move = { ...b.move, from: d.move.syms[0] }; return { m: only(b, { move, syms: [], topic: 'shares' }), d: {}, used: [`buying ${b.move.to}`] }; }
    const target = pointer ? pointed(pointer, said, b, f, book) : null;
    if (!pointer) return adds || about ? { why: true } : null;
    if (!target || target.account) return target?.account && pointer === 'one' ? null : { why: true };
    const who = whoIs({ syms: [], ...target });
    const re = REFS.find(([k]) => k === pointer)[1];
    const t = s.replace(re, who.replace(/^my /, /\b(?:all|half)(?: of)? $/i.test(s.slice(0, s.search(re))) ? 'my ' : 'my '));
    return { text: t, used: [target.syms ? joinAnd(target.syms) : `your ${NAMES[target.group]}`] };
  }
  // "What percent of the profit is that": its part of all you made.
  if (d.topic === 'gain' && d.figure === 'pct' && /\bof (?:the|my|all(?: my| the)?|total) (?:total |whole )?(?:profits?|gains?|returns?)\b/i.test(s)) {
    const who = has(d.syms) ? { syms: d.syms } : pointer ? pointed(pointer, said, b, f, book) : null;
    return who?.syms ? { text: `what percent of my gains is from ${joinAnd(who.syms)}`, used: has(d.syms) ? [] : [joinAnd(who.syms)] } : { why: true };
  }
  // "Will it go up": nobody knows, and how it did isn't the answer.
  if (d.q.has('EXPECTED') && !b.move && ['gain', 'value', 'price', null].includes(d.topic) && (pointer || lead)) return { why: 'That asks about something that hasn’t happened. Give me the what-if in numbers, like “if it falls 10%”.' };
  if (more(d) || (d.q.has('PERYEAR') && d.topic !== 'yield') || (d.q.nums?.length && !d.move) || d.times > 1) {
    if (timed) { const t = s.replace(SAME_TIME, b.when); return works?.(t) ? { text: t, used: [b.when] } : { why: true }; }
    return pointer && pointer !== 'one' && words <= 12 ? swapIn() : pointer ? (d.q.has('THAN', 'MORE', 'LESS') && lead ? { why: true } : null) : no();
  }
  /** The pointer replaced by what it stands for, for a question with more in it than the slots hold. */
  function swapIn() {
    const target = pointed(pointer, said, b, f, book);
    if (!target || target.account) return { why: true };
    const t = s.replace(REFS.find(([k]) => k === pointer)[1], whoIs({ syms: [], ...target }));
    return works && !works(t) ? { why: true } : { text: t, used: [target.syms ? joinAnd(target.syms) : `your ${NAMES[target.group]}`] };
  }

  // "Is it up", after trades: how those did is only known for the last buy.
  if (d.topic === 'gain' && ['buy', 'sell', 'trade'].includes(b.topic) && b.last && (pointer === 'one' || pointer === 'first')) return b.topic === 'buy' && !(b.lastN > 1) ? { text: `is my last ${has(b.syms) ? `${b.syms[0]} ` : ''}buy up`, used: ['your last buy'] } : { why: true };

  // ---- Laying it over the frame ----
  const m = { syms: [], group: null, cash: false, without: [] };
  const newTopic = asked && !(asked === 'value' && !valued && !d.q.has('WORTH', 'HAVE', 'PCT', 'CASH', 'PORTFOLIO', 'RANK')) ? asked : null;
  // "Worst", after what you hold: how it did. "Biggest" is its size, or the biggest gain after a gain.
  if (d.end && !newTopic && b.topic === 'gain' && has(b.syms) && /\b(?:biggest|largest|smallest)\b/i.test(open)) return { why: true };
  const byGain = /\b(?:best|worst|winner|loser)/i.test(open);
  m.topic = newTopic ?? (d.end && byGain && STATE.has(b.topic ?? 'value') && !b.move ? 'gain' : b.topic) ?? null;
  // "And the cash in percent", "in dollars": the figure goes with what is asked.
  if (d.cash) { m.topic = d.topic === 'gain' || (b.topic === 'gain' && b.time && !newTopic) ? 'gain' : 'value'; m.cash = true; }
  // "Today?", after what something is worth: how today went.
  if (!newTopic && d.time?.today && STATE.has(b.topic) && !b.time && !b.move && !d.cash) m.topic = 'gain';
  if (d.topic === 'value' && b.topic && d.figure === 'pct' && !d.q.has('PORTFOLIO', 'WORTH', 'HAVE') && ['gain', 'dividend'].includes(b.topic) && !b.move) m.topic = b.topic;
  // "When do I get it", after a dividend: the next one.
  if (b.topic === 'dividend' && d.q.has('WHEN') && !d.q.has('LAST') && /\b(?:do|does|will|is|am)\b/i.test(s) && !own && (!newTopic || newTopic === 'nextdiv' || newTopic === 'dividend')) m.topic = 'nextdiv';
  // "A week ago, it was at how much".
  if (!newTopic && !own && d.time?.kind === 'point' && !d.time.today && !d.time.future && pointer === 'one' && /\b(?:was|at)\b/i.test(s) && /\bhow much|what\b/i.test(s) && b.topic === 'gain') m.topic = 'value';
  // "What was it on that day": the account, or the holding.
  if (!m.topic && timed && pointer === 'one' && b.time?.kind === 'point') m.topic = 'value';
  // "In just crypto", after a sum that wasn't worked out.
  if (thin && own && !newTopic && !f.answered && f.amounts?.some((n) => n.unit === 'pct')) return { why: 'I couldn’t work out your last question, so I can’t go on from it. Ask it in full.' };
  if (!m.topic && b.move && b.move.kind !== 'unknown' && has(d.syms) && (about || thin)) m.topic = 'value';
  if (!m.topic) return own && !pointer && !timed && !b.move ? null : no();
  // What was asked before is only gone on with when all of it was understood.
  if (FLOW.has(m.topic) || ['gain', 'nextdiv'].includes(m.topic)) if (b.lostTime && !d.time && !b.time && !f.answered) return no();

  // Whom it is about.
  let target = null;
  if (own) {
    m.syms = [...(adds ? b.syms ?? [] : []), ...d.syms]; m.group = d.group ?? null; m.cash = !!d.cash;
    if (pointer === 'many' || pointer === 'count') {
      const all = [...new Set([...(f.seen ?? []), ...d.syms])];
      const n = pointer === 'count' ? NUMBERS[said.toLowerCase().match(/\b(two|both|three|four|five|[2-5])\b/)?.[1]] : null;
      if (n && has(d.syms) && all.length === n) m.syms = all;
      else return { why: true };
    }
  } else if (pointer && pointer !== 'one') {
    target = pointed(pointer, said, b, f, book);
    if (pointer === 'rest') { if (has(b.syms)) target = { without: b.syms }; else target = null; }
    if (!target) return oneOf || (d.end && pointer === 'many') ? endAmong() : { why: true };
    if (d.end && target.syms) return endAmong();
    Object.assign(m, { syms: target.syms ?? [], group: target.group ?? null, without: target.without ?? [] });
  } else if (pointer === 'one' && !d.end) {
    // "What would it be worth", after "what if NVDA drops 20%": NVDA, or the account?
    if (m.topic === 'value' && ['move', 'reach'].includes(b.move?.kind) && !d.figure && b.topic !== 'value' && !/^mine$/i.test(said) && /\bworth\b/i.test(s)) return { why: `Do you mean ${whoIs(b.move) ? whoIs(b.move).replace(/^my /, 'your ') : 'one holding'}, or your whole account? Name it and I’ll work it out.` };
    target = pointed('one', said, b, f, book);
    if (!target) return { why: true };
    if (target.account) { if (!WHOLE.has(m.topic) && m.topic !== 'value' && m.topic !== 'cost') return { why: true }; m.cash = !!b.cash && !newTopic; } else Object.assign(m, { syms: target.syms ?? [], group: target.group ?? null });
  } else if (!d.end || !has(b.syms)) {
    const flows = ['deposit', 'withdraw', 'interest', 'lending', 'target', 'fees'].includes(m.topic);
    // "And how much did I deposit" isn't about the holding; "and cost" is.
    const wholeOne = newTopic && WHOLE.has(newTopic) && asks && !ofTrades && !lacks && !(lead && newTopic === 'gain' && words <= 7);
    if (!flows && !wholeOne && !(d.end && m.topic !== b.topic)) { m.syms = b.syms ?? []; m.group = b.group ?? null; m.cash = !newTopic && !!b.cash && !d.end; }
    if (lacks && !m.syms.length && !m.group) return f.sym ? finishWith({ syms: [f.sym] }) : { why: true };
  }
  if (b.cash && !own && !newTopic && !d.end && !m.syms.length && !m.group) m.cash = true;
  function finishWith(over) { Object.assign(m, over); return end(); }
  /** "Which one is worst": of what the last question was about. */
  function endAmong() {
    if (b.syms?.length > 1 || !m.topic) return { why: true };
    m.syms = []; m.group = b.group ?? null; m.without = [];
    return end();
  }
  return end();

  function end() {
    m.end = d.end ?? (newTopic || own && (has(d.syms) || d.cash) || target?.syms ? null : b.end ?? null);
    if (b.side && d.end && ((b.side === 'down') !== (d.end === 'worst'))) return { why: true };
    if (d.end && has(m.syms)) { m.syms = []; }
    // "And the worst", after the best of the ETFs: of those too.
    if (d.end && !own && !m.group && b.end && b.group) m.group = b.group;
    if (m.end && !d.end && d.group) m.group = d.group;
    m.side = d.side && !has(m.syms) && !d.end && !m.end && d.q.has('WHICH', 'HOLDINGS', 'WINNERS', 'WORSTS', 'LIST') ? d.side : !newTopic && !has(m.syms) && !m.cash && !m.end ? b.side ?? null : null;
    if (m.side && target?.syms) m.side = null;
    for (const k of ['each', 'byMonth', 'monthly', 'last', 'lastN', 'income', 'payers', 'byDay', 'netOfDeposits', 'noCash']) m[k] = d[k] || (!newTopic && !has(d.syms) && !d.cash ? b[k] : null) || null;
    if (d.last && d.topic) m.lastN = null;
    if (has(d.syms) && b.last && ['buy', 'sell', 'trade'].includes(m.topic)) m.last = true;
    if (m.payers && (has(m.syms) || m.group || !m.end && has(d.syms))) m.payers = null;
    // "Without NVDA", "and without Apple too": both.
    const more = has(d.without) && has(b.without) && lead;
    m.without = m.without?.length ? m.without : more ? [...new Set([...b.without, ...d.without])] : d.without?.length ? d.without : !newTopic && !own ? b.without ?? [] : [];
    m.netOfDeposits = m.netOfDeposits || d.netOfDeposits;
    m.figure = d.figure ?? (newTopic ? null : b.figure ?? null);
    // When.
    const now = /\b(?:now|currently|at the moment|these days)\b/i.test(s);
    const sinceBuy = d.q.has('SINCEBUY') || /\b(?:overall|all time|since i (?:bought|got))\b/i.test(s);
    if (d.time) { m.time = d.time; m.when = d.when; } else if (timed || (periodFor(m.topic, b) && !now && !sinceBuy)) {
      m.time = b.time; m.when = b.when;
      if (timed && b.time.kind !== 'point' && STATE.has(m.topic)) return { why: true };
    } else { m.time = null; m.when = null; }
      m.move = null;
    m.paidThen = ['avgcost', 'cost', 'price'].includes(newTopic) && /\b(?:pay|paid|bought)\b/i.test(s) && !!(d.time || (b.topic === 'buy' && b.time));
    if (m.paidThen) { m.topic = 'avgcost'; m.time = d.time ?? b.time; m.when = d.when ?? b.when; }
    if (b.move && !now && !d.time && !UNTOUCHED.has(m.topic) && !(m.cash && ['move', 'reach'].includes(b.move.kind)) && !(newTopic && asks && !strong && !/\b(?:would|then|be|still|left)\b/i.test(s) && !lead)) {
      if (b.move.kind === 'unknown') return { why: true };
      if ((about || thin) && !adds && !after && has(d.syms) && ['sell', 'buy', 'move', 'reach'].includes(b.move.kind)) {
        // "What about Tesla", after "if NVDA drops 20%": the same what-if on Tesla.
        if (b.move.kind === 'reach' || d.syms.length !== 1 || newTopic) return { why: true };
        m.move = { ...b.move, syms: d.syms, group: null };
        if (!has(b.syms) && !m.cash) m.syms = [];
      } else if (adds && ['sell', 'move'].includes(b.move.kind)) { m.move = { ...b.move, syms: [...b.move.syms, ...d.syms] }; m.syms = []; } else m.move = b.move;
      if (!m.syms.length && !m.group && !m.cash && m.topic === 'gain' && b.move.syms?.length) m.syms = b.move.syms;
      if (m.topic === 'gain' && !newTopic) m.topic = b.topic;
      if (m.topic === 'value' && m.figure === 'pct' && !has(m.syms) && !m.group && !m.cash) m.syms = m.move.syms ?? [];
      const t = say(m);
      if ((!t || !b.topic) && !newTopic && ifClause(m.move)) return { text: ifClause(m.move), used: usedOf(m, d), sure: adds };
      return t ? { m, d, sure: adds } : { why: true };
    }
    if (b.move && b.move.kind === 'unknown' && !UNTOUCHED.has(m.topic) && strong) return { why: true };
    if (m.topic === 'gain' && has(m.syms) && m.cash) m.cash = false;
    // Several things were asked of the last one: the same for this one.
    const also = !newTopic && has(d.syms) ? (f.also ?? []).map((topic) => say({ ...m, topic })).filter(Boolean) : [];
    const t = say(m);
    if (!t) return strong || b.time ? { why: true } : null;
    return also.length ? { text: [...also, t].join('? '), used: usedOf(m, d) } : { m, d };
  }
}

// ---- Sentences that set the scene --------------------------------------------------------

/**
 * "I separated on September 1st. What did I deposit after that?": what the
 * first sentences say, as a frame for the last one. { frame, question, leans }
 * (leans: the question can't be read without them), or null when the text isn't
 * statements and then one question.
 */
export function sceneOf(text, book) {
  const parts = String(text).split(/(?<=[a-z0-9)%'"][.!;])\s+(?=\S)/i).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return null;
  const question = parts.at(-1);
  const said = parts.slice(0, -1);
  if (!QUESTION.test(question) || said.some((x) => /\?|^\W*(?:(?:and|so|but|ok)\W+)?(?:how|what|whats|what's|which|when|who|if|say|suppose|did|do|does|is|are|am|was|have|has|can|could|would|will|show|list|tell)\b/i.test(x))) return null;
  const read = said.map((x) => modelOf(x, book));
  const when = read.findLast((x) => x.time && !x.time.future);
  const syms = read.findLast((x) => x.syms.length)?.syms ?? [];
  if (!when && !syms.length) return null;
  const frame = { v: 1, text: said.join(' '), topic: null, syms: syms.length ? syms : null, sym: syms.length === 1 ? syms[0] : null, group: null, period: when?.time ?? null, when: when?.when ?? null, whatIf: null, list: [], seen: syms, values: [], also: [], answered: false };
  return { frame, question, leans: /\b(?:after|before|since|until|on|at)(?: (?:that|it|then|this))?\b/i.test(question) && !!when };
}
