// Ask's calculations about targets, taxes, earnings dates and what your funds
// hold. Pure functions; see calculator.js.

import { targetPlan, validTargets } from './extras.js';
import { lookThrough, ETF_HOLDINGS } from './etfs.js';
import { money, signed, pct, qty, joinAnd, plural, usd, per, num, date, day, DAY_MS, needHome, needAllReturns, needDetails, needActivity, costOf, heldOrSay, notHeld, Decline } from './calc-kit.js';

const planOf = (book) => {
  const a = needHome(book);
  if (!validTargets(book.targets)) throw new Decline('missing', 'You haven’t set a target allocation yet. Set one in Settings → Target allocation.', { need: { targets: true } });
  return targetPlan(a, book.targets);
};
const points = (r) => `${Math.abs(r.drift).toFixed(1)} points ${r.drift > 0 ? 'over' : 'under'}`;

function targetGap(q, book) {
  const plan = planOf(book);
  const names = q.has('CASH') ? [...q.groups, 'Cash'] : q.groups;
  const rows = names.length ? plan.rows.filter((r) => names.includes(r.group)) : plan.rows;
  if (!rows.length) return { headline: `You have no ${joinAnd(names)} and no target for it.`, values: [], steps: [] };
  const say = (r) => (Math.abs(r.drift) < 0.05 ? `${r.group} is on target (${pct(r.current)})` : `${r.group} is ${points(r)} (${pct(r.current)} against ${pct(r.target, 0)}): ${money(Math.abs(r.dollars))} too ${r.dollars < 0 ? 'much' : 'little'}`);
  return {
    headline: `${rows.map(say).join('. ')}.`,
    values: rows.flatMap((r) => [per(`${r.group} off target`, r.drift), usd(`${r.group} ${r.dollars < 0 ? 'over' : 'short'} by`, Math.abs(r.dollars)), per(`${r.group} now`, r.current)]),
    steps: rows.map((r) => `${r.group}: ${pct(r.target, 0)} of ${money(plan.total)} = ${money((r.target / 100) * plan.total)}, you have ${money((r.current / 100) * plan.total)}, so ${signed(r.dollars)}`),
    notes: ['The dollar amounts assume moving money you already have here. New deposits would change the total.'], source: 'Your targets from Settings',
  };
}

function depositEffect(q, book) {
  const a = needHome(book);
  const x = q.nums.find((n) => n.unit !== 'pct').v;
  const name = q.groups[0];
  const g = a.groups.find((y) => y.name === name) ?? { value: 0, pct: 0 };
  const after = ((g.value + x) / (a.total + x)) * 100;
  return { headline: `${name} would be ${pct(after)} of your portfolio, up from ${pct(g.pct)}.`, values: [per(`${name} after`, after), usd(`${name} after`, g.value + x)], steps: [`(${money(g.value)} + ${money(x)}) ÷ (${money(a.total)} + ${money(x)}) = ${pct(after, 2)}`] };
}

// ---- Tax ------------------------------------------------------------------------------------

function losses(q, book) {
  const rows = needAllReturns(book).rows.filter((r) => r.totalReturn < 0).sort((a, b) => a.totalReturn - b.totalReturn);
  const total = rows.reduce((n, r) => n + r.totalReturn, 0);
  return {
    headline: rows.length ? `${joinAnd(rows.map((r) => `${r.symbol} is down ${money(-r.totalReturn)}`))} against your average cost${rows.length > 1 ? `, ${money(-total)} together` : ''}.` : 'None of your holdings are below what you paid, so there are no losses to harvest.',
    values: [usd('Unrealized losses', total), num('Holdings', rows.length), ...rows.map((r) => usd(r.symbol, r.totalReturn))],
    steps: rows.map((r) => `${r.symbol}: worth ${money(r.value)} − paid ${money(r.cost)} = ${signed(r.totalReturn)}`),
    notes: ['Based on average cost. Single lots inside a holding with a gain could still be at a loss, and I can’t see lots.', 'A loss doesn’t count if you buy the same thing 30 days before or after selling (a wash sale).'],
  };
}

function wash(q, book) {
  const { symbol } = q.syms[0];
  const span = 30 * DAY_MS;
  const start = new Date(book.now); start.setDate(start.getDate() - 61); start.setHours(0, 0, 0, 0);
  const items = needActivity(book, start.getTime(), 'the wash-sale window').filter((a) => a.symbol === symbol);
  const plus = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
  const sales = items.filter((a) => a.kind === 'sell' && a.date >= start.getTime()).sort((a, b) => b.date - a.date);
  const asked = q.time && !q.time.today ? sales.find((s) => s.date >= q.time.from && s.date <= q.time.to) : sales[0];
  if (q.time && !q.time.today && !asked) throw new Decline('not-in-data', `I don’t see a ${symbol} sale on ${q.time.label} in your History.`);
  // Already sold: when is it safe to buy again?
  if (asked && /\b(sold|buy|back|rebuy|again)\b/i.test(q.text) && !/\bif i (sold|sell)\b/i.test(q.text)) {
    const safe = plus(asked.date, 31);
    return { headline: `${day(safe)} is the first day you can buy ${symbol} again without a wash sale on the ${day(asked.date)} sale.`, values: [date('First safe day', safe)], steps: [`Sold ${asked.shares != null ? `${qty(asked.shares)} ` : ''}${symbol} on ${day(asked.date)}`, `The window is 30 days after the sale: through ${day(plus(asked.date, 30))}`], notes: ['It only matters if that sale was at a loss. Buys in other accounts, or by a spouse, count too, and I can’t see those.'] };
  }
  const from = plus(new Date(book.now).setHours(0, 0, 0, 0), -30);
  const buys = items.filter((a) => a.kind === 'buy' && a.date >= from);
  const div = book.holdings[symbol]?.dividends?.length;
  const p = heldOrSay(book, symbol);
  const r = p ? costOf(book, symbol) : null;
  const loss = r ? r.totalReturn : null;
  return {
    headline: `${buys.length ? `Yes, you bought ${symbol} in the last 30 days (${joinAnd(buys.map((b) => day(b.date)))}), so selling at a loss today would be at least partly a wash sale.` : `No, you haven’t bought ${symbol} in the last 30 days, so selling today wouldn’t be a wash sale unless you buy it again within 30 days.`}${loss != null ? ` Selling all of it today would be a ${loss < 0 ? 'loss' : 'gain'} of ${money(Math.abs(loss))}.` : ''}`,
    values: [num('Buys in the last 30 days', buys.length), ...(loss != null ? [usd('If sold today', loss)] : [])],
    steps: [`Checked your History from ${day(from)} to today: ${plural(buys.length, 'buy')} of ${symbol}`, ...(r ? [`${money(r.value)} − ${money(r.cost)} paid = ${signed(loss)}`] : [])],
    notes: [...(div ? ['If you reinvest dividends automatically, each reinvestment counts as a buy.'] : []), 'Buys in other accounts, or by a spouse, count too, and I can’t see those.'],
  };
}

// ---- Earnings ---------------------------------------------------------------------------------

const upcoming = (book) => {
  const d = needDetails(book, 'your holdings’ earnings dates');
  return Object.entries(d.holdings).filter(([s, h]) => h.earnings?.date >= new Date(book.now).setHours(0, 0, 0, 0) && book.held(s)).map(([s, h]) => ({ s, ...h.earnings })).sort((a, b) => a.date - b.date);
};
const when = (e) => `${day(e.date)}${e.timing ? ` (${e.timing.toLowerCase()})` : ''}`;

function earningsFor(q, book) {
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, symbol)) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I haven’t read its earnings date.`);
  const e = upcoming(book).find((x) => x.s === symbol);
  if (!e) throw new Decline('not-in-data', `Robinhood’s page for ${symbol} didn’t show an upcoming earnings date when I read it.`);
  return { headline: `${symbol} is expected to report on ${when(e)}, in ${plural(Math.round((e.date - new Date(book.now).setHours(0, 0, 0, 0)) / DAY_MS), 'day')}.`, values: [date(`${symbol} earnings`, e.date)], steps: [`From ${symbol}’s Robinhood page, read ${day(book.details.readAt)}`], notes: ['Companies can move this date.'] };
}

function earningsList(q, book) {
  const t = q.time?.ahead ?? q.time;
  const to = t ? t.calendarTo ?? t.to : Infinity;
  const all = upcoming(book).filter((e) => e.date <= to && (!t?.future || e.date >= t.from - DAY_MS));
  if (!all.length) return { headline: `None of your holdings are expected to report ${t ? (t.label.startsWith('the') ? `in ${t.label}` : t.label) : 'soon'}.`, values: [num('Reporting', 0)], steps: ['From each holding’s Robinhood page'] };
  const share = all.reduce((n, e) => n + book.analysis.positions.find((p) => p.symbol === e.s).pct, 0);
  const value = all.reduce((n, e) => n + book.held(e.s).value, 0);
  const wantsShare = q.has('PCT', 'HOWMUCH', 'PORTFOLIO', 'WORTH');
  const first = all[0];
  const lead = !t && !wantsShare && !q.has('LIST') ? `${first.s} reports first, on ${when(first)}. ${all.length > 1 ? `Then ${joinAnd(all.slice(1, 4).map((e) => `${e.s} ${day(e.date)}`))}.` : ''}`.trim()
    : `${joinAnd(all.map((e) => `${e.s} (${day(e.date)})`))} ${all.length === 1 ? 'reports' : 'report'}${t ? ` ${/^the/.test(t.label) ? 'in ' : ''}${t.label}` : ''}.${wantsShare ? ` Together they’re ${pct(share)} of your portfolio (${money(value)}).` : ''}`;
  return { headline: lead, values: [date(first.s, first.date), num('Reporting', all.length), per('Share of portfolio', share), usd('Value', value)], steps: all.map((e) => `${e.s}: ${when(e)}, ${pct(book.analysis.positions.find((p) => p.symbol === e.s).pct)} of your portfolio`), source: `Each holding’s Robinhood page, read ${day(book.details.readAt)}`, notes: ['Companies can move these dates.'] };
}

// ---- Through funds ------------------------------------------------------------------------------

function through(q, book) {
  const a = needHome(book);
  const lt = lookThrough(a);
  const fund = q.syms.filter((s) => ETF_HOLDINGS[s.symbol]).map((s) => s.symbol);
  const target = q.syms.filter((s) => !ETF_HOLDINGS[s.symbol]);
  if (target.length !== 1) throw new Decline('unclear', 'Ask about one company at a time, for example “how much NVDA do I own through my funds?”');
  const { symbol } = target[0];
  const notHeldFunds = fund.filter((f) => !book.held(f));
  if (notHeldFunds.length) return { headline: `You don’t hold ${joinAnd(notHeldFunds)}.`, values: [], steps: [] };
  const row = lt.rows.find((r) => r.symbol === symbol);
  const unknown = lt.unknownFunds.length ? [`I don’t have holdings data for ${joinAnd(lt.unknownFunds)}.`] : [];
  const about = `Fund weights are approximate (as of ${lt.asOf}), and only each fund’s largest holdings are listed, so treat the fund part as an estimate.`;
  if (!row) return { headline: `You don’t hold ${symbol} directly, and it isn’t among the largest holdings of your funds.`, values: [usd(symbol, 0)], steps: [`Looked through ${lt.funds.length ? joinAnd(lt.funds) : 'no funds'}`], notes: [about, ...unknown] };
  const via = fund.length ? row.via.filter((v) => fund.includes(v.fund)) : row.via;
  const viaTotal = via.reduce((n, v) => n + v.value, 0);
  const each = via.map((v) => `about ${money(v.value)} through ${v.fund}`);
  return {
    headline: fund.length ? `${each.length ? `You own ${joinAnd(each)}` : `${joinAnd(fund)} doesn’t list ${symbol} among its largest holdings`} of ${symbol}${row.direct ? `, on top of ${money(row.direct)} held directly` : ''}.`
      : `Counting your funds, you own about ${money(row.total)} of ${symbol}, ${pct(row.pct)} of your portfolio: ${money(row.direct)} directly and about ${money(row.viaFunds)} through ${row.via.length ? joinAnd(row.via.map((v) => v.fund)) : 'funds'}.`,
    values: [...(fund.length ? via.map((v) => usd(`Through ${v.fund}`, v.value)) : [usd('In total', row.total), per('Share of portfolio', row.pct)]), usd('Directly', row.direct), usd('Through funds', viaTotal)],
    steps: [...(row.direct ? [`Directly: ${money(row.direct)}`] : ['Directly: none']), ...via.map((v) => `${v.fund}: ${money(book.held(v.fund).value)} × ${v.weight}% = ${money(v.value)}`), `Through funds: ${money(viaTotal)}`], notes: [about, ...unknown],
  };
}

const E = 'WHEN SYM EARNINGS EXPECTED WHICH HOLDINGS COMPANY TIME FIRST LIST GROUP HAVE PCT HOWMUCH PORTFOLIO WORTH ALL HOWMANY';
const G = 'HOWMUCH PCT PORTFOLIO HAVE OFF REBALANCE OVER UNDER MORE LESS THAN CHANGE BUY GROUP CASH TARGET MIX WORTH REACH HOLDINGS DIFF IF LIST SELL';

export const PLAN = [
  { id: 'target-gap', need: 'TARGET|REBALANCE|OFF', may: G, groups: [0, 3], rank: 1, read: () => 'your allocation against your targets', run: targetGap, if: (q) => q.has('TARGET', 'REBALANCE') || /off target|on target|overweight|underweight/i.test(q.text) },
  { id: 'deposit-effect', need: 'NUM GROUP DEPOSIT|BUY', may: 'IF PCT PORTFOLIO ALL HOWMUCH TOTAL', groups: 1, read: (q) => `new money of ${money(q.nums[0].v)} into ${q.groups[0]}`, run: depositEffect, if: (q) => q.nums[0].unit !== 'pct' && q.nums[0].unit !== 'shares' && /\b(deposit|add|put|invest|adding|putting|depositing)\b/i.test(q.text) && q.has('PCT') },
  { id: 'losses', need: 'HARVEST|LOSS', may: 'HARVEST LOSS TAX WHICH HOLDINGS HAVE HOWMUCH TOTAL UNREALIZED PORTFOLIO GROUP ALL SELL LIST', groups: [0, 1], rank: 1, read: () => 'holdings below what you paid', run: losses, if: (q) => q.has('HARVEST') || (q.has('UNREALIZED') && q.has('LOSS')) || (q.has('TAX') && q.has('LOSS')) },
  { id: 'wash', need: 'WASH SYM', may: 'BUY SELL IF TIME LOSS WHEN FIRST HAVE NOT DAY OTHER ALL HOWMUCH TAX BIGGEST SHARES IT', maxTimes: 2, time: () => true, rank: 1, read: (q) => `the 30-day wash-sale window for ${q.syms[0].symbol}`, run: wash },
  { id: 'earnings-for', need: 'EARNINGS SYM', may: 'WHEN EXPECTED TIME', time: (t) => t.future || !!t.ahead, read: (q) => `${q.syms[0].symbol}’s next earnings date`, run: earningsFor, if: (q) => !/\blast\b/i.test(q.text) },
  { id: 'earnings-list', need: 'EARNINGS', may: E, groups: [0, 1], time: (t) => t.future || !!t.ahead || !!t.calendarTo || !!t.today, read: (q) => `which holdings report${q.time ? ` ${q.time.label}` : ' next'}`, run: earningsList, if: (q) => !q.groups[0] || q.groups[0] === 'Stocks' },
  { id: 'through-funds', need: 'SYM THROUGH|GROUP|SYM', may: 'HOWMUCH HAVE THROUGH TOTAL GROUP HOLDINGS PORTFOLIO PCT DIRECT THAN SHARES WORTH ALL', syms: [1, 4], groups: [0, 2], rank: 1, read: (q) => `${q.syms.find((s) => !ETF_HOLDINGS[s.symbol])?.symbol ?? 'a company'} directly and through your funds`, run: through,
    if: (q) => (q.has('THROUGH') || q.groups.includes('ETFs')) && q.groups.every((g) => g === 'ETFs' || g === 'Stocks') },
  { id: 'own-any', need: 'SYM HAVE', may: 'ALL', rank: 2, read: (q) => `whether you own ${q.syms[0].symbol}, directly or through funds`, run: (q, book) => {
    const p = heldOrSay(book, q.syms[0].symbol);
    const row = lookThrough(needHome(book)).rows.find((r) => r.symbol === q.syms[0].symbol && r.viaFunds > 0);
    if (row) return through(q, book);
    return p ? { headline: `Yes: ${qty(p.quantity)} ${p.symbol}, worth ${money(p.value)}, ${pct(p.pct)} of your portfolio.`, values: [usd(p.symbol, p.value), num('Shares', p.quantity)], steps: [`${qty(p.quantity)} × ${money(p.price)} = ${money(p.value)}`] } : notHeld(q.syms[0].symbol);
  }, if: (q) => /^\W*(do|have|did) i\b/i.test(q.text) && !q.has('HOWMUCH') },
];
