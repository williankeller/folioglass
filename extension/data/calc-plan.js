// Ask's calculations about targets, taxes, earnings dates and what your funds
// hold. Pure functions; see calculator.js.

import { targetPlan, validTargets } from './extras.js';
import { lookThrough, ETF_HOLDINGS, HOLDINGS_AS_OF } from './etfs.js';
import { KNOWN_ETFS } from './portfolio.js';
import { dividendCalendar } from './dividends.js';
import { FUND_FEES, FEES_AS_OF } from './fund-fees.js';
import { classesOf, insideFund, viaFunds } from './calc-holdings.js';
import { money, signed, pct, qty, joinAnd, plural, usd, per, num, date, day, DAY_MS, needHome, needWhole, needAllReturns, needDetails, needActivity, costOf, heldOrSay, notHeld, unreadNote, Decline } from './calc-kit.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const startOf = (t) => new Date(t).setHours(0, 0, 0, 0);
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const isAre = (g) => (g === 'Crypto' || g === 'Cash' ? 'is' : 'are');

// ---- Targets --------------------------------------------------------------------------------

const planOf = (book) => {
  needHome(book);
  if (!validTargets(book.targets)) throw new Decline('missing', 'You haven’t set a target allocation yet. Set one in Settings → Target allocation.', { need: { targets: true } });
  return targetPlan(needWhole(book), book.targets);
};
const points = (r) => `${Math.abs(r.drift).toFixed(1)} points ${r.drift > 0 ? 'over' : 'under'}`;

function targetGap(q, book) {
  const plan = planOf(book);
  const names = q.has('CASH') ? [...q.groups, 'Cash'] : q.groups;
  let rows = names.length ? plan.rows.filter((r) => names.includes(r.group)) : plan.rows;
  if (!rows.length) return { headline: `You have no ${joinAnd(names)} and no target for it.`, values: [], steps: [] };
  // "Which am I over on": only those.
  const over = q.has('OVER', 'MORE') || /\b(overweight|over target)\b/.test(q.lower);
  const under = q.has('UNDER', 'LESS') || /\b(underweight|under target)\b/.test(q.lower);
  if (!names.length && over !== under) {
    rows = rows.filter((r) => (over ? r.drift >= 0.05 : r.drift <= -0.05));
    if (!rows.length) return { headline: `Nothing is ${over ? 'over' : 'under'} its target.`, values: [], steps: plan.rows.map((r) => `${r.group}: ${pct(r.current)} against ${pct(r.target, 0)}`) };
  }
  const say = (r) => (Math.abs(r.drift) < 0.05 ? `${r.group} ${isAre(r.group)} on target (${pct(r.current)})` : `${r.group} ${isAre(r.group)} ${points(r)} (${pct(r.current)} against ${pct(r.target, 0)}): ${money(Math.abs(r.dollars))} too ${r.dollars < 0 ? 'much' : 'little'}`);
  // Buying with new money makes the total bigger, so it takes more than moving money you have.
  const [r] = rows;
  const fresh = q.has('BUY') && rows.length === 1 && r.dollars > 0 && r.target < 100 && r.group !== 'Cash' ? r.dollars / (1 - r.target / 100) : null;
  return {
    headline: `${rows.map(say).join('. ')}.${fresh != null ? ` That’s if you move money you already have here; with new money it would take ${money(fresh)}.` : ''}`,
    values: [...rows.flatMap((x) => [per(`${x.group} off target`, x.drift), usd(`${x.group} ${x.dollars < 0 ? 'over' : 'short'} by`, Math.abs(x.dollars)), per(`${x.group} now`, x.current), per(`${x.group} target`, x.target)]), ...(fresh != null ? [usd('With new money', fresh)] : [])],
    steps: rows.map((x) => `${x.group}: ${pct(x.target, 0)} of ${money(plan.total)} = ${money((x.target / 100) * plan.total)}, you have ${money((x.current / 100) * plan.total)}, so ${signed(x.dollars)}`),
    notes: fresh != null ? [] : ['The dollar amounts assume moving money you already have here. New deposits would change the total.'], source: 'Your targets from Settings',
  };
}

function depositEffect(q, book) {
  const a = needWhole(book);
  const x = q.nums[0].v;
  const name = q.groups[0];
  const g = a.groups.find((y) => y.name === name) ?? { value: 0, pct: 0 };
  // A deposit is new money. A plain buy comes from your cash as far as it goes.
  const deposit = q.has('DEPOSIT');
  const fresh = deposit ? x : Math.max(0, x - Math.max(0, a.cash));
  const total = a.total + fresh;
  const after = ((g.value + x) / total) * 100;
  return {
    headline: `${name} would be ${pct(after)} of your portfolio, up from ${pct(g.pct)}${deposit ? '' : fresh > 0 ? `, with ${money(fresh)} of new money on top of your cash` : ', paid from your cash'}.`,
    values: [per(`${name} after`, after), usd(`${name} after`, g.value + x)], steps: [`(${money(g.value)} + ${money(x)}) ÷ ${fresh > 0 ? `(${money(a.total)} + ${money(fresh)})` : money(a.total)} = ${pct(after, 2)}`],
  };
}

// ---- Tax ------------------------------------------------------------------------------------

function losses(q, book) {
  const kind = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' }[q.groups[0]];
  const name = q.groups[0] ? { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' }[q.groups[0]] : 'holdings';
  let rows;
  if (q.syms.length) {
    const missing = q.syms.filter((s) => !heldOrSay(book, s));
    if (missing.length) return notHeld(missing[0].symbol);
    rows = q.syms.map((s) => costOf(book, s.symbol));
  } else rows = needAllReturns(book).rows.filter((r) => !kind || book.held(r.symbol).kind === kind);
  const all = rows;
  rows = rows.filter((r) => r.totalReturn < 0).sort((a, b) => a.totalReturn - b.totalReturn);
  const total = rows.reduce((n, r) => n + r.totalReturn, 0);
  return {
    headline: rows.length ? `${joinAnd(rows.map((r) => `${r.symbol} is down ${money(-r.totalReturn)}`))} against your average cost${rows.length > 1 ? `, ${money(-total)} together` : ''}.`
      : q.syms.length ? `${joinAnd(all.map((r) => `${r.symbol} is up ${money(r.totalReturn)}`))} against your average cost, so there’s no loss to harvest.` : `None of your ${name} ${name === 'crypto' ? 'is' : 'are'} below what you paid, so there are no losses to harvest.`,
    values: [usd('Unrealized losses', total), num('Holdings', rows.length), ...rows.map((r) => usd(r.symbol, r.totalReturn))],
    steps: rows.map((r) => `${r.symbol}: worth ${money(r.value)} − paid ${money(r.cost)} = ${signed(r.totalReturn)}`),
    notes: ['Based on average cost. Single lots inside a holding with a gain could still be at a loss, and I can’t see lots.', 'A loss doesn’t count if you buy the same thing 30 days before or after selling (a wash sale).', ...(q.groups[0] === 'Stocks' ? ['Your ETFs aren’t counted here.'] : [])],
  };
}

const OTHERS = 'Buys in other accounts, or by a spouse, count too, and I can’t see those.';
const PAST_SALE = /\b(did|was|were|have) (i|my|the|that|it)\b(?!.*\bbought\b)|\b(did|have|had) i (do|have|make|made|trigger|get)\b/;

/**
 * Wash sales: whether selling now would be one, when it's safe to buy back
 * after a sale, or when it's safe to sell after a buy. A wash sale is a sale at
 * a loss with a buy of the same thing within 30 days before or after.
 */
function wash(q, book) {
  const { symbol } = q.syms[0];
  const today = startOf(book.now);
  const start = addDays(today, -61);
  const items = needActivity(book, start, 'the wash-sale window').filter((a) => a.symbol === symbol);
  const p = heldOrSay(book, q.syms[0]);
  const sales = items.filter((a) => a.kind === 'sell' && a.date >= start).sort((a, b) => b.date - a.date);
  const said = q.times.find((t) => !t.today && t.kind === 'point' && t.from < today);
  const asked = said ? sales.find((s) => s.date >= said.from && s.date <= said.to) : sales[0];
  const buyBack = q.has('BUY') && !/\b(bought|have i bought)\b(?! back)/.test(q.lower) && !(q.has('SELL') && /\bif i (sold|sell|buy .* (and|then) sell)\b|\b(can|could|should) i sell\b/.test(q.lower));

  if (buyBack) {
    if (said && !asked) throw new Decline('not-in-data', `I don’t see a ${symbol} sale on ${day(said.from)} in your History.`);
    if (!asked) return { headline: `You haven’t sold ${symbol} in the last 30 days, so buying it now wouldn’t make a past sale a wash sale.`, values: [num('Sales in the last 30 days', 0)], steps: [`Checked your History from ${day(start)} to today`], notes: [OTHERS] };
    const safe = addDays(asked.date, 31);
    const notes = ['It only matters if that sale was at a loss.', OTHERS];
    const others = sales.filter((s) => s !== asked && addDays(s.date, 31) > today);
    if (safe <= today) return { headline: `You can buy ${symbol} now without a wash sale on the ${day(asked.date)} sale: the 30 days after it ended on ${day(addDays(asked.date, 30))}.`, values: [date('First safe day', safe)], steps: [`Sold on ${day(asked.date)}; first safe day ${day(safe)}`], notes };
    return { headline: `${day(safe)} is the first day you can buy ${symbol} again without a wash sale on the ${day(asked.date)} sale.`, values: [date('First safe day', safe)], steps: [`Sold ${asked.shares != null ? `${qty(asked.shares)} ` : ''}${symbol} on ${day(asked.date)}`, `The window is 30 days after the sale: through ${day(addDays(asked.date, 30))}`], notes: [...(others.length ? [`You also sold ${symbol} on ${joinAnd(others.map((s) => day(s.date)))}.`] : []), ...notes] };
  }

  const from = addDays(today, -30);
  const buys = items.filter((a) => a.kind === 'buy' && a.date >= from).sort((a, b) => b.date - a.date);
  if (!p) return { ...notHeld(symbol), headline: `You don’t hold any ${symbol}, so there’s nothing to sell.` };
  const r = costOf(book, symbol);
  const loss = r.totalReturn;
  const checked = [`Checked your History from ${day(from)} to today: ${plural(buys.length, 'buy')} of ${symbol}`, `${money(r.value)} − ${money(r.cost)} paid = ${signed(loss)}`];
  const div = book.holdings[symbol]?.dividends?.length;
  const notes = [...(div ? ['If you reinvest dividends automatically, each reinvestment counts as a buy.'] : []), OTHERS];
  const days = joinAnd(buys.map((b) => day(b.date)));
  const values = [num('Buys in the last 30 days', buys.length), usd('If sold today', loss)];
  // "When can I sell without a wash sale": 31 days after the last buy.
  if (q.has('WHEN', 'HOWLONG', 'FIRST') && q.has('SELL')) {
    const safe = buys.length ? addDays(buys[0].date, 31) : today;
    return { headline: buys.length ? `${day(safe)}: your last ${symbol} buy was ${day(buys[0].date)}, so its 30 days end the day before.${loss >= 0 ? ` But all of it today would be a gain of ${money(loss)}, and a wash sale needs a loss.` : ''} After selling, don’t buy it again for 30 days.` : `Now: you haven’t bought ${symbol} in the last 30 days. After selling, don’t buy it again for 30 days.`, values: [date('First safe day', safe), ...values], steps: checked, notes };
  }
  const outcome = `all of it today would be a ${loss < 0 ? 'loss' : 'gain'} of ${money(Math.abs(loss))}`;
  return {
    headline: loss >= 0 ? `Selling ${symbol} now wouldn’t be a wash sale on average cost: ${outcome}, and the rule is only about losses.${buys.length ? ` You did buy on ${days}, so shares you sell at a loss could count.` : ''}`
      : buys.length ? `Selling ${symbol} at a loss now would be at least partly a wash sale: you bought it in the last 30 days (${days}). Selling ${outcome}.`
        : `Selling ${symbol} now wouldn’t be a wash sale, unless you buy it again within 30 days: you haven’t bought any in the last 30 days. Selling ${outcome}.`,
    values, steps: checked, notes,
  };
}

/** A sale that already happened: the facts are shown, but not a verdict, since that depends on lots. */
function pastWash(q, book) {
  const { symbol } = q.syms[0];
  const items = needActivity(book, addDays(startOf(book.now), -61), 'the wash-sale window').filter((a) => a.symbol === symbol);
  const [sale] = items.filter((a) => a.kind === 'sell').sort((a, b) => b.date - a.date);
  if (!sale) throw new Decline('not-in-data', `I don’t see a ${symbol} sale in your History, so there’s nothing to check.`);
  const near = items.filter((a) => a.kind === 'buy' && Math.abs(a.date - sale.date) <= 30.5 * DAY_MS);
  throw new Decline('not-in-data', `Whether a past sale was a wash sale depends on which lots were sold, which I can’t see. Your last ${symbol} sale was ${day(sale.date)}, and your History shows ${near.length ? `buys on ${joinAnd(near.map((b) => day(b.date)))}` : 'no buys'} within 30 days of it. Your tax form (1099-B) has the answer.`);
}

// ---- Earnings ---------------------------------------------------------------------------------

/** Coming reports of what you hold now. */
const upcoming = (book) => {
  const d = needDetails(book, 'your holdings’ earnings dates');
  return Object.entries(d.holdings).filter(([s, h]) => h.earnings?.date >= startOf(book.now) && book.held(s)).map(([s, h]) => ({ s, ...h.earnings })).sort((a, b) => a.date - b.date);
};
const when = (e) => `${day(e.date)}${e.timing ? ` (${e.timing.toLowerCase()})` : ''}`;
/** "My earnings" can be what you made. Company reports are asked about with a date, a report or a company. */
const aboutReports = (q) => q.has('WHEN', 'WHICH', 'EXPECTED', 'COMPANY', 'HOLDINGS', 'GROUP', 'FIRST', 'LIST') || q.tokens.some((t) => t.tag === 'EARNINGS' && /report|date|call/.test(t.low)) || (!!q.time && !/\bmy\b|\bi\b/.test(q.lower));
const PAST = /\b(was|were|did|had|last|beat|miss|missed|how was|how were)\b/;

function earningsFor(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, q.syms[0]);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I haven’t read its earnings date.`);
  if (p.kind !== 'stock') throw new Decline('not-in-data', `${symbol} is ${p.kind === 'crypto' ? 'a coin' : 'a fund'}, so it doesn’t report earnings.`);
  const e = upcoming(book).find((x) => x.s === symbol);
  if (!book.holdings[symbol]) throw new Decline('missing', `I haven’t read ${symbol}’s page yet.`, { need: { details: true } });
  if (!e) throw new Decline('not-in-data', `Robinhood’s page for ${symbol} didn’t show an upcoming earnings date when I read it.`);
  const t = q.time?.ahead ?? q.time;
  const inTime = !t || (e.date >= startOf(t.from) && e.date <= (t.calendarTo ?? t.to));
  return { headline: `${inTime ? '' : 'No: '}${symbol} is expected to report on ${when(e)}, in ${plural(Math.round((e.date - startOf(book.now)) / DAY_MS), 'day')}.`, values: [date(`${symbol} earnings`, e.date)], steps: [`From ${symbol}’s Robinhood page, read ${day(book.details.readAt)}`], notes: ['Companies can move this date.'] };
}

function earningsList(q, book) {
  const t = q.time?.ahead ?? q.time;
  const to = t ? t.calendarTo ?? t.to : Infinity;
  const from = t ? Math.max(startOf(t.from), startOf(book.now)) : -Infinity;
  const a = needHome(book);
  const known = upcoming(book);
  // A company that wasn't read could be the first to report, or in the period asked about.
  const unread = a.positions.filter((p) => p.kind === 'stock' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read the page of ${joinAnd(unread)} yet, so this list would be incomplete.`, { need: { details: true } });
  const undated = a.positions.filter((p) => p.kind === 'stock' && !known.some((e) => e.s === p.symbol)).map((p) => p.symbol);
  const notes = ['Companies can move these dates.', ...(undated.length ? [`Robinhood showed no coming date for ${joinAnd(undated)}.`] : [])];
  const all = known.filter((e) => e.date <= to && e.date >= from);
  const label = t ? `${/^(the|[A-Z])/.test(t.label) ? 'in ' : ''}${t.label}` : '';
  if (!all.length) return { headline: `None of your holdings are expected to report ${label || 'soon'}${undated.length ? `, though Robinhood showed no date for ${joinAnd(undated)}` : ''}.`, values: [num('Reporting', 0)], steps: ['From each holding’s Robinhood page'], notes };
  const rows = all.map((e) => ({ ...e, p: book.held(e.s) }));
  const share = rows.reduce((n, e) => n + e.p.pct, 0);
  const value = rows.reduce((n, e) => n + e.p.value, 0);
  const wantsShare = q.has('PCT', 'HOWMUCH', 'PORTFOLIO', 'WORTH');
  const [first] = rows;
  const lead = !wantsShare && !q.has('LIST', 'HOWMANY') && (!t || q.has('FIRST')) ? `${first.s} reports first, on ${when(first)}. ${rows.length > 1 ? `Then ${joinAnd(rows.slice(1, 4).map((e) => `${e.s} ${day(e.date)}`))}.` : ''}`.trim()
    : `${q.has('HOWMANY') ? `${plural(rows.length, 'holding')}: ` : ''}${joinAnd(rows.map((e) => `${e.s} (${day(e.date)})`))} ${rows.length === 1 ? 'reports' : 'report'}${t ? ` ${label}` : ''}.${wantsShare ? ` Together they’re ${pct(share)} of your portfolio (${money(value)}).` : ''}`;
  return { headline: lead, values: [date(first.s, first.date), num('Reporting', rows.length), per('Share of portfolio', share), usd('Value', value)], steps: rows.map((e) => `${e.s}: ${when(e)}, ${pct(e.p.pct)} of your portfolio`), source: `Each holding’s Robinhood page, read ${day(book.details.readAt)}`, notes };
}

/** "Is the next NVDA report before or after its dividend?" */
function earningsVsDividend(q, book) {
  const { symbol } = q.syms[0];
  const report = earningsFor({ ...q, time: null }, book);
  const e = report.values[0].v;
  const d = needDetails(book, 'your dividends');
  const next = dividendCalendar({ [symbol]: d.holdings[symbol] }, d.income?.pending ?? [], book.now, 365).entries.find((x) => x.symbol === symbol && x.date >= startOf(book.now));
  if (!next) throw new Decline('not-in-data', `${report.headline} I don’t see a dividend coming from ${symbol} to compare it with.`);
  const word = startOf(e) === startOf(next.date) ? 'the same day as' : e < next.date ? 'before' : 'after';
  return { headline: `${symbol} is expected to report on ${day(e)}, ${word} its next dividend on ${day(next.date)}${next.status === 'estimated' ? ' (estimated from past payments)' : ''}.`, values: [date(`${symbol} earnings`, e), date(`${symbol} dividend`, next.date)], steps: [...report.steps, `Next dividend: ${day(next.date)}, ${next.status}`], notes: report.notes };
}

// ---- Through funds ------------------------------------------------------------------------------

const about = `Fund weights are approximate (as of ${HOLDINGS_AS_OF}), and only each fund’s largest holdings are listed, so treat the fund part as an estimate.`;

function through(q, book) {
  const a = needHome(book);
  const lt = lookThrough(a);
  const funds = q.syms.filter((s) => KNOWN_ETFS.has(s.symbol)).map((s) => s.symbol);
  const target = q.syms.filter((s) => !KNOWN_ETFS.has(s.symbol));
  if (target.length !== 1) throw new Decline('unclear', 'Ask about one company at a time, for example “how much NVDA do I own through my funds?”');
  const { symbol } = target[0];
  const notHeldFunds = funds.filter((f) => !book.held(f));
  if (notHeldFunds.length) return { headline: `You don’t hold ${joinAnd(notHeldFunds)}.`, values: [], steps: [] };
  const blind = funds.filter((f) => !ETF_HOLDINGS[f]);
  if (blind.length) throw new Decline('not-in-data', `I don’t have the holdings of ${joinAnd(blind)}, so I can’t see what’s inside.`);
  const both = classesOf(target[0]);
  const name = both.length > 1 ? 'Alphabet (GOOGL and GOOG)' : symbol;
  const found = lt.rows.filter((r) => both.includes(r.symbol));
  const unknown = lt.unknownFunds.length ? [`I don’t have holdings data for ${joinAnd(lt.unknownFunds)}, so anything inside ${lt.unknownFunds.length === 1 ? 'it' : 'them'} isn’t counted.`] : [];
  if (!found.length) {
    if (!lt.funds.length && lt.unknownFunds.length) throw new Decline('not-in-data', `I don’t have the holdings of ${joinAnd(lt.unknownFunds)}, so I can’t see what’s inside.`);
    const own = heldOrSay(book, target[0]);
    return { headline: `${own ? `You hold ${money(own.value)} of ${name} directly, and it` : `You don’t hold ${name} directly, and it`} isn’t among the largest holdings of your funds.`, values: [usd('Directly', own?.value ?? 0), usd('Through funds', 0)], steps: [`Looked through ${lt.funds.length ? joinAnd(lt.funds) : 'no funds'}`], notes: [about, ...unknown] };
  }
  const direct = found.reduce((n, r) => n + r.direct, 0);
  const via = [];
  for (const v of found.flatMap((r) => r.via)) {
    if (funds.length && !funds.includes(v.fund)) continue;
    const row = via.find((x) => x.fund === v.fund);
    if (row) { row.value += v.value; row.weight += v.weight; } else via.push({ ...v });
  }
  const viaTotal = via.reduce((n, v) => n + v.value, 0);
  const total = direct + viaTotal;
  const steps = [...(direct ? [`Directly: ${money(direct)}`] : ['Directly: none']), ...via.map((v) => `${v.fund}: ${money(book.held(v.fund).value)} × ${qty(v.weight)}% = ${money(v.value)}`), `Through funds: ${money(viaTotal)}`];
  const values = [...via.map((v) => usd(`Through ${v.fund}`, v.value)), ...(funds.length ? [] : [usd('In total', total), per('Share of portfolio', (total / a.total) * 100)]), usd('Directly', direct), usd('Through funds', viaTotal)];
  if (funds.length) {
    const none = funds.filter((f) => !via.some((v) => v.fund === f));
    return {
      headline: `${via.length ? `You own about ${joinAnd(via.map((v) => `${money(v.value)} of ${name} through ${v.fund}`))}` : `${joinAnd(funds)} ${funds.length > 1 ? 'don’t' : 'doesn’t'} list ${name} among ${funds.length > 1 ? 'their' : 'its'} largest holdings`}${direct ? `, on top of ${money(direct)} held directly` : ''}.${via.length && none.length ? ` ${joinAnd(none)} ${none.length > 1 ? 'don’t' : 'doesn’t'} list it among the largest holdings.` : ''}`,
      values, steps, notes: [about],
    };
  }
  return {
    headline: `Counting your funds, you own about ${money(total)} of ${name}, ${pct((total / a.total) * 100)} of your portfolio: ${money(direct)} directly and ${via.length ? `about ${money(viaTotal)} through ${joinAnd(via.map((v) => v.fund))}` : 'none among your funds’ largest holdings'}.`,
    values, steps, notes: [about, ...unknown],
  };
}

/** "What percent of VOO is NVDA", "how much Apple is in VOO": the company's weight, and your slice of it. */
function insideOne(q, book) {
  needHome(book);
  const { f, c } = insideFund(q);
  const list = ETF_HOLDINGS[f.symbol];
  if (!list) throw new Decline('not-in-data', `I don’t have the holdings of ${f.symbol}, so I can’t see what’s inside.`);
  const both = classesOf(c);
  const name = both.length > 1 ? 'Alphabet (GOOGL and GOOG)' : c.symbol;
  const weight = both.reduce((n, s) => n + (list[s] ?? 0), 0);
  if (!weight) throw new Decline('not-in-data', `${name} isn’t among the largest holdings I have for ${f.symbol}, so if it’s in there, it’s a small part.`);
  const p = heldOrSay(book, f);
  const mine = p ? (p.value * weight) / 100 : null;
  return {
    headline: `${name} is about ${pct(weight)} of ${f.symbol} (as of ${HOLDINGS_AS_OF})${p ? `, so your ${money(p.value)} of ${f.symbol} includes about ${money(mine)} of it` : `. You don’t hold ${f.symbol}`}.`,
    values: [per(`${name} in ${f.symbol}`, weight), ...(p ? [usd(`${name} through ${f.symbol}`, mine)] : [])],
    steps: p ? [`${money(p.value)} × ${qty(weight)}% = ${money(mine)}`] : [], notes: [about],
  };
}

/** "What's in VOO": its largest holdings on file. */
function whatsInside(q, book) {
  const [{ symbol }] = q.syms;
  const list = ETF_HOLDINGS[symbol];
  if (!list) throw new Decline('not-in-data', `I don’t have the holdings of ${symbol}, so I can’t see what’s inside.`);
  const top = Object.entries(list).sort((x, y) => y[1] - x[1]).slice(0, 10);
  const p = needHome(book) && book.held(symbol);
  return {
    headline: `The largest holdings I have for ${symbol} (as of ${HOLDINGS_AS_OF}) are about ${joinAnd(top.map(([s, w]) => `${s} ${pct(w)}`))}.`,
    values: top.map(([s, w]) => per(`${s} in ${symbol}`, w)), steps: p ? top.map(([s, w]) => `${s}: ${qty(w)}% of your ${money(p.value)} = ${money((p.value * w) / 100)}`) : [], notes: [about],
  };
}

function ownAny(q, book) {
  const s = q.syms[0];
  const p = heldOrSay(book, s);
  const lt = lookThrough(needHome(book));
  const both = classesOf(s);
  if (lt.rows.some((r) => both.includes(r.symbol) && r.viaFunds > 0)) return through(q, book);
  return p ? { headline: `Yes: ${qty(p.quantity)} ${p.symbol}, worth ${money(p.value)}, ${pct(p.pct)} of your portfolio.`, values: [usd(p.symbol, p.value), num('Shares', p.quantity), per('Share of portfolio', p.pct)], steps: [`${qty(p.quantity)} × ${money(p.price)} = ${money(p.value)}`] } : notHeld(s.symbol);
}

// ---- What funds cost ----------------------------------------------------------------------------

const FEE_DAY = new Date(`${FEES_AS_OF}T12:00:00`).getTime();
const rate = (n) => `${qty(n)}%`;

function fundFees(q, book) {
  const a = needHome(book);
  const note = 'Funds take their fee out of the price a little each day, so it never shows as a payment. Fees change; these are from each fund company’s site.';
  if (q.syms.length === 1) {
    const { symbol } = q.syms[0];
    const p = heldOrSay(book, q.syms[0]);
    const fee = FUND_FEES[symbol];
    const isFund = KNOWN_ETFS.has(symbol) || !!fee;
    if (!isFund && p && p.kind !== 'etf') throw new Decline('not-in-data', `${symbol} isn’t a fund I know, so I don’t have a yearly fee for it.`);
    if (!fee) throw new Decline('not-in-data', `I don’t have ${symbol}’s fee: I couldn’t read it on the fund company’s site.`);
    if (!p) return { headline: `${symbol} charges ${rate(fee.pct)} a year, as of ${day(FEE_DAY)}. You don’t hold it.`, values: [per(`${symbol} fee`, fee.pct)], steps: [`${symbol}: ${rate(fee.pct)} a year`], notes: [note], source: fee.source };
    const cost = (p.value * fee.pct) / 100;
    return { headline: `${symbol} costs you about ${money(cost)} a year: it charges ${rate(fee.pct)}, as of ${day(FEE_DAY)}.`, values: [usd(`${symbol} fee a year`, cost), per(`${symbol} fee`, fee.pct)], steps: [`${money(p.value)} × ${rate(fee.pct)} = ${money(cost)}`], notes: [note], source: fee.source };
  }
  const picked = q.syms.length ? q.syms.map((s) => heldOrSay(book, s)).filter(Boolean) : a.positions;
  const funds = picked.filter((p) => p.kind === 'etf' || FUND_FEES[p.symbol]);
  if (!funds.length) return { headline: 'You don’t hold any funds I know, so there are no fund fees.', values: [usd('Fees a year', 0)], steps: [] };
  const known = funds.filter((p) => FUND_FEES[p.symbol]).map((p) => ({ s: p.symbol, value: p.value, pct: FUND_FEES[p.symbol].pct, cost: (p.value * FUND_FEES[p.symbol].pct) / 100 }));
  const missing = funds.filter((p) => !FUND_FEES[p.symbol]).map((p) => p.symbol);
  if (!known.length) throw new Decline('not-in-data', `I don’t have the fee of ${joinAnd(missing)}: I couldn’t read it on the fund company’s site.`);
  const total = known.reduce((n, x) => n + x.cost, 0);
  const top = q.has('BIGGEST', 'SMALLEST');
  const byRate = [...known].sort((x, y) => (q.has('SMALLEST') ? x.pct - y.pct : y.pct - x.pct));
  const lack = missing.length ? ` I don’t have the fee of ${joinAnd(missing)}, so ${missing.length === 1 ? 'it isn’t' : 'they aren’t'} counted.` : '';
  return {
    headline: top ? `${byRate[0].s} charges the ${q.has('SMALLEST') ? 'least' : 'most'}${missing.length ? ' of the funds I have fees for' : ''}: ${rate(byRate[0].pct)} a year, about ${money(byRate[0].cost)} for you, as of ${day(FEE_DAY)}.${lack}`
      : `${missing.length ? joinAnd(known.map((x) => x.s)) : `Your ${known.length === 1 ? 'fund' : 'funds'}`} ${known.length === 1 ? 'costs' : 'cost'} you about ${money(total)} a year in fees, as of ${day(FEE_DAY)}: ${joinAnd(known.map((x) => `${x.s} ${money(x.cost)} (${rate(x.pct)})`))}.${lack}`,
    values: [...(top ? [per(`${byRate[0].s} fee`, byRate[0].pct)] : [usd('Fees a year', total)]), ...known.map((x) => usd(`${x.s} fee a year`, x.cost))],
    steps: known.map((x) => `${x.s}: ${money(x.value)} × ${rate(x.pct)} = ${money(x.cost)}`), notes: [note], source: joinAnd(known.map((x) => FUND_FEES[x.s].source)),
  };
}

const coming = (t) => !t.past && !t.yesterday && !t.ago && !t.rolling && (t.future || !!t.ahead || !!t.calendarTo || !!t.today);
const allows = (q, tag, next) => !q.has(tag) || q.tokens[q.tokens.findIndex((t) => t.tag === tag) + 1]?.tag === next;
const buysBack = (q) => q.has('BUY') && q.has('SELL') && q.has('WHEN', 'HOWLONG', 'FIRST') && /\bsold\b/.test(q.lower);

export const PLAN = [
  { id: 'target-gap', need: 'TARGET|REBALANCE|OFF|OVER|UNDER', may: 'HOWMUCH PORTFOLIO HAVE OFF REBALANCE CHANGE GROUP TARGET WORTH REACH HOLDINGS WHICH ALL', uses: 'PCT OVER UNDER MORE LESS THAN BUY SELL CASH DIFF IF LIST', groups: [0, 3], rank: 1, read: () => 'your allocation against your targets', run: targetGap,
    // Moving money comes with a direction: selling what is short, or buying what is over, isn't an answer to give.
    if: (q) => (q.has('TARGET', 'REBALANCE') || /\b(off|on|over|under) target\b|\b(over|under)weight\b/.test(q.lower) || (q.has('GROUP', 'CASH') && /^(so )?am i (over|under) (on|in) (my )?[a-z ]+$/.test(q.lower)))
      && q.tokens.every((t) => t.tag !== 'CHANGE' || /^(move|moving)$/.test(t.low)) && !(q.has('OVER', 'MORE') && q.has('UNDER', 'LESS')) && !(q.has('BUY') && q.has('SELL')) && !(q.has('IF') && !q.has('REBALANCE')) && !(q.has('REBALANCE') && !q.has('TARGET') && /\bback to\b/.test(q.lower)) && !(q.has('THAN') && !q.has('TARGET')) },
  { id: 'deposit-effect', need: 'NUM GROUP DEPOSIT|BUY', may: 'PORTFOLIO ALL HOWMUCH TOTAL', uses: 'IF PCT BUY', groups: 1, read: (q) => `${money(q.nums[0].v)} ${q.has('DEPOSIT') ? 'of new money ' : ''}into ${q.groups[0]}`, run: depositEffect, if: (q) => q.nums[0].unit === 'usd' && !/\b(bought|deposited|added|invested|contributed)\b/.test(q.lower) && q.has('PCT') },
  { id: 'losses', need: 'HARVEST|LOSS', may: 'HARVEST LOSS WHICH HOLDINGS HAVE HOWMUCH TOTAL UNREALIZED PORTFOLIO GROUP ALL SYM', uses: 'TAX SELL LIST', groups: [0, 1], syms: [0, 5], rank: 1, read: () => 'holdings below what you paid', run: losses,
    // What can be deducted depends on the year's other gains and limits.
    if: (q) => !/\b(deduct|deduction|write off)\b/.test(q.lower) && (q.has('HARVEST') || (q.has('UNREALIZED') && q.has('LOSS')) || (q.has('TAX') && q.has('LOSS') && !/\btax(es)? (on|for|from|do|will|would)\b|\bowe\b/.test(q.lower))) && !/^(is|are|does|did|am|do (?!(i|we) have))\b/.test(q.lower) },
  { id: 'past-wash', need: 'WASH SYM', may: 'HAVE', uses: 'SELL BUY', rank: 2, read: (q) => `whether a past ${q.syms[0].symbol} sale was a wash sale`, run: pastWash, time: () => false, if: (q) => PAST_SALE.test(q.lower) && !q.has('BUY') },
  { id: 'wash', need: 'WASH SYM', may: 'TIME LOSS HAVE ALL HOWMUCH SHARES GAIN', uses: 'BUY SELL IF WHEN FIRST NOT DAY OTHER TAX BIGGEST LAST', maxTimes: 2, time: () => true, rank: 1, read: (q) => `the 30-day wash-sale window for ${q.syms[0].symbol}`, run: wash,
    if: (q) => (!PAST_SALE.test(q.lower) || q.has('BUY')) && allows(q, 'NOT', 'WASH') && !(q.has('OTHER') && !/\b(rest|remaining|remainder)\b/.test(q.lower)) && !(q.has('BIGGEST') && !/\bhow big\b/.test(q.lower)) && !(q.has('LAST') && !q.time) && q.tokens.every((t) => t.tag !== 'GAIN' || /^(make|makes)$/.test(t.low)) && q.times.every((t) => t.today || t.future || t.rolling || t.kind === 'point') },
  { id: 'wash-buy-back', need: 'SYM BUY WHEN|HOWLONG|FIRST', rank: 1, may: 'TIME LOSS HAVE', uses: 'SELL BUY WHEN FIRST DAY NOT', time: (t) => t.kind === 'point', read: (q) => `when you can buy ${q.syms[0].symbol} back without a wash sale`, run: wash, if: (q) => (buysBack(q) || (!q.has('SELL') && /^when (can|could|may|is it safe)\b/.test(q.lower) && /\b(back|again|rebuy)\b/.test(q.lower))) && !q.has('NOT') },
  { id: 'earnings-for', need: 'EARNINGS SYM', may: 'TIME', uses: 'WHEN EXPECTED', time: coming, read: (q) => `${q.syms[0].symbol}’s next earnings date`, run: earningsFor, if: (q) => !PAST.test(q.lower) && !/\bmy earnings\b/.test(q.lower) },
  { id: 'earnings-vs-dividend', need: 'EARNINGS SYM DIVIDEND BEFOREAFTER', uses: 'EXPECTED WHEN', may: 'EARNINGS', read: (q) => `${q.syms[0].symbol}’s next report against its next dividend`, run: earningsVsDividend, if: (q) => !PAST.test(q.lower) },
  { id: 'earnings-list', need: 'EARNINGS', may: 'WHICH HOLDINGS COMPANY TIME GROUP HAVE HOWMUCH PORTFOLIO WORTH ALL', uses: 'WHEN EXPECTED FIRST LIST PCT HOWMANY', groups: [0, 1], time: coming, read: (q) => `which holdings report${q.time ? ` ${(q.time.ahead ?? q.time).label}` : ' next'}`, run: earningsList, if: (q) => (!q.groups[0] || q.groups[0] === 'Stocks') && aboutReports(q) && !PAST.test(q.lower) },
  { id: 'inside-fund', need: 'SYM SYM', may: 'HOWMUCH THROUGH HAVE TOTAL WORTH HOLDINGS ALL', uses: 'PCT', syms: 2, rank: 1, read: (q) => { const { f, c } = insideFund(q); return `how much of ${f.symbol} is ${c.symbol}`; }, run: insideOne, if: (q) => !!insideFund(q) },
  { id: 'through-funds', need: 'SYM THROUGH|GROUP|DIRECT', may: 'HOWMUCH HAVE THROUGH TOTAL GROUP HOLDINGS PORTFOLIO SHARES WORTH ALL WHICH', uses: 'PCT DIRECT THAN', syms: [1, 4], groups: [0, 1], rank: 1, read: (q) => `${q.syms.find((s) => !KNOWN_ETFS.has(s.symbol))?.symbol ?? 'a company'} directly and through your funds`, run: through,
    if: (q) => viaFunds(q) && !insideFund(q) && q.syms.filter((s) => !KNOWN_ETFS.has(s.symbol)).length === 1 && q.groups.every((g) => g === 'ETFs') && !(q.has('THAN') && q.syms.length > 1) },
  { id: 'whats-inside', need: 'SYM', may: 'THROUGH HOLDINGS COMPANY WHICH HAVE', uses: 'BIGGEST', rank: 1, read: (q) => `the largest holdings of ${q.syms[0].symbol}`, run: whatsInside,
    if: (q) => { const F = esc(q.syms[0].low); return KNOWN_ETFS.has(q.syms[0].symbol) && !/\b(i|my|me)\b/.test(q.lower) && new RegExp(`^(?:what|whats)(?: is)? (?:inside|in)(?: of)? ${F}$|\\b(?:holdings|companies|stocks|positions) (?:of|in|inside) ${F}$|^(?:what|which)(?: companies)? (?:does|do) ${F} (?:hold|own|have|contain)$`).test(q.lower); } },
  { id: 'own-any', need: 'SYM HAVE', may: 'ALL SHARES HOLDINGS PORTFOLIO', rank: 2, read: (q) => `whether you own ${q.syms[0].symbol}, directly or through funds`, run: ownAny, if: (q) => /^(?:so |and |hey )*(do|have) (i|we)\b/.test(q.lower) },
  { id: 'fund-fees', need: 'FEES', may: 'RECEIVED HOWMUCH SYM GROUP COST HOLDINGS PORTFOLIO TOTAL HAVE WHICH ALL TIME', uses: 'PERYEAR PCT AVG BIGGEST SMALLEST LIST', syms: [0, 5], groups: [0, 1], time: (t) => !!t.calendarTo && t.unit === 'year' && !t.past, read: () => 'what your funds charge a year', run: fundFees,
    if: (q) => !q.has('AVG') && q.tokens.every((t) => t.tag !== 'RECEIVED' || /^pay(ing)?$/.test(t.low)) && (!q.groups[0] || q.groups[0] === 'ETFs') && !/\bpaid\b|\bspent\b/.test(q.lower) && !(q.has('BIGGEST', 'SMALLEST') && !q.has('WHICH', 'GROUP', 'HOLDINGS')) && !(q.has('BIGGEST') && q.has('SMALLEST')) },
  { id: 'fund-cost', need: 'COST PERYEAR SYM|GROUP', may: 'HOWMUCH TOTAL HOLDINGS ALL', uses: 'PERYEAR', syms: [0, 5], groups: [0, 1], read: () => 'what your funds charge a year', run: fundFees, if: (q) => (!q.groups[0] || q.groups[0] === 'ETFs') && !/\bpaid\b|\bspent\b|\bpay\b/.test(q.lower) },
];
