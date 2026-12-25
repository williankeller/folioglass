// Ask's calculations over time, from saved snapshots (and Robinhood's own chart
// periods when they were read): change, highs and lows, movers, days, and how
// you did against a broad fund. Deposits and trades are never counted as gains.
// Pure functions; see calculator.js.

import { BROAD_FUNDS } from './moves.js';
import { money, joinAnd, changeOver, periodText, r2 } from './calc-kit.js';
import { past, NAMED, lows, spanOf, when, YES_NO, down, up, endOf, periodName, whoseOf } from './calc-moves.js';
import {
  accountChange, cashChange, symbolChange, groupChange, movers, whatMoved, sideOver, justPeriod, groupPeriod, overAmount, shareOfMove, byHolding, costMe,
} from './calc-change.js';
import {
  valueOn, sharesBefore, highLow, priceHighLow, drawdown, oneDay, bestDay, countDays, averageMove, streak, againstDay, averageValue, CROSSED, daysAbove,
  lastThis, backTo, bestWeek, howFarBack,
} from './calc-days.js';
import { direction, sides, versus, betterThanFund, marketChange, thenAndNow, comparePeriods, noPeriod } from './calc-versus.js';

/** "What did I own a month ago" asks for a list, which I don't give for the past. */
const ownedWhat = (q) => !q.syms.length && !q.has('HOWMUCH', 'WORTH', 'CASH', 'PORTFOLIO') && lows(q, 'HAVE').some((w) => /^(own|owned|hold|held)$/.test(w));
/** "Am I worse off than a month ago". */
function worseOff(q, book) {
  const c = changeOver(book, spanOf(q, book));
  const r = accountChange(q, book);
  const worse = lows(q, 'WORSEOFF')[0] === 'worse off';
  return { ...r, headline: `${r2(c.change) === 0 ? '' : (c.change < 0) === worse ? 'Yes. ' : 'No. '}${r.headline}` };
}

// ---- The calculations ------------------------------------------------------------------------

/** "Did we drop below 56k", "go above 190": a level, not the size of a move. */
const TO_LEVEL = /\b(?:drop|dropped|drops|fall|fell|fallen|dip|dipped|sink|slip|slipped|rise|rose|risen|climb|climbed|jump|jumped|get|got|gotten|come|came) (?:back )?(?:below|under|above|over|past)\b/;
const T = 'HOWMUCH PORTFOLIO HOLDINGS TOTAL HAVE WORTH GAIN LOSS CHANGE RISE FALL TIME ALL';
const n1 = (q) => !q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v > 0 && q.nums[0].v <= 50);
/** The "or" of "up or down" compares nothing. */
const onlyOr = (q) => up(q) && down(q) && lows(q, 'THAN').every((w) => w === 'or') && !q.has('BEAT', 'DIFF', 'MORE', 'LESS', 'OVER', 'UNDER');
const versusIs = (q) => (q.has('COMPARED') && !!two(q)) || direction(q) !== null && !onlyOr(q) && (q.has('BEAT', 'THAN', 'DIFF', 'MORE', 'LESS', 'OVER', 'UNDER') || (q.has('BENCH') && direction(q) !== 0));
const two = (q) => q.syms.length + new Set(q.groups).size + (q.has('BENCH') ? 1 : 0) + (q.has('OTHER') ? 1 : 0);
/** "How much did I make on NVDA vs VOO": you and two holdings, so it isn't clear which two are compared. */
const meToo = (q) => /\b(i|me|my (account|portfolio|investments|money))\b/i.test(q.text);
/** "From" a day to now, or the day itself: comparing with a whole month in the past has no single start. */
const thanOk = (q) => !q.has('THAN') || q.time.kind === 'point' || (up(q) && down(q) && lows(q, 'THAN').every((w) => w === 'or'));
/** "Is anything down" asks about each holding, not the total. */
const anything = (q) => /\b(anything|any of|any (stock|holding|position|etf|fund|coin)s?)\b/i.test(q.text);

const YES = (q) => YES_NO.test(q.text);
/** "What % of today's loss is from NVDA": a part of a move, not NVDA's own. */
const MOVE = '(?:gains?|loss|losses|change|moves?|profits?|drop|fall|dip|decline|rise|returns?|p&l|pnl|growth|performance|down|up)';
const PART = new RegExp(`(?:\\b(?:how much|percent|percentage|pct|share|part|portion|fraction|slice|proportion)|%) of\\b.*\\b${MOVE}\\b`);
const partOfMove = (q) => (q.has('SHAREOF') || PART.test(q.lower)) && !(q.syms.length && q.groups.length) && !q.tokens.some((t, i) => ['SYM', 'GROUP'].includes(t.tag) && ['GAIN', 'LOSS', 'CHANGE'].includes(q.tokens[i + 1]?.tag));
/** Whose side a comparison is on: "who did better, me or VOO" is about you, not your holdings. */
const meSide = (q) => /\b(?:me|i|my (?:whole |entire |total )?(?:account|portfolio))\b (?:or|vs\.?|versus|against|and|than)\b|\b(?:or|vs\.?|versus|against|than) (?:me|i|my (?:whole |entire |total )?(?:account|portfolio))\b/.test(q.lower);
/** "What beat VOO", "did anything beat the market": which holdings did. */
const whatBeat = (q) => /^(?:so |and |but |ok )?(?:(?:did|does|do|has|have|is|are) )?(?:what|whats|what else|which|who|anything|any|any of|something|everything|all)\b/.test(q.lower) && !/^what (?:if|percent|percentage|share|did i|did my|has my|have i)\b/.test(q.lower);
const onlyTags = (q, ...tags) => q.tokens.every((t) => tags.includes(t.tag));
const amountIsMoney = (n) => n.unit === 'usd' || (n.unit === 'plain' && n.v >= 20);
const hasOther = (t) => !!t && (t.today || t.yesterday || /^(this|last) (week|month|quarter|year)$/.test(t.label));

export const HISTORY = [
  // A period as the whole question: "today", "this month", "how was last week".
  { id: 'just-period', need: 'TIME', may: 'PORTFOLIO', time: (t) => !t.future, read: (q) => `how your account changed ${q.time.today ? 'today' : when(q)}`, run: justPeriod, if: (q) => q.tokens.length <= 2 && !(q.time.ago && q.has('PORTFOLIO')) && !/\b(?:do|did|does|should|can|will)\b/.test(q.lower) },
  // "Crypto this month", "what did my ETFs do yesterday".
  { id: 'group-period', need: 'GROUP TIME', time: (t) => !t.future, read: (q) => `how your ${NAMED[q.groups[0]]} did ${q.time.today ? 'today' : when(q)}`, run: groupPeriod, if: (q) => q.tokens.length === 2 && !/\b(?:should|can|will|buy)\b/.test(q.lower) },
  { id: 'compare-periods', need: 'TIME', may: `${T} PRICE SYM GROUP`, uses: 'THAN DIFF MORE LESS OVER UNDER LAST WHICH PCT DAY BEAT CASH', syms: [0, 1], groups: [0, 1], maxTimes: 2, time: (t) => !t.future, rank: 6, read: (q) => (q.times.length === 2 ? `${periodName(q.times[0])} against ${periodName(q.times[1])}` : `${periodName(q.time)} against the ${q.time.today ? 'day' : q.time.unit ?? 'day'} ${q.time.label.startsWith('last') || q.time.yesterday ? 'after' : 'before'}`), run: comparePeriods,
    if: (q) => q.times.every((t) => !t.future) && (!q.has('CASH') || (thenAndNow(q) && !q.syms.length && !q.groups.length)) && !(q.syms.length && (q.groups.length || q.has('PORTFOLIO'))) && !q.has('NOT') && lows(q, 'BEAT').every((w) => /better than|worse than/.test(w)) && (!q.has('LAST') || /\b(?:than|vs|versus|to|with|or) last\W*$/.test(q.lower))
      && (q.times.length === 2 ? q.has('THAN', 'DIFF', 'MORE', 'LESS', 'BEAT') : hasOther(q.time) && !q.syms.length && !q.groups.length && !q.has('OVER', 'UNDER', 'DIFF') && (q.has('LAST') ? q.has('THAN', 'BEAT') : !q.has('THAN') && lows(q, 'MORE').concat(lows(q, 'LESS')).some((w) => /^(better|worse)$/.test(w)))) },
  { id: 'today-vs-day', need: 'TIME DAY BIGGEST|SMALLEST', may: 'PORTFOLIO', uses: 'THAN DAY BIGGEST SMALLEST', time: (t) => !!t.today, rank: 6, read: () => 'today against your best or worst day', run: againstDay, if: (q) => ['best', 'worst'].includes(endOf(q)) && (q.has('THAN') || /^\W*(is|was) today\b/.test(q.lower)) },
  { id: 'worse-off', need: 'WORSEOFF TIME', may: 'PORTFOLIO', uses: 'THAN', time: past, rank: 2, read: (q) => `how your account changed ${when(q)}`, run: worseOff, if: (q) => q.has('THAN') && q.time.kind === 'point' },
  { id: 'over-amount', need: 'TIME NUM OVER|UNDER GAIN|LOSS|CHANGE|RISE|FALL', may: `${T} SYM GROUP`, uses: 'OVER UNDER PCT', syms: [0, 1], groups: [0, 1], time: past, rank: 4, read: (q) => `whether ${whoseOf(q)} moved ${q.has('OVER') ? 'more' : 'less'} than that ${q.time.today ? 'today' : when(q)}`, run: overAmount,
    if: (q) => YES(q) && (q.nums[0].unit === 'pct' || amountIsMoney(q.nums[0])) && q.has('OVER') !== q.has('UNDER') && !(q.syms.length && q.groups.length) && !anything(q) && !TO_LEVEL.test(q.lower) },
  { id: 'share-of-move', need: 'TIME SYM|GROUP', may: T, uses: 'PCT SHAREOF', syms: [0, 5], groups: [0, 1], time: past, rank: 7, read: (q) => `how much of the move ${q.time.today ? 'today' : when(q)} came from ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : `your ${NAMED[q.groups[0]]}`}`, run: shareOfMove,
    if: (q) => partOfMove(q) && q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'SHAREOF') },
  { id: 'by-holding', need: 'TIME LIST CHANGE|SHAREOF|GAIN', may: `${T} SHAREOF COMPANY`, uses: 'LIST', time: past, rank: 4, read: (q) => `each holding’s move ${q.time.today ? 'today' : when(q)}`, run: byHolding, if: (q) => q.has('CHANGE', 'SHAREOF') || (up(q) && down(q)) },
  { id: 'cost-me', need: 'COST TIME', may: 'HOWMUCH SYM GROUP HAVE HOLDINGS TOTAL', syms: [0, 1], groups: [0, 1], time: past, rank: 4, read: (q) => `what ${whoseOf(q)} lost you ${q.time.today ? 'today' : when(q)}`, run: costMe,
    if: (q) => /\bcost me\b/.test(q.lower) && !(q.syms.length && q.groups.length) && (q.syms.length || q.groups.length || /\b(?:today|yesterday|week|month) (?:has |have |had |did )?cost me\b|\bdid (?:today|yesterday|this week|last week|this month|last month) cost me\b/.test(q.lower)) },
  { id: 'average-value', need: 'AVG PORTFOLIO|WORTH', may: 'PORTFOLIO WORTH TIME TOTAL HOWMUCH EVER', uses: 'DAY', time: (t) => past(t) && t.kind === 'span', rank: 2, read: (q) => `your account’s average value ${q.time ? periodText(q.time) : 'in my snapshots'}`, run: averageValue, if: (q) => q.has('WORTH') || !!q.time },
  { id: 'days-above', need: 'NUM', may: 'PORTFOLIO WORTH TIME HAVE IT EVER REACH CROSS TOTAL SYM PRICE FALL RISE', uses: 'OVER UNDER HOWMANY DAY LAST WHEN FIRST HOWLONG', syms: [0, 1], time: past, rank: 4, read: (q) => `days your account was ${q.has('UNDER') ? 'under' : 'over'} ${money(q.nums[0].v)}`, run: daysAbove,
    if: (q) => (q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && (q.nums[0].v >= 1000 || q.syms.length === 1))) && !(q.has('OVER') && q.has('UNDER')) && (!q.syms.length || !q.has('WORTH', 'PORTFOLIO', 'HAVE')) && (!q.has('FALL', 'RISE') || TO_LEVEL.test(q.lower)) && (q.time?.kind !== 'point' || YES(q)) && (
      (q.has('HOWLONG') && !q.time && q.has('OVER', 'UNDER') && /\bhow long (?:have|has)\b/.test(q.lower)) ||
      // "Were we over 55k in November", "was NVDA above 190 last week".
      (YES(q) && !!q.time && /^\W*(?:and |so |but )*(?:was|were|did|has|have)\b/.test(q.lower) && (q.has('OVER', 'UNDER') || CROSSED.test(q.text))) ||
      (q.has('HOWMANY') && q.has('DAY') && q.has('OVER', 'UNDER')) || (q.has('LAST') && /\blast time\b.*\bat \S+$/.test(q.lower)) || (q.has('LAST') && q.has('OVER', 'UNDER') && /\blast time\b|\blast (?:over|under|above|below)\b/.test(q.lower))
      || (YES(q) && q.has('EVER') && (q.has('OVER', 'UNDER') || CROSSED.test(q.text))) || (q.has('WHEN') && !q.has('LAST') && CROSSED.test(q.text) && /\b(?:did|was|were|first|date|have)\b/.test(q.lower))) },
  { id: 'price-high-low', need: 'SYM PEAK|TROUGH|BIGGEST|SMALLEST|RANGED', may: 'RANGED PRICE HOWMUCH PEAK TROUGH EVER HAVE REACH OFF TIME CHANGE', uses: 'BIGGEST SMALLEST WHEN OVER UNDER PCT', time: (t) => past(t) && t.kind === 'span', rank: 3, read: (q) => `the ${q.has('TROUGH', 'SMALLEST') ? 'lowest' : 'highest'} price of ${q.syms[0].symbol} I’ve saved`, run: priceHighLow,
    if: (q) => (q.has('PEAK', 'TROUGH', 'RANGED') || ((q.has('PRICE') || /\b(?:has|have) (?:been|gone)\b|\bat (?:its|the) (?:highest|lowest)\b|\b(?:highest|lowest)\b.*\b(?:got|went|hit|reached|traded|was)\b/.test(q.lower)) && /\b(?:highest|lowest)\b/.test(q.lower))) && !lows(q, 'RANGED').includes('range') && !/\b(?:i|we)\b/.test(q.lower) },
  { id: 'drawdown', need: 'DRAWDOWN', may: 'PORTFOLIO HAVE HOLDINGS HOWMUCH TOTAL PEAK TROUGH EVER TIME SYM FALL LOSS', uses: 'BIGGEST SMALLEST WHEN PCT', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 4, read: (q) => `the biggest fall from a high${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''} I’ve saved`, run: drawdown, if: (q) => !/^\W*what (?:is|are) an? \w+\W*$/.test(q.lower) },
  { id: 'how-far-back', need: 'REACHES', may: 'TRADE HAVE', rank: 4, read: () => 'how far back my numbers go', run: howFarBack, if: (q) => !q.has('BUY', 'SELL') },
  { id: 'shares-before', need: 'SYM TIME', may: 'HOWMUCH SHARES HAVE HOLDINGS WORTH', uses: 'HOWMANY', time: (t) => !!t.event?.before && ['buy', 'sell'].includes(t.event.item?.kind), rank: 6, read: (q) => `the ${q.syms[0].symbol} you held ${q.time.label}`, run: sharesBefore },
  { id: 'average-move', need: 'AVG|PERDAY|PERWEEK DAY|PERDAY|PERWEEK|PERMONTH GAIN|LOSS|CHANGE|RISE|FALL|PCT', may: 'HOWMUCH PORTFOLIO TIME SYM PERDAY PERWEEK PERMONTH GAIN LOSS CHANGE HAVE', uses: 'AVG DAY PERMONTH PCT MOVERS', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 4, read: (q) => `the average ${q.has('PERWEEK') ? 'week' : q.has('PERMONTH') ? 'month' : 'day'} I’ve saved`, run: averageMove,
    if: (q) => (q.has('AVG') || !YES(q)) && (!q.has('PERMONTH') || (q.has('AVG') && !lows(q, 'GAIN').every((w) => /^(?:make|making|earn|earned)$/.test(w)))) && !(q.has('PERWEEK') && !q.has('AVG') && !q.has('GAIN')) && ['PERDAY', 'PERWEEK', 'PERMONTH'].filter((t) => q.has(t)).length + (q.has('DAY') ? 1 : 0) === 1 && !(q.has('PERDAY', 'PERWEEK') && !q.has('AVG') && lows(q, 'GAIN').some((w) => /^earn/.test(w))) },
  { id: 'last-this', need: 'LAST PEAK|TROUGH', may: 'PORTFOLIO WORTH PEAK TROUGH HAVE', uses: 'WHEN', rank: 3, read: (q) => `when your account was last this ${q.has('TROUGH') ? 'low' : 'high'}`, run: lastThis, if: (q) => /\bthis (?:low|high)\b/.test(q.lower) && !(q.has('PEAK') && q.has('TROUGH')) },
  { id: 'back-to-peak', need: 'PEAK NEED|REBALANCE|RISE|REACH|BREAKEVEN|GAIN|OFF', may: 'HOWMUCH PORTFOLIO WORTH GAIN EVER REBALANCE NEED RISE REACH BREAKEVEN HAVE', uses: 'PCT MORE', rank: 3, read: () => 'how far your account is from its highest saved value', run: backTo, if: (q) => /\bback\b|\bneed|\bhave to\b|\bmust\b|\brecover\b/.test(q.lower) },
  { id: 'make-back', need: 'BREAKEVEN|NEED LOSS|FALL TIME', may: 'HOWMUCH PORTFOLIO BREAKEVEN NEED GAIN LOSS RISE', uses: 'PCT', time: past, rank: 4, read: (q) => `what it takes to make back ${q.time.today ? 'today' : when(q)}`, run: backTo, if: (q) => /\b(?:back|recover|even)\b/.test(q.lower) },
  { id: 'best-week', need: 'PERIODS BIGGEST|SMALLEST', may: 'PORTFOLIO SYM GROUP GAIN LOSS CHANGE TIME EVER HAVE HOWMUCH', uses: 'BIGGEST SMALLEST WHICH WHEN', syms: [0, 1], groups: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 3, read: (q) => `your ${endOf(q)} ${lows(q, 'PERIODS')[0]}`, run: bestWeek, if: (q) => ['best', 'worst', 'both'].includes(endOf(q)) && !(q.syms.length && q.groups.length) && lows(q, 'PERIODS').length === 1 },
  { id: 'what-beat', need: 'BENCH|SYM BEAT|THAN|OVER|UNDER', may: `${T} HOLDINGS GROUP COMPANY BENCH SYM BEAT SINCEBUY`, uses: 'THAN MORE LESS OVER UNDER WHICH LIST', syms: [0, 1], groups: [0, 1], time: (t) => !t.future, rank: 5, read: (q) => `holdings against ${q.syms[0]?.symbol ?? 'the market fund you hold'}, ${q.time ? (q.time.today ? 'today' : when(q)) : 'since you bought'}`, run: betterThanFund,
    if: (q) => whatBeat(q) && !meSide(q) && !q.has('WORTH', 'PORTFOLIO') && (q.has('BEAT') || (direction(q) !== null && q.has('GAIN', 'RISE', 'FALL', 'LOSS'))) },
  { id: 'account-change', need: 'TIME', may: `${T} PRICEGAIN DEPOSIT`, uses: 'NOT THAN DIFF PCT', rank: 2, time: past, read: (q) => `how your account changed ${when(q)}`, run: accountChange,
    if: (q) => (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'PRICEGAIN') || (q.has('THAN') && q.has('PORTFOLIO', 'WORTH', 'HAVE')) || (q.has('PORTFOLIO') && /^\W*(how'?s|how (is|are|was|has))\b/i.test(q.text) && !q.has('WORTH', 'HAVE', 'HOWMUCH'))) && (!q.has('DIFF') || q.has('THAN')) && !anything(q) && thanOk(q) && (!q.has('NOT') || (q.has('DEPOSIT') && !lows(q, 'NOT').some((w) => /never|don|didn|isn|aren/.test(w)) ))
      && (!q.has('PCT') || !q.has('DEPOSIT') || q.has('NOT')) && !lows(q, 'GAIN').some((w) => /^(earned|earn)$/.test(w)) },
  { id: 'cash-change', need: 'TIME CASH GAIN|LOSS|CHANGE|RISE|FALL', may: T, uses: 'CASH NOT THAN PCT', time: past, read: (q) => `how your ${q.has('NOT') ? 'holdings' : 'cash'} changed ${when(q)}`, run: cashChange, if: (q) => thanOk(q) && (!q.has('PCT') || q.has('NOT')) && !/\b(don|didn|isn|aren|never)/i.test(lows(q, 'NOT').join(' ')) && (q.has('NOT') || !lows(q, 'GAIN').some((w) => /^(made|make|making|earned|earn)$/.test(w))) },
  { id: 'symbol-change', need: 'SYM TIME', may: `${T} PRICE SHARES`, uses: 'PCT THAN', syms: [1, 6], time: past, rank: 2, read: (q) => `how ${joinAnd(q.syms.map((s) => s.symbol))} moved ${when(q)}`, run: symbolChange,
    // "NVDA this month" alone asks how it did.
    // "Is my account doing as well as VOO" isn't about VOO alone.
    if: (q) => thanOk(q) && (!q.has('PORTFOLIO') || /\bin my (portfolio|account)\b/i.test(q.text)) && (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') || q.tokens.length === q.syms.length + 1) && (q.syms.length === 1 || !q.has('THAN', 'TOTAL', 'PORTFOLIO')) },
  { id: 'group-change', need: 'GROUP TIME GAIN|LOSS|CHANGE|RISE|FALL', may: T, uses: 'PCT THAN', time: past, read: (q) => `how your ${NAMED[q.groups[0]]} did ${when(q)}`, run: groupChange, if: thanOk },
  { id: 'movers', need: 'TIME BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${T} WHICH GROUP COMPANY WINNERS WORSTS`, uses: 'BIGGEST SMALLEST PCT NUM LIST', groups: [0, 1], nums: [0, 1], time: past, rank: 1, read: (q) => `which holdings moved ${when(q)}, ${endOf(q)} first`, run: movers,
    if: (q) => n1(q) && (q.has('GAIN', 'LOSS', 'WINNERS', 'WORSTS', 'CHANGE', 'RISE', 'FALL') || (!q.has('WORTH', 'PORTFOLIO') && [...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].every((w) => /^(best|worst)$/.test(w) || (/^(top|bottom)$/.test(w) && q.has('GROUP', 'COMPANY'))))) && !biggestHolding(q) && (!q.has('PCT') || !q.has('PORTFOLIO')) },
  { id: 'what-moved', need: 'MOVERS|CHANGE|WHY', may: `PORTFOLIO HOLDINGS TIME WHICH HOWMUCH GROUP GAIN LOSS RISE FALL ALL COMPANY WORTH WHY`, uses: 'MOVERS BIGGEST NUM LIST', groups: [0, 1], nums: [0, 1], time: (t) => !t.future, rank: 3, read: (q) => `what moved your money ${q.time ? (q.time.today ? 'today' : when(q)) : 'today'}`, run: whatMoved,
    if: (q) => n1(q) && (q.has('MOVERS') || (q.has('WHY') && !!q.time && q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL')) || (/^\W*what('?s)?\b/i.test(q.text) && q.has('CHANGE') && !q.has('HOWMUCH', 'BIGGEST') && !q.groups.length)) },
  { id: 'side-over', need: 'TIME GAIN|LOSS|RISE|FALL', may: 'SHARES GAIN LOSS RISE FALL HAVE HOLDINGS GROUP COMPANY PORTFOLIO ALL', uses: 'HOWMANY LIST WHICH', groups: [0, 1], time: (t) => !t.future, rank: 3, read: (q) => `which holdings are ${down(q) ? 'down' : 'up'} ${q.time.today ? 'today' : when(q)}`, run: sideOver, if: (q) => up(q) !== down(q) && (anything(q) || (!q.time.today && q.has('WHICH', 'HOWMANY', 'LIST') && q.has('GROUP', 'HOLDINGS', 'COMPANY', 'WHICH'))) },
  { id: 'value-on', need: 'TIME WORTH|HOWMUCH|HAVE|PRICE|SHARES|CASH|CLOSE', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL PRICE SHARES HOLDINGS SYM IT', uses: 'CASH HOWMANY CLOSE', syms: [0, 1], time: (t) => !t.today && !t.future, read: (q) => `what ${q.syms[0] ? q.syms[0].symbol : q.has('CASH') ? 'your cash' : 'your account'} was ${periodText(q.time)}`, run: valueOn,
    if: (q) => !ownedWhat(q) && (q.syms.length ? q.has('WORTH', 'HAVE', 'PRICE', 'SHARES', 'HOWMUCH') || (q.has('CLOSE') && q.time.kind === 'point') : !q.has('PRICE', 'SHARES', 'HOWMANY') && q.has('WORTH', 'HAVE', 'CASH', 'PORTFOLIO')) && !(q.has('HOLDINGS') && !q.syms.length) },
  { id: 'high-low', need: 'PEAK|TROUGH|BIGGEST|SMALLEST|RANGED', may: 'IT RANGED PORTFOLIO WORTH HOWMUCH TOTAL TIME OFF HAVE CHANGE LOSS GAIN FALL PEAK TROUGH EVER HOLDINGS REACH', uses: 'BIGGEST SMALLEST WHEN UNDER OVER PCT', time: (t) => !t.future && t.kind === 'span' || !!t.today, rank: 1, read: (q) => `the ${q.has('TROUGH', 'SMALLEST') && !q.has('PEAK') ? 'lowest' : 'highest'} value I’ve saved`, run: highLow,
    if: (q) => !q.has('HOLDINGS') && (!q.time?.today || (YES(q) && q.has('PEAK', 'TROUGH'))) && (!lows(q, 'RANGED').includes('range') || q.has('PORTFOLIO', 'WORTH', 'TIME')) && (q.has('PEAK', 'TROUGH', 'RANGED') || (/\bat (?:its|the) (?:highest|lowest)\b/.test(q.lower) && q.has('PORTFOLIO')) || (/^\W*is (this|it|that)\b.*\b(highest|lowest)\b/i.test(q.text) && onlyTags(q, 'BIGGEST', 'SMALLEST', 'IT', 'TIME', 'EVER', 'PORTFOLIO', 'WORTH')) || (/\b(highest|lowest|most|least|max\w*|min\w*|biggest|largest)\b( (total |account |portfolio )?(value|balance|worth)|.*\b(my|the) (account|portfolio|balance)\b.*\b(been|had|was|hit|reached|worth|got|gone|went|fell|dropped|climbed)\b)/i.test(q.text) && q.has('WORTH', 'PORTFOLIO') && !q.has('GAIN', 'LOSS', 'CHANGE', 'FALL'))) },
  { id: 'best-day', need: 'DAY|TIME|WHEN BIGGEST|SMALLEST', may: 'PORTFOLIO GAIN LOSS CHANGE RISE FALL TIME HOWMUCH EVER HAVE SYM TOTAL HOLDINGS', uses: 'BIGGEST SMALLEST WHEN PCT', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 2, read: (q) => `the ${endOf(q)} day I’ve saved`, run: bestDay, if: (q) => (q.has('DAY') || oneDay(q) || (lows(q, 'WHEN').some((w) => /day/.test(w)) && (q.has('GAIN', 'LOSS') || /\b(?:best|worst)\b/.test(q.lower)))) && (['best', 'worst', 'both'].includes(endOf(q)) || (endOf(q) === 'most' && q.has('CHANGE') && q.has('DAY'))) },
  { id: 'count-days', need: 'DAY|BADDAYS|GOODDAYS|HOWMANY|WHEN GAIN|LOSS|RISE|FALL|BADDAYS|GOODDAYS', may: 'BADDAYS GOODDAYS PORTFOLIO HAVE TIME SYM TOTAL HOLDINGS EVER', uses: 'HOWMANY DAY WHICH WHEN LIST LAST MORE LESS THAN OVER UNDER NUM PCT', nums: [0, 1], syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 2, read: () => 'how many days were up or down', run: countDays,
    // "Red days", "days I was down", "which days were green". "Day P&L" is about today.
    if: (q) => (!/\bsince\b/i.test(q.text) || !!q.time) && q.has('DAY', 'BADDAYS', 'GOODDAYS', 'WHEN') && (/\bdays\b/.test(q.lower) || q.has('BADDAYS', 'GOODDAYS')) && (!q.has('WHEN') || lows(q, 'WHEN').some((w) => /\bdays?\b/.test(w) || (w === 'when' && /\bdays\b/.test(q.lower)))) && lows(q, 'LAST').every((w) => /^(?:recent|recently|lately)$/.test(w)) && (!q.has('MORE', 'LESS', 'THAN') || (q.has('BADDAYS', 'LOSS') && q.has('GOODDAYS', 'GAIN'))) && !q.has('BIGGEST', 'SMALLEST') && !/\b(?:until|till|if|should|will)\b/.test(q.lower)
      && (q.nums.length ? q.has('OVER') !== q.has('UNDER') && !(up(q) && down(q)) && ['usd', 'plain', 'pct'].includes(q.nums[0].unit) && !TO_LEVEL.test(q.lower) && !/\b(?:above|below|under|account|portfolio|balance|value) \$?\d/.test(q.lower) && (q.nums[0].unit === 'pct' || q.nums[0].v < 20000) : !q.has('OVER', 'UNDER', 'PCT')) },
  { id: 'streak', need: 'STREAK', may: 'BADDAYS GOODDAYS PORTFOLIO HAVE TIME SYM GAIN LOSS RISE FALL EVER HOWLONG', uses: 'HOWMANY BIGGEST SMALLEST DAY NUM', syms: [0, 1], nums: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 1, read: () => 'days up or down in a row', run: streak, if: (q) => (!q.nums.length || (q.nums[0].unit === 'plain' && q.nums[0].v < 60 && YES(q) && q.has('GAIN', 'LOSS', 'RISE', 'FALL', 'BADDAYS', 'GOODDAYS') && !/^\W*(?:will|does|do)\b/.test(q.lower))) && !q.time || /\b(longest|most|biggest|best|worst)\b/i.test(q.text) },
  { id: 'versus', need: 'TIME BENCH|SYM|GROUP', may: `${T} BENCH SYM GROUP BEAT PRICE COMPARED`, uses: 'THAN DIFF MORE LESS OVER UNDER NOT DEPOSIT PCT WHICH OTHER', syms: [0, 2], groups: [0, 2], time: (t) => !t.future, rank: 3, read: (q) => `${joinAnd((sides(q) ?? []).map((k) => ({ me: 'your account', market: 'the market', rest: 'the rest of your holdings' })[k] ?? (k.startsWith('group:') ? `your ${NAMED[k.slice(6)]}` : k)))} compared ${q.time.today ? 'today' : when(q)}`, run: versus,
    // Deposits are always left out, so "ignoring what I added" is acted on; any other "not" isn't.
    if: (q) => versusIs(q) && (!q.has('OTHER') || lows(q, 'OTHER').some((w) => /^(rest|others?|else)$/.test(w))) && (!q.has('WHICH') || meSide(q) || (two(q) === 2 && q.syms.length + new Set(q.groups).size === 2)) && (q.has('BENCH', 'BEAT') || two(q) === 2 || q.syms.some((s) => BROAD_FUNDS.includes(s.symbol))) && two(q) >= 1 && two(q) <= 2 && !(q.syms.length === 1 && two(q) === 1 && !q.has('BEAT') && !BROAD_FUNDS.includes(q.syms[0].symbol))
      && !(q.time.today && new Set(q.groups).size === 2) && !(two(q) === 2 && meToo(q) && !/\bfor me\b/i.test(q.text) && !q.has('OTHER')) && (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'BEAT', 'BENCH') || !q.has('WORTH', 'HAVE', 'HOWMUCH', 'PRICE')) && (q.has('NOT') ? q.has('DEPOSIT') && lows(q, 'NOT').every((w) => /ignor|counting|including|leav|exclud|without|minus|except/.test(w)) : !q.has('DEPOSIT')) },
  { id: 'market-change', need: 'BENCH TIME', may: 'GAIN LOSS CHANGE RISE FALL HOWMUCH BENCH', uses: 'PCT', time: (t) => !t.future, read: (q) => `the market ${q.time.today ? 'today' : when(q)}`, run: marketChange, if: (q) => direction(q) === 0 && !/\b(i|me|my)\b/i.test(q.text) },
  { id: 'versus-when', need: 'BENCH|BEAT|SYM', may: `${T} BENCH SYM BEAT`, uses: 'THAN DIFF MORE LESS OVER UNDER WHICH COMPARED', syms: [0, 2], time: () => false, rank: -1, read: () => 'you against the market', run: noPeriod, if: (q) => (versusIs(q) || q.has('COMPARED')) && !q.has('SINCEBUY') && (!q.has('WHICH') || meSide(q)) },
  { id: 'better-than-fund', need: 'WHICH|LIST|HOWMANY|HOLDINGS BENCH|SYM BEAT|THAN|OVER|UNDER', may: `${T} GROUP HOLDINGS BENCH SYM BEAT SINCEBUY COMPANY`, uses: 'WHICH LIST HOWMANY THAN MORE LESS OVER UNDER', syms: [0, 1], groups: [0, 1], time: (t) => !t.future, rank: 4, read: (q) => `holdings against the market fund you hold, ${q.time ? (q.time.today ? 'today' : when(q)) : 'since you bought'}`, run: betterThanFund,
    if: (q) => (q.has('BENCH') || BROAD_FUNDS.includes(q.syms[0]?.symbol)) && q.has('WHICH', 'LIST', 'HOWMANY') && !q.has('WORTH') && !meSide(q) },
];

/** "How much is my biggest holding up": the largest one, not the one that gained most. */
function biggestHolding(q) {
  const at = q.tokens.findIndex((t) => t.tag === 'BIGGEST' || t.tag === 'SMALLEST');
  return at >= 0 && /^(biggest|largest|smallest|top|main|heaviest|tiniest|single biggest|single largest|biggest single|largest single)$/.test(q.tokens[at].low) && ['HOLDINGS', 'GROUP', 'COMPANY'].includes(q.tokens[at + 1]?.tag) && q.tokens.slice(at + 2).some((t) => ['GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL'].includes(t.tag)) && !/\b(which|who)\b/i.test(q.text);
}
