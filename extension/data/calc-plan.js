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
  // "What do I need to buy to hit my targets": only what is short; selling, only what is over.
  if (!names.length && over === under && q.has('BUY') !== q.has('SELL')) rows = rows.filter((r) => (q.has('BUY') ? r.dollars >= 0.01 && r.group !== 'Cash' : r.dollars <= -0.01 && r.group !== 'Cash'));
  if (!rows.length) return { headline: `Nothing needs ${q.has('BUY') ? 'buying' : 'selling'} to be on target.`, values: [], steps: plan.rows.map((r) => `${r.group}: ${pct(r.current)} against ${pct(r.target, 0)}`) };
  // "Which is most off target".
  if (!names.length && q.has('BIGGEST')) rows = [...rows].sort((x, y) => Math.abs(y.drift) - Math.abs(x.drift)).slice(0, 1);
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

/** What rebalancing could look like with money coming in, and no selling: each group short of its target gets a part of it. */
function rebalanceWith(q, book) {
  const plan = planOf(book);
  const x = q.nums[0].v;
  const total = plan.total + x;
  const short = plan.rows.map((r) => ({ group: r.group, now: (r.current / 100) * plan.total, want: (r.target / 100) * total })).map((r) => ({ ...r, gap: r.want - r.now })).filter((r) => r.gap > 0.005);
  const need = short.reduce((n, r) => n + r.gap, 0);
  const rows = short.map((r) => ({ ...r, add: need > x ? (r.gap / need) * x : r.gap }));
  // Without selling, the group furthest over sets how big the account has to get.
  const all = plan.rows.some((r) => r.target === 0 && r.current > 0) ? null : Math.max(...plan.rows.filter((r) => r.target > 0).map((r) => (r.current / r.target) * plan.total)) - plan.total;
  const enough = need <= x + 0.01;
  return {
    headline: `${enough ? 'That’s enough to get back on target without selling' : 'To move toward your targets without selling'}: put ${joinAnd(rows.map((r) => `${money(r.add)} into ${r.group === 'Cash' ? 'cash' : r.group}`))}.${enough ? '' : ` That doesn’t get all the way: ${all == null ? 'you hold something with a target of 0%, so that takes selling' : `without selling it would take ${money(all)} of new money`}.`}`,
    values: [...rows.map((r) => usd(`Into ${r.group}`, r.add)), ...(!enough && all != null ? [usd('New money needed', all)] : [])],
    steps: [`Account with the new money: ${money(plan.total)} + ${money(x)} = ${money(total)}`, ...rows.map((r) => `${r.group}: ${money(r.want)} wanted, ${money(r.now)} now, so ${money(r.gap)} short`), ...(enough ? [] : [`Split in proportion to how short each one is, because ${money(need)} is short in all`])], source: 'Your targets from Settings',
  };
}

/** The mix a question gives: "50/40/5/5", or "60% etfs, 30% stocks and 10% crypto". */
function givenMix(q) {
  const t = q.tokens.find((x) => x.tag === 'TARGETMIX');
  if (t) return t.parts.length === 4 ? Object.fromEntries(['ETFs', 'Stocks', 'Crypto', 'Cash'].map((g, i) => [g, t.parts[i]])) : null;
  const out = {};
  const list = q.tokens.filter((x) => ['NUM', 'GROUP', 'CASH'].includes(x.tag));
  if (list.length < 4 || list.length % 2) return null;
  const numFirst = list[0].tag === 'NUM';
  for (let i = 0; i < list.length; i += 2) {
    const [n, g] = numFirst ? [list[i], list[i + 1]] : [list[i + 1], list[i]];
    if (n.tag !== 'NUM' || g.tag === 'NUM' || !['pct', 'plain'].includes(n.num.unit)) return null;
    out[g.group ?? 'Cash'] = n.num.v;
  }
  return Math.abs(Object.values(out).reduce((a, b) => a + b, 0) - 100) < 0.01 && Object.keys(out).length === list.length / 2 ? { ETFs: 0, Stocks: 0, Crypto: 0, Cash: 0, ...out } : null;
}
function rebalanceTo(q, book) {
  const mix = givenMix(q);
  if (!mix) throw new Decline('unclear', 'I can’t tell what those parts are. Name them, like “60% ETFs, 30% stocks, 5% crypto and 5% cash”, adding up to 100%.');
  const plan = targetPlan(needWhole(book), mix);
  const moves = plan.rows.filter((r) => Math.abs(r.dollars) >= 0.01);
  const label = `ETFs ${pct(mix.ETFs, 0)}, stocks ${pct(mix.Stocks, 0)}, crypto ${pct(mix.Crypto, 0)}, cash ${pct(mix.Cash, 0)}`;
  const say = (rs) => joinAnd(rs.map((r) => `${money(Math.abs(r.dollars))} ${r.dollars > 0 ? 'more in' : 'less in'} ${r.group === 'Cash' ? 'cash' : r.group}`));
  return {
    headline: `For ${label}: ${moves.length ? say(moves) : 'you’re there now'}.`,
    values: plan.rows.flatMap((r) => [usd(`${r.group} ${r.dollars < 0 ? 'less' : 'more'}`, Math.abs(r.dollars)), per(`${r.group} now`, r.current)]),
    steps: plan.rows.map((r) => `${r.group}: ${pct(r.target, 0)} of ${money(plan.total)} = ${money((r.target / 100) * plan.total)}, you have ${money((r.current / 100) * plan.total)}, so ${signed(r.dollars)}`),
    notes: ['This moves money you already have here, with nothing added.'],
  };
}

/** What a holding, a group or cash would have to be, in dollars, to be a given share of your portfolio. */
function toShare(q, book) {
  const a = needWhole(book);
  const s = q.syms[0];
  const goal = q.nums[0]?.v ?? 50;
  const p = s ? heldOrSay(book, s) : null;
  if (s && !p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its price.`);
  const name = s ? s.symbol : q.groups[0] ?? 'Cash';
  const value = p ? p.value : name === 'Cash' ? a.cash : a.groups.find((g) => g.name === name)?.value ?? 0;
  const label = s ? name : name === 'Cash' ? 'cash' : { ETFs: 'your ETFs', Stocks: 'your individual stocks', Crypto: 'your crypto' }[name];
  const now = (value / a.total) * 100;
  const want = (goal / 100) * a.total;
  const diff = want - value;
  const shares = (d) => (p && p.price > 0 ? `, ${qty(Number((d / p.price).toFixed(4)))} ${p.kind === 'crypto' ? p.symbol : 'shares'}` : '');
  const steps = [`Now: ${money(value)} ÷ ${money(a.total)} = ${pct(now, 2)}`, `${pct(goal)} of ${money(a.total)} = ${money(want)}`];
  const down = q.has('UNDER') || /\bat most\b/.test(q.lower);
  if (Math.abs(diff) < 0.01 || (down && diff > 0)) return { headline: `${label[0].toUpperCase()}${label.slice(1)} ${name === 'ETFs' || name === 'Stocks' ? 'are' : 'is'} already ${down ? 'under' : 'at'} ${pct(goal)}: ${pct(now)} of your portfolio.`, values: [per(`${name} share of portfolio`, now)], steps };
  const noSale = /\b(?:without|not|no|avoid) sell(?:ing)?\b|\bnew (?:money|cash)\b/.test(q.lower) || q.has('DEPOSIT');
  // New money makes the whole bigger: going down, the rest has to outgrow it; going up, it takes more than moving money.
  if (noSale && diff < 0) {
    const fresh = value / (goal / 100) - a.total;
    return { headline: `It would take ${money(fresh)} of new money into anything else to bring ${label} from ${pct(now)} to ${pct(goal)} of your portfolio without selling.`, values: [usd('New money', fresh), per(`${name} share of portfolio`, now)], steps: [steps[0], `${money(value)} ÷ ${pct(goal)} = ${money(value / (goal / 100))}, so ${money(fresh)} more than ${money(a.total)}`] };
  }
  const fresh = diff > 0 && goal < 100 ? (want - value) / (1 - goal / 100) : null;
  const cashShort = name !== 'Cash' && diff > Math.max(0, a.cash);
  const freshText = fresh == null ? '' : noSale || cashShort || name === 'Cash' ? ` With new money instead, it takes ${money(fresh)}${shares(fresh)}, because the whole account grows too.` : ' Your cash covers it.';
  return {
    headline: `For ${label} to be ${pct(goal)} of your portfolio, you’d have ${money(want)} of it${shares(want)}. You have ${money(value)} now (${pct(now)}${p ? `, ${qty(p.quantity)}${p.kind === 'crypto' ? ` ${p.symbol}` : ' shares'}` : ''}), so that’s ${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}${shares(Math.abs(diff))}.${freshText}`,
    values: [usd(diff > 0 ? 'To add' : 'To take out', Math.abs(diff)), usd('Target value', want), per(`${name} now`, now), ...(p ? [num('Target shares', want / p.price), num('Shares to trade', Math.abs(diff) / p.price)] : []), ...(fresh != null ? [usd('With new money', fresh)] : [])],
    steps: [...steps, `${money(want)} − ${money(value)} = ${signed(diff)}`, ...(fresh != null ? [`With new money: ${money(diff)} ÷ (1 − ${pct(goal)}) = ${money(fresh)}`] : [])],
  };
}
/** A share named as where something should get to: "crypto to 10%", "NVDA at 10% weight". */
const aimsAt = (q) => {
  const [t] = q.nums;
  if (!(t ? t.unit === 'pct' && t.v > 0 && t.v < 100 : q.has('HALF'))) return false;
  if (t && /\bif \S+(?: stock)? (?:were|was|is|became|becomes|made up) \d[\d.]*\s?% of (?:my |the )/.test(q.lower)) return true;
  if (q.has('IF', 'FALL', 'GAIN') && !/^(?:get|make) /.test(q.lower) && !/\b(?:to make|to get) \S+ \d/.test(q.lower)) return false;
  // Gains and dividends are percents too, of something else.
  if (/\b(?:up|down|gain|gains|profit|return|returns|dividends?|yield|drops?|falls?)\b/.test(q.lower)) return false;
  const to = (q.has('NEED') && /\bfor \d[\d.]*\s?%/.test(q.lower)) || /\b(?:make|get|bring|have|raise) (?:\S+ ){1,3}\d[\d.]*\s?% of\b/.test(q.lower) || /(?:\b(?:to|at|be|hit|reach|under|below|make up|be only|into)|%) (?:be |only |about |under |below |at )*(?:\d[\d.]*\s?%|half\b)/.test(q.lower);
  return to && (/^(?:my )?(?:\S+ )to \d[\d.]*\s?%(?: of (?:my |the )?(?:portfolio|account))?$/.test(q.lower) || (q.has('NEED') && /\bfor \d/.test(q.lower)) || (q.groups.length + (q.has('CASH') ? 1 : 0) > 0 && q.has('BUY', 'SELL')) || q.has('REACH', 'TOWARD', 'NEED', 'TARGET', 'REBALANCE') || /\b(?:get|make|to be|to have|to reach|to hit|to bring)\b/.test(q.lower) || (/\bat \d[\d.]*\s?%/.test(q.lower) && q.has('PCT', 'HOWMANY', 'HOWMUCH') && !ASKS_YES.test(q.lower)));
};
/** Two funds can only be told apart by fee when both fees are known. */
const missingFee = (q) => q.syms.some((s) => !FUND_FEES[s.symbol]);
const ASKS_YES = /^(?:so |and |but )*(?:is|are|do|does|am|did)\b/;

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

/** "If I add 5000 cash, what's NVDA's weight": the same holding in a bigger account. */
function cashAdded(q, book) {
  const a = needWhole(book);
  const x = q.nums[0].v;
  const s = q.syms[0];
  const p = s ? heldOrSay(book, s) : null;
  if (s && !p) return notHeld(s.symbol);
  const g = q.groups[0];
  const value = p ? p.value : a.groups.find((y) => y.name === g)?.value ?? 0;
  const total = a.total + x;
  const after = (value / total) * 100;
  const name = s ? `${s.symbol} would be` : `Your ${{ ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' }[g]} would be`;
  return { headline: `${name} ${pct(after)} of your portfolio with ${money(x)} more in cash, down from ${pct((value / a.total) * 100)}.`, values: [per('Share after', after), per('Share now', (value / a.total) * 100), usd('Account after', total)], steps: [`${money(value)} ÷ (${money(a.total)} + ${money(x)}) = ${pct(after, 2)}`], notes: ['With the money left as cash.'] };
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
    headline: (/\bwrite off\b/.test(q.lower) ? `You can only write off a loss once you sell, and I can’t see your past sales’ losses. ${rows.length ? 'Not sold yet: ' : ''}` : '') + (rows.length ? `${joinAnd(rows.map((r) => `${r.symbol} is down ${money(-r.totalReturn)}`))} against your average cost${rows.length > 1 ? `, ${money(-total)} together` : ''}.`
      : q.syms.length ? `${joinAnd(all.map((r) => `${r.symbol} is up ${money(r.totalReturn)}`))} against your average cost, so there’s no loss to harvest.` : `None of your ${name} ${name === 'crypto' ? 'is' : 'are'} below what you paid, so there are no losses to harvest.`),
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

/** "Any wash sales?", "did I buy DIS within 30 days of selling": buys of the same thing near each sale, without a verdict. */
function washScan(q, book) {
  const s = q.syms[0]?.symbol ?? null;
  const done = needActivity(book, null, 'your sales');
  const t = q.time && !q.time.today ? q.time : null;
  const from = t ? t.from : -Infinity; const to = t ? t.to : Infinity;
  if (t && (book.activitySince == null || startOf(book.activitySince) > addDays(t.from, -30))) throw new Decline('not-in-data', `Your History page was only read back to ${day(book.activitySince ?? book.details.readAt)}, so some sales or buys near them would be missing.`);
  const whole = done.filter((a) => a.kind === 'sell' && a.symbol && (!s || a.symbol === s) && a.date >= from && a.date <= to).sort((a, b) => b.date - a.date);
  // A sale in the first 30 days read could have a buy before them.
  const sales = whole.filter((a) => addDays(a.date, -30) >= startOf(book.activitySince));
  if (whole.length && !sales.length) throw new Decline('not-in-data', `Your History page was only read back to ${day(book.activitySince)}, less than 30 days before ${whole.length > 1 ? 'those sales' : 'that sale'}, so I can’t see every buy near ${whole.length > 1 ? 'them' : 'it'}.`);
  const since = `in your History, read back to ${day(Math.min(...done.map((a) => a.date)))}`;
  if (!sales.length) return { headline: `I don’t see a sale${s ? ` of ${s}` : ''} ${t ? periodWords(t) : since}, so there’s nothing to be a wash sale.`, values: [num('Sales', 0)], steps: [] };
  const rows = sales.map((x) => ({ x, near: done.filter((b) => b.kind === 'buy' && b.symbol === x.symbol && Math.abs(Math.round((startOf(b.date) - startOf(x.date)) / DAY_MS)) <= 30) }));
  const hits = rows.filter((r) => r.near.length);
  const open = rows.filter((r) => addDays(startOf(r.x.date), 30) >= startOf(book.now));
  const sold = (r) => `${r.x.symbol} on ${day(r.x.date)}`;
  return {
    headline: hits.length ? `${s ? 'Yes: y' : 'Possibly: y'}ou bought within 30 days of ${hits.length > 1 ? 'these sales' : 'this sale'}: ${hits.map((r) => `${sold(r)} (bought ${joinAnd(r.near.map((b) => day(b.date)))})`).join('; ')}. It’s a wash sale only if the shares you sold were at a loss, which I can’t see.`
      : `No: you didn’t buy the same thing within 30 days before or after ${rows.length > 1 ? `any of your ${rows.length} sales` : 'your sale'} (${joinAnd(rows.map(sold))}).${open.length ? ` Buying it again could still make one: ${open.map((r) => `${r.x.symbol} up to ${day(addDays(r.x.date, 30))}`).join(', ')}.` : ''}`,
    values: [num('Sales checked', rows.length), num('With a buy near them', hits.length)], steps: rows.map((r) => `${sold(r)}: ${r.near.length ? `bought ${joinAnd(r.near.map((b) => day(b.date)))}` : 'no buys within 30 days'}`), notes: [t ? '' : `Looked at every sale ${since}.`, whole.length > sales.length ? `Not ${joinAnd(whole.filter((a) => !sales.includes(a)).map((a) => `${a.symbol} on ${day(a.date)}`))}: buys before ${whole.length - sales.length > 1 ? 'those' : 'that'} could be older than what I read.` : '', OTHERS, 'If you reinvest dividends automatically, each reinvestment counts as a buy.'].filter(Boolean),
  };
}
const periodWords = (t) => (/^(this|last|the last)/.test(t.label) ? (/^the/.test(t.label) ? `in ${t.label}` : t.label) : `in ${t.label}`);

// ---- Earnings ---------------------------------------------------------------------------------

/** Coming reports of what you hold now. */
const upcoming = (book) => {
  const d = needDetails(book, 'your holdings’ earnings dates');
  return Object.entries(d.holdings).filter(([s, h]) => h.earnings?.date >= startOf(book.now) && book.held(s)).map(([s, h]) => ({ s, ...h.earnings })).sort((a, b) => a.date - b.date);
};
const when = (e) => `${day(e.date)}${e.timing ? ` (${e.timing.toLowerCase()})` : ''}`;
/** "My earnings" can be what you made. Company reports are asked about with a date, a report or a company. */
const aboutReports = (q) => /^(?:my |the |next |upcoming )*(?:earnings|earnings calendar|earnings season)$/.test(q.lower) && !/^my earnings$/.test(q.lower) || q.has('WHEN', 'WHICH', 'EXPECTED', 'COMPANY', 'HOLDINGS', 'GROUP', 'FIRST', 'LIST') || q.tokens.some((t) => t.tag === 'EARNINGS' && /report|date|call/.test(t.low)) || (!!q.time && !/\bmy\b|\bi\b/.test(q.lower));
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

const onlyVia = (q) => !q.has('TOTAL', 'DIRECT', 'PCT', 'PORTFOLIO') && !/\b(?:count|counting|including|include|exposure|exposed|really|actually|true|overlap|and)\b/.test(q.lower) && /\b(?:in|inside|within|through|via|from) (?:any of |all |all of )?(?:my |the |these )?(?:etfs?|funds?|index funds?|index etfs?)\b|\bindirectly\b|\b(?:which|what) (?:of my )?(?:etfs?|funds?)\b/.test(q.lower);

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
  // "How much NVDA is in my ETFs" asks for that part; "counting my ETFs" and "exposure" for all of it.
  if (via.length && onlyVia(q)) {
    via.sort((x, y) => y.value - x.value);
    return { headline: `You own about ${money(viaTotal)} of ${name} through ${joinAnd(via.map((v) => (via.length > 1 ? `${v.fund} (${money(v.value)}, ${qty(v.weight)}% of the fund)` : v.fund)))}, ${pct((viaTotal / a.total) * 100)} of your portfolio.${direct ? ` You also hold ${money(direct)} directly, not counted here.` : ''}`, values: [usd('Through funds', viaTotal), ...values.filter((v) => v.label !== 'Through funds')], steps, notes: [about, ...unknown] };
  }
  return {
    headline: `Counting your funds, you own about ${money(total)} of ${name}, ${pct((total / a.total) * 100)} of your portfolio: ${money(direct)} directly and ${via.length ? `about ${money(viaTotal)} through ${joinAnd(via.map((v) => v.fund))}` : 'none among your funds’ largest holdings'}.`,
    values, steps, notes: [about, ...unknown],
  };
}

/** Two funds' largest holdings side by side: how much of each is the same, counting the smaller weight of each company. */
function commonOf(f, g) {
  const [x, y] = [ETF_HOLDINGS[f], ETF_HOLDINGS[g]];
  const rows = Object.keys(x).filter((s) => y[s]).map((s) => ({ s, w: Math.min(x[s], y[s]) })).sort((a, b) => b.w - a.w);
  return { rows, sum: rows.reduce((n, r) => n + r.w, 0) };
}
function fundOverlap(q, book) {
  const a = needHome(book);
  const names = q.syms.length ? q.syms.map((s) => s.symbol) : a.positions.filter((p) => p.kind === 'etf').map((p) => p.symbol);
  const blind = names.filter((f) => !ETF_HOLDINGS[f]);
  const known = names.filter((f) => ETF_HOLDINGS[f]);
  if (q.syms.length && blind.length) throw new Decline('not-in-data', `I don’t have the holdings of ${joinAnd(blind)}, so I can’t compare what’s inside.`);
  if (known.length < 2) throw new Decline('not-in-data', `Comparing funds takes two I have the holdings of${blind.length ? `, and I don’t have those of ${joinAnd(blind)}` : names.length ? `, and you hold ${joinAnd(names)}` : ', and you don’t hold any'}. Name two, like “how much do VOO and QQQM overlap?”`);
  const pairs = known.flatMap((f, i) => known.slice(i + 1).map((g) => ({ f, g, ...commonOf(f, g) })));
  const same = (p) => ETF_HOLDINGS[p.f] === ETF_HOLDINGS[p.g];
  const list = (p, n) => joinAnd(p.rows.slice(0, n).map((r) => r.s));
  const one = pairs.length === 1;
  const say = (p) => (same(p) ? `${p.f} and ${p.g} follow the same index, so they hold the same companies` : p.rows.length ? `at least about ${pct(p.sum)} of ${p.f} and ${p.g} is the same${one ? `, going by their largest holdings: ${p.rows.length > 6 ? `${p.rows.slice(0, 6).map((r) => r.s).join(', ')} and ${p.rows.length - 6} more` : list(p, 6)}` : ` (${p.rows.length > 3 ? `${p.rows.slice(0, 3).map((r) => r.s).join(', ')} and ${p.rows.length - 3} more` : list(p, 3)})`}` : `${p.f} and ${p.g} share none of their largest holdings`);
  const text = pairs.map(say).join('; ');
  return {
    headline: `${text[0].toUpperCase()}${text.slice(1)}.${blind.length ? ` I don’t have the holdings of ${joinAnd(blind)}.` : ''}`,
    values: pairs.flatMap((p) => [per(`${p.f} and ${p.g} in common`, p.sum), num(`Companies in both ${p.f} and ${p.g}`, p.rows.length)]),
    steps: pairs.flatMap((p) => p.rows.map((r) => `${r.s}: ${qty(ETF_HOLDINGS[p.f][r.s])}% of ${p.f}, ${qty(ETF_HOLDINGS[p.g][r.s])}% of ${p.g}`)), notes: [about, 'The part in common counts the smaller of the two weights for each company.'],
  };
}

/** "My biggest company once you look through my funds". */
function biggestInside(q, book) {
  const a = needHome(book);
  const lt = lookThrough(a);
  const n = Math.min(q.nums[0]?.v ?? 3, lt.rows.length);
  if (!lt.rows.length) throw new Decline('not-in-data', 'I don’t have the holdings of your funds, and you hold no individual stocks, so I can’t rank companies.');
  const [x, ...rest] = lt.rows.slice(0, n);
  return {
    headline: `Counting your funds, your largest company is ${x.symbol}: about ${money(x.total)}, ${pct(x.pct)} of your portfolio (${money(x.direct)} directly, about ${money(x.viaFunds)} through funds).${rest.length ? ` Then ${joinAnd(rest.map((r) => `${r.symbol} ${pct(r.pct)}`))}.` : ''}`,
    values: [x, ...rest].flatMap((r) => [usd(`${r.symbol} in all`, r.total), per(`${r.symbol} share of portfolio`, r.pct)]), about: x.symbol,
    steps: [x, ...rest].map((r) => `${r.symbol}: ${money(r.direct)} directly + ${money(r.viaFunds)} through funds = ${money(r.total)}`), notes: [about, ...(lt.unknownFunds.length ? [`I don’t have holdings data for ${joinAnd(lt.unknownFunds)}.`] : [])],
  };
}

/** "What percent of VOO is NVDA"," "how much Apple is in VOO": the company's weight, and your slice of it. */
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
  const top = Object.entries(list).sort((x, y) => y[1] - x[1]).slice(0, q.nums[0]?.v ?? (q.has('BIGGEST') && !/\b(?:holdings|companies|stocks|positions|top)\b/.test(q.lower) ? 1 : 10));
  const p = needHome(book) && book.held(symbol);
  return {
    headline: top.length === 1 ? `The largest holding I have for ${symbol} (as of ${HOLDINGS_AS_OF}) is ${top[0][0]}, about ${pct(top[0][1])}.` : `The largest holdings I have for ${symbol} (as of ${HOLDINGS_AS_OF}) are about ${joinAnd(top.map(([s, w]) => `${s} ${pct(w)}`))}.`,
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
  const low = q.has('SMALLEST', 'CHEAP', 'LESS');
  const top = q.has('BIGGEST', 'SMALLEST', 'CHEAP', 'EXPENSIVE', 'MORE', 'LESS', 'THAN');
  if (top && known.length < 2) throw new Decline('not-in-data', `I only have the fee of ${known[0].s} (${rate(known[0].pct)} a year)${missing.length ? `, not of ${joinAnd(missing)}` : ''}, so there’s nothing to compare it with.`);
  const byRate = [...known].sort((x, y) => (low ? x.pct - y.pct : y.pct - x.pct));
  if (q.has('AVG')) {
    const base = known.reduce((n, x) => n + x.value, 0);
    return { headline: `Your funds charge ${pct((total / base) * 100, 3)} a year on average, weighted by what you have in each: about ${money(total)}, as of ${day(FEE_DAY)}.${missing.length ? ` I don’t have the fee of ${joinAnd(missing)}, so ${missing.length === 1 ? 'it isn’t' : 'they aren’t'} counted.` : ''}`, values: [per('Average fee', (total / base) * 100), usd('Fees a year', total)], steps: [...known.map((x) => `${x.s}: ${money(x.value)} × ${rate(x.pct)} = ${money(x.cost)}`), `${money(total)} ÷ ${money(base)} = ${pct((total / base) * 100, 3)}`], notes: [note], source: joinAnd(known.map((x) => FUND_FEES[x.s].source)) };
  }
  const lack = missing.length ? ` I don’t have the fee of ${joinAnd(missing)}, so ${missing.length === 1 ? 'it isn’t' : 'they aren’t'} counted.` : '';
  // "Cheaper" can be about the price of a share, which often goes the other way.
  const priced = [...funds].filter((p) => p.price > 0).sort((x, y) => (low ? x.price - y.price : y.price - x.price))[0];
  const byPrice = top && !q.has('FEES') && priced ? ` By share price, ${priced.symbol} is the ${low ? 'lowest' : 'highest'}, at ${money(priced.price)}.` : '';
  const yes = top && ASKS_YES.test(q.lower) && q.syms.length === 2 ? (byRate[0].s === q.syms[0].symbol ? 'Yes: ' : 'No: ') : '';
  return {
    headline: top ? `${yes}${byRate[0].s} charges the ${low ? 'least' : 'most'}${missing.length ? ' of the funds I have fees for' : ''}: ${rate(byRate[0].pct)} a year, about ${money(byRate[0].cost)} for you, as of ${day(FEE_DAY)}. Then ${joinAnd(byRate.slice(1).map((x) => `${x.s} ${rate(x.pct)}`))}.${lack}${byPrice}`
      : `${missing.length ? joinAnd(known.map((x) => x.s)) : `Your ${known.length === 1 ? 'fund' : 'funds'}`} ${known.length === 1 ? 'costs' : 'cost'} you about ${money(total)} a year in fees, as of ${day(FEE_DAY)}: ${joinAnd(known.map((x) => `${x.s} ${money(x.cost)} (${rate(x.pct)})`))}.${lack}`,
    values: [...(top ? [per(`${byRate[0].s} fee`, byRate[0].pct)] : [usd('Fees a year', total)]), ...known.map((x) => usd(`${x.s} fee a year`, x.cost))],
    steps: known.map((x) => `${x.s}: ${money(x.value)} × ${rate(x.pct)} = ${money(x.cost)}`), notes: [note], source: joinAnd(known.map((x) => FUND_FEES[x.s].source)),
  };
}

const coming = (t) => !t.past && !t.yesterday && !t.ago && !t.rolling && (t.future || !!t.ahead || !!t.calendarTo || !!t.today);
const allows = (q, tag, next) => !q.has(tag) || q.tokens[q.tokens.findIndex((t) => t.tag === tag) + 1]?.tag === next;
const buysBack = (q) => q.has('BUY') && q.has('SELL') && q.has('WHEN', 'HOWLONG', 'FIRST') && /\bsold\b/.test(q.lower);

const every = (q, tag, re) => q.tokens.every((t) => t.tag !== tag || re.test(t.low));

export const PLAN = [
  { id: 'rebalance-with', need: 'REBALANCE|TARGET NUM', may: 'HOWMUCH PORTFOLIO DEPOSIT NEED HOLDINGS WORTH SHOULD ALL REACH FREE WHERE RECEIVED', uses: 'BUY IF CASH', rank: 2, read: (q) => `${money(q.nums[0].v)} of new money, toward your targets`, run: rebalanceWith, if: (q) => ['usd', 'plain'].includes(q.nums[0].unit) && q.nums[0].v > 0 && !q.has('SELL') && (q.has('BUY', 'DEPOSIT') || /\bwith\b/.test(q.lower)) && !(q.has('CASH') && /\bmy (?:own )?cash\b/.test(q.lower)) },
  { id: 'rebalance-to', need: 'REBALANCE|TARGETMIX|MIX|REACH|IF|TARGET', may: 'TARGETMIX MIX NUM GROUP PORTFOLIO HOWMUCH HOLDINGS NEED ALL REACH RECEIVED GAIN CHANGE TARGET', uses: 'CASH BUY SELL IF PCT', groups: [0, 3], nums: [0, 4], rank: 2, read: () => 'moving your portfolio to that mix', run: rebalanceTo,
    if: (q) => (q.has('TARGETMIX') || (!!givenMix(q) && (q.has('REBALANCE', 'MIX', 'TARGET', 'NEED') || /\b(?:to be|to have|to get to|to reach)\b/.test(q.lower)))) && !q.has('FALL', 'RISE') && every(q, 'GAIN', /^make$/) && every(q, 'CHANGE', /^(?:change|move)$/) && every(q, 'RECEIVED', /^(?:get|getting)$/) },
  { id: 'to-share', need: 'SYM|GROUP|CASH NUM|HALF', may: 'SYM GROUP PORTFOLIO HOWMUCH HAVE REACH TOWARD NEED WORTH SHARES HOLDINGS TOTAL REBALANCE TARGET RECEIVED GAIN DEPOSIT INVESTED ALL COST TIME IT', uses: 'IF CASH NOT PCT HALF HOWMANY MORE LESS BUY SELL UNDER OVER DIFF OTHER', syms: [0, 1], groups: [0, 1], nums: [0, 1], time: (t) => !!t.today, rank: 1, read: (q) => `what it takes for ${q.syms[0]?.symbol ?? q.groups[0] ?? 'cash'} to be ${q.nums[0] ? `${qty(q.nums[0].v)}%` : 'half'} of your portfolio`, run: toShare,
    if: (q) => aimsAt(q) && !(q.has('NUM') && q.has('HALF')) && q.syms.length + new Set(q.groups).size + (q.has('CASH') && !/\bnew cash\b/.test(q.lower) ? 1 : 0) === 1 && (!q.has('NOT') || /\b(?:without|not|no|avoid) sell(?:ing)?\b/.test(q.lower)) && every(q, 'RECEIVED', /^(?:get|getting)$/) && every(q, 'GAIN', /^(?:make|making)$/) && every(q, 'OTHER', /^another$/)
      // Buying or selling one holding to a share of the account has its own answer (calc-whatif.js).
      && !(q.syms.length === 1 && q.has('BUY', 'SELL') && !q.has('NOT', 'DEPOSIT')) },
  { id: 'target-gap', need: 'TARGET|REBALANCE|OFF|OVER|UNDER', may: 'HOWMUCH PORTFOLIO HAVE OFF REBALANCE CHANGE GROUP TARGET WORTH REACH HOLDINGS WHICH ALL CLASS NEED MIX SHOULD TOOMUCH', uses: 'PCT OVER UNDER MORE LESS THAN BUY SELL CASH DIFF IF LIST BIGGEST', groups: [0, 3], rank: 1, read: () => 'your allocation against your targets', run: targetGap,
    // Moving money comes with a direction: selling what is short, or buying what is over, isn't an answer to give.
    if: (q) => (!q.has('SHOULD') || (q.has('TARGET', 'REBALANCE') && q.has('BUY', 'SELL', 'HOWMUCH', 'CASH', 'GROUP'))) && (!q.has('NEED') || q.has('TARGET', 'REBALANCE')) && (q.has('TARGET', 'REBALANCE') || /^(?:how far )?(?:off|drift) (?:am i|is my (?:portfolio|allocation|mix))$|^how (?:much |far |badly )?(?:off|unbalanced|imbalanced|lopsided|out of balance) am i$|^how (?:much |far )am i off$|^(?:is|are) my (?:portfolio|account|allocation|mix|holdings) (?:well |still |too |very )*(?:balanced|unbalanced|imbalanced|lopsided|off balance|out of balance|out of whack)$|^am i (?:well |still |too |very )*(?:balanced|unbalanced|imbalanced|out of balance)$|^(?:whats? |what is |how much is )?(?:my |the )?(?:portfolio |allocation )?drift$|^(?:how much )?(?:over|under) am i (?:in|on) (?:my )?(?:etfs?|funds?|stocks?|crypto|cash)$|^how much (?:over|under) am i (?:in|on) (?:my )?(?:etfs?|funds?|stocks?|crypto|cash)$/.test(q.lower) || /\b(off|on|over|under) target\b|\b(over|under)weight\b/.test(q.lower) || (q.has('GROUP', 'CASH') && /^(so )?am i (over|under) (on|in) (my )?[a-z ]+$/.test(q.lower)))
      && q.tokens.every((t) => t.tag !== 'CHANGE' || /^(move|moving)$/.test(t.low)) && !(q.has('OVER', 'MORE') && q.has('UNDER', 'LESS')) && !(q.has('BUY') && q.has('SELL')) && !(q.has('IF') && !q.has('REBALANCE')) && !(q.has('REBALANCE') && !q.has('TARGET') && /\bback to\b/.test(q.lower)) && !(q.has('THAN') && !q.has('TARGET')) },
  { id: 'deposit-effect', need: 'NUM GROUP DEPOSIT|BUY', may: 'PORTFOLIO ALL HOWMUCH TOTAL', uses: 'IF PCT BUY', groups: 1, read: (q) => `${money(q.nums[0].v)} ${q.has('DEPOSIT') ? 'of new money ' : ''}into ${q.groups[0]}`, run: depositEffect, if: (q) => q.nums[0].unit === 'usd' && !/\b(bought|deposited|added|invested|contributed)\b/.test(q.lower) && q.has('PCT') },
  { id: 'cash-added', need: 'NUM SYM|GROUP PCT DEPOSIT|BUY', may: 'PORTFOLIO HOWMUCH TOTAL SYM GROUP DEPOSIT WITHCASH', uses: 'IF PCT BUY CASH EXPECTED', syms: [0, 1], groups: [0, 1], rank: 3, read: (q) => `${money(q.nums[0].v)} more in cash`, run: cashAdded,
    if: (q) => ['usd', 'plain'].includes(q.nums[0].unit) && (/\b(?:BUY|DEPOSIT) NUM (?:in |of )?CASH\b/.test(q.form) || (/\bDEPOSIT NUM\b/.test(q.form) && !/\bNUM (?:in|into|to|on) (?:SYM|GROUP)\b/.test(q.form))) && q.syms.length + q.groups.length === 1 && !/\b(?:deposited|added|bought|put in)\b/.test(q.lower) },
  { id: 'losses', need: 'HARVEST|LOSS', may: 'HARVEST LOSS WHICH HOLDINGS HAVE HOWMUCH TOTAL UNREALIZED PORTFOLIO GROUP ALL SYM', uses: 'TAX SELL LIST', groups: [0, 1], syms: [0, 5], rank: 1, read: () => 'holdings below what you paid', run: losses,
    // What can be deducted depends on the year's other gains and limits.
    if: (q) => !/\b(deduct|deduction)\b/.test(q.lower) && (!/\bwrite off\b/.test(q.lower) || !q.has('TAX')) && (q.has('HARVEST') || (q.has('UNREALIZED') && q.has('LOSS')) || (q.has('TAX') && q.has('LOSS') && !/\btax(es)? (on|for|from|do|will|would)\b|\bowe\b/.test(q.lower))) && !/^(is|are|does|did|am|do (?!(i|we) have))\b/.test(q.lower) },
  { id: 'past-wash', need: 'WASH SYM', may: 'HAVE', uses: 'SELL BUY', rank: 2, read: (q) => `whether a past ${q.syms[0].symbol} sale was a wash sale`, run: pastWash, time: () => false, if: (q) => PAST_SALE.test(q.lower) && !q.has('BUY') },
  { id: 'wash-scan', need: 'WASH', may: 'HAVE TIME HOLDINGS ALL GAIN PORTFOLIO', uses: 'HOWMANY LIST SELL TAX', time: (t) => !t.future, rank: 1, read: () => 'buys within 30 days of your sales', run: washScan, if: (q) => /\b(?:any|did i|have i|do i have|how many|were any|was any|list|my|are there)\b/.test(q.lower) && !/\b(?:would|will|if|can|could|without|avoid)\b/.test(q.lower) && every(q, 'GAIN', /^(?:make|made)$/) },
  { id: 'bought-near-sale', need: 'BUY SELL NUM', may: 'SYM HAVE HOLDINGS ALL', uses: 'BUY SELL DAY', syms: [0, 1], rank: 3, read: () => 'buys within 30 days of your sales', run: washScan, if: (q) => /\b(?:did|have|has) (?:i|we)\b.*\bwithin (?:30|thirty) days (?:of|before|after)\b/.test(q.lower) },
  { id: 'wash', need: 'WASH SYM', may: 'TIME LOSS HAVE ALL HOWMUCH SHARES GAIN', uses: 'BUY SELL IF WHEN FIRST NOT DAY OTHER TAX BIGGEST LAST', maxTimes: 2, time: () => true, rank: 1, read: (q) => `the 30-day wash-sale window for ${q.syms[0].symbol}`, run: wash,
    if: (q) => (!PAST_SALE.test(q.lower) || q.has('BUY')) && allows(q, 'NOT', 'WASH') && !(q.has('OTHER') && !/\b(rest|remaining|remainder)\b/.test(q.lower)) && !(q.has('BIGGEST') && !/\bhow big\b/.test(q.lower)) && !(q.has('LAST') && !q.time) && q.tokens.every((t) => t.tag !== 'GAIN' || /^(make|makes)$/.test(t.low)) && q.times.every((t) => t.today || t.future || t.rolling || t.kind === 'point') },
  { id: 'wash-buy-back', need: 'SYM BUY WHEN|HOWLONG|FIRST', rank: 1, may: 'TIME LOSS HAVE', uses: 'SELL BUY WHEN FIRST DAY NOT', time: (t) => t.kind === 'point', read: (q) => `when you can buy ${q.syms[0].symbol} back without a wash sale`, run: wash, if: (q) => (buysBack(q) || (!q.has('SELL') && /^when (can|could|may|is it safe)\b/.test(q.lower) && /\b(back|again|rebuy)\b/.test(q.lower))) && !q.has('NOT') },
  { id: 'past-earnings', need: 'EARNINGS SYM|GROUP|HOLDINGS|COMPANY|LAST|WHICH', may: 'SYM GROUP HOLDINGS COMPANY WHICH TIME HAVE BEAT ALL', uses: 'WHEN LAST', groups: [0, 1], syms: [0, 3], time: () => true, read: () => 'past earnings reports', if: (q) => /\b(?:did|has|have|was|were|last|previous)\b/.test(q.lower) && !/^(?:do|does) /.test(q.lower) && !/\b(?:my|i|we) (?:last )?earnings\b|\bdid (?:i|we)\b/.test(q.lower) && !q.tokens.some((t) => t.tag === 'EARNINGS' && t.low === 'results' && !q.syms.length),
    run(q) { throw new Decline('not-in-data', `I only see the dates of coming reports, not past ones or their results. Ask “when does ${q.syms[0]?.symbol ?? 'a holding'} report next?”`); } },
  { id: 'earnings-for', need: 'EARNINGS SYM', may: 'TIME HAVE', uses: 'WHEN EXPECTED', time: coming, read: (q) => `${q.syms[0].symbol}’s next earnings date`, run: earningsFor, if: (q) => !PAST.test(q.lower) && !/\bmy earnings\b/.test(q.lower) },
  { id: 'earnings-vs-dividend', need: 'EARNINGS SYM DIVIDEND BEFOREAFTER', uses: 'EXPECTED WHEN', may: 'EARNINGS', read: (q) => `${q.syms[0].symbol}’s next report against its next dividend`, run: earningsVsDividend, if: (q) => !PAST.test(q.lower) },
  { id: 'earnings-list', need: 'EARNINGS', may: 'WHICH HOLDINGS COMPANY TIME GROUP HAVE HOWMUCH PORTFOLIO WORTH ALL', uses: 'WHEN EXPECTED FIRST LIST PCT HOWMANY', groups: [0, 1], time: coming, read: (q) => `which holdings report${q.time ? ` ${(q.time.ahead ?? q.time).label}` : ' next'}`, run: earningsList, if: (q) => (!q.groups[0] || q.groups[0] === 'Stocks') && aboutReports(q) && !PAST.test(q.lower) },
  { id: 'inside-fund', need: 'SYM SYM', may: 'HOWMUCH THROUGH HAVE TOTAL WORTH HOLDINGS ALL', uses: 'PCT', syms: 2, rank: 1, read: (q) => { const { f, c } = insideFund(q); return `how much of ${f.symbol} is ${c.symbol}`; }, run: insideOne, if: (q) => !!insideFund(q) },
  { id: 'through-funds', need: 'SYM THROUGH|GROUP|DIRECT', may: 'HOWMUCH HAVE THROUGH TOTAL GROUP HOLDINGS PORTFOLIO SHARES WORTH ALL WHICH', uses: 'PCT DIRECT THAN BIGGEST', syms: [1, 4], groups: [0, 1], rank: 1, read: (q) => `${q.syms.find((s) => !KNOWN_ETFS.has(s.symbol))?.symbol ?? 'a company'} directly and through your funds`, run: through,
    if: (q) => (!q.has('BIGGEST') || (q.has('WHICH') && /\bmost\b/.test(q.lower) && !q.has('SHARES'))) && viaFunds(q) && !insideFund(q) && q.syms.filter((s) => !KNOWN_ETFS.has(s.symbol)).length === 1 && q.groups.every((g) => g === 'ETFs') && !(q.has('THAN') && q.syms.length > 1) },
  { id: 'fund-overlap', need: 'SYM|GROUP THROUGH|COMMON|WHICH|HAVE', may: 'THROUGH COMMON GROUP HOLDINGS COMPANY WHICH HAVE HOWMUCH TOTAL ALL', uses: 'PCT DIFF HOWMANY', syms: [0, 4], groups: [0, 2], rank: 2, read: (q) => `what ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : 'your funds'} have in common`, run: fundOverlap,
    if: (q) => q.syms.length !== 1 && q.syms.every((s) => KNOWN_ETFS.has(s.symbol)) && (/\boverlap/.test(q.lower) || q.has('COMMON') || (q.syms.length === 2 && /\b(?:in|inside) both\b/.test(q.lower))) && (q.syms.length > 1 || (q.groups.length === 1 && q.groups[0] === 'ETFs')) },
  { id: 'biggest-inside', need: 'BIGGEST THROUGH', may: 'COMPANY HOLDINGS GROUP WHICH HAVE PORTFOLIO NUM TOTAL ALL HOWMUCH', uses: 'BIGGEST PCT', groups: [0, 2], nums: [0, 1], rank: 1, read: () => 'your largest companies, counting what your funds hold', run: biggestInside, if: (q) => q.nums.every((n) => n.unit === 'plain' && Number.isInteger(n.v) && n.v >= 1 && n.v <= 20) && !/\boverlap/.test(q.lower) && !q.groups.includes('Crypto') },
  { id: 'whats-inside', need: 'SYM', may: 'THROUGH HOLDINGS COMPANY WHICH HAVE NUM GROUP', uses: 'BIGGEST LIST', nums: [0, 1], groups: [0, 1], rank: 1, read: (q) => `the largest holdings of ${q.syms[0].symbol}`, run: whatsInside,
    if: (q) => { const F = esc(q.syms[0].low); return KNOWN_ETFS.has(q.syms[0].symbol) && (!/\b(i|my|me)\b/.test(q.lower) || /\bcompanies (?:do|am) i (?:own|hold|in|have) (?:through|via|in|inside)\b/.test(q.lower)) && (!q.nums.length || (q.has('BIGGEST') && q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v >= 1 && q.nums[0].v <= 20)) && new RegExp(`(?:top|biggest|largest|main)(?: \\d+| \\w+)?(?: holdings?| stocks?| companies| company| positions?| names)? (?:of|in|inside) ${F}$|^${F} (?:top |largest |biggest |main )?(?:\\d+ )?(?:holdings|companies|stocks)$|^${F}(?: s)? (?:top|largest|biggest)(?: \\d+)?$|^(?:what|which) companies (?:do|am) i (?:own |hold |have )?(?:through|via|in|inside) ${F}$|^who (?:is |are )?(?:in|inside) ${F}$|^(?:what |whats |what is )?${F}(?: s)? (?:biggest|largest|top|main) (?:holdings?|stocks?|company|companies|position)$|^(?:what|whats)(?: is)? (?:inside|in)(?: of)? ${F}$|\\b(?:holdings|companies|stocks|positions) (?:of|in|inside) ${F}$|^(?:what|which)(?: companies)? (?:does|do) ${F} (?:hold|own|have|contain)$`).test(q.lower); } },
  { id: 'own-any', need: 'SYM HAVE', may: 'ALL SHARES HOLDINGS PORTFOLIO', rank: 2, read: (q) => `whether you own ${q.syms[0].symbol}, directly or through funds`, run: ownAny, if: (q) => /^(?:so |and |hey )*(do|have) (i|we)\b/.test(q.lower) },
  { id: 'fund-fees', need: 'FEES|CHEAP|EXPENSIVE', may: 'FEES RECEIVED HOWMUCH SYM GROUP COST HOLDINGS PORTFOLIO TOTAL HAVE WHICH ALL TIME CHEAP EXPENSIVE TOOMUCH LOSS', uses: 'PERYEAR PCT AVG BIGGEST SMALLEST LIST MORE LESS THAN', syms: [0, 5], groups: [0, 1], time: (t) => !!t.calendarTo && t.unit === 'year' && !t.past, read: () => 'what your funds charge a year', run: fundFees,
    // "Cheapest fund" is about what funds charge; "cheapest stock" is about a price.
    if: (q) => (q.has('FEES') || (q.groups[0] === 'ETFs' && !q.syms.length) || (q.syms.length > 1 && q.syms.every((s) => KNOWN_ETFS.has(s.symbol)))) && (!q.has('MORE', 'LESS', 'THAN') || (q.syms.length > 1 && q.syms.every((s) => KNOWN_ETFS.has(s.symbol)))) && !(q.has('MORE', 'LESS', 'CHEAP', 'EXPENSIVE') && ASKS_YES.test(q.lower) && !(q.has('FEES') && q.syms.length === 2 && !missingFee(q))) && q.tokens.every((t) => t.tag !== 'RECEIVED' || /^pay(ing)?$/.test(t.low)) && (!q.groups[0] || q.groups[0] === 'ETFs') && !/\bpaid\b|\bspent\b/.test(q.lower) && !(q.has('BIGGEST', 'SMALLEST') && !q.has('WHICH', 'GROUP', 'HOLDINGS')) && !(q.has('BIGGEST') && q.has('SMALLEST')) && !/\brobinhood\b/.test(q.lower) && every(q, 'LOSS', /^(?:lose|losing)$/) },
  { id: 'fund-cost', need: 'COST PERYEAR SYM|GROUP', may: 'HOWMUCH TOTAL HOLDINGS ALL', uses: 'PERYEAR', syms: [0, 5], groups: [0, 1], read: () => 'what your funds charge a year', run: fundFees, if: (q) => (!q.groups[0] || q.groups[0] === 'ETFs') && !/\bpaid\b|\bspent\b|\bpay\b/.test(q.lower) },
];
