// Ask's calculations for how people really ask: "how is NVDA doing" (today and
// since you bought, as it can mean either), leaving something out, "second
// biggest", prices of everything, and small arithmetic on a percent. Where a
// question has two honest readings, one answer gives both and says which is
// which. Pure functions; see calculator.js.

import { r2, money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, date, needHome, notHeld, unreadNote, Decline, changeOver, changeText, day } from './calc-kit.js';
import { KIND, isNow, asRead, groupWord, words, exclusion, heldOne, costMaybe, account } from './calc-whatif.js';
import { rowsIn, movesToday, todayMove, retStep, sumOf, strictStocks, up } from './calc-returns.js';
import { rankedIn, priceOf } from './calc-holdings.js';
import { nextDividend } from './calc-dividends.js';
import { lastDividend } from './calc-flows.js';

const lows = (q, tag) => q.tokens.filter((t) => t.tag === tag).map((t) => t.low);
const every = (q, tag, re) => lows(q, tag).every((w) => re.test(w));

// ---- How something is doing ---------------------------------------------------------------

/** "Doing well", "going up", "up or down": a direction with no period, so today and since you bought both count. */
const DOING = /^(doing|doing [a-z]+|perform|performing|performing [a-z]+|performance|up|down|up or down|gone up or down|go up or down|goes up or down|went up or down|gain or loss|in the green|in the red|gone up|gone down|red|negative)$/;
const MOVING = /^(going up|goes up|go up|went up|rising|rise|rises|rose|risen|increasing|increase|increased|increases|climbing|growing|falling|fall|fell|dropping|drop|dropped|declining|decline|declined|decreasing|decrease|decreased|sinking|slipping|sliding|goes down|go down|went down|dip|dipped|jump|jumped|tanking|crashing|bleeding|cratering|nosediving|getting [a-z]+|mooning|ripping|pumping|flying|soaring|popping off|taking off)$/;
/** Your own result ("how much am I up on NVDA") is since you bought; calc-returns.js answers it. */
const about = (q) => !/\b(i|we|me|us)\b/.test(q.lower);

/** Returns since you bought, or null when what you paid wasn't read. */
function boughtRows(book, group = null) {
  try { return rowsIn(book, group); } catch (e) { if (e instanceof Decline) return null; throw e; }
}
const since = (rows) => { const [ret, cost] = [sumOf(rows, 'totalReturn'), sumOf(rows, 'cost')]; return { ret, p: (ret / cost) * 100 }; };
const todayQ = (q, over) => ({ ...q, syms: [], groups: [], has: () => false, ...over });

function doing(q, book) {
  if (q.syms.length) {
    const outs = q.syms.map((s) => {
      const p = heldOne(book, s.symbol);
      if (!p) { if (q.syms.length > 1) throw new Decline('not-in-data', `You don’t hold ${s.symbol}.`); return notHeld(s.symbol); }
      const today = todayMove(todayQ(q, { syms: [s] }), book);
      const r = costMaybe(book, s.symbol);
      if (!r) return { ...today, notes: [`I haven’t read what you paid for ${s.symbol}, so this is only today.`] };
      return { headline: `${today.headline} Since you bought, you’re ${up(r.totalReturn)} (${spct(r.totalReturnPct)}) on it.`, values: [usd(`${s.symbol} total return`, r.totalReturn), per(`${s.symbol} total return`, r.totalReturnPct), ...today.values], steps: [...today.steps, retStep(r)], source: asRead(book) };
    });
    return outs.length === 1 ? outs[0] : { headline: outs.map((o) => o.headline).join(' '), values: outs.flatMap((o) => o.values), steps: outs.flatMap((o) => o.steps), notes: outs.flatMap((o) => o.notes ?? []), source: outs.find((o) => o.source)?.source };
  }
  const g = q.groups[0] ?? null;
  const today = todayMove(todayQ(q, { groups: q.groups }), book);
  const rows = boughtRows(book, g);
  // Which way each one is going, when that is what was asked.
  const moves = q.has('RISE', 'FALL') ? movesToday(book).filter((m) => !g || (g === 'Stocks' && !strictStocks(q)) || m.kind === KIND[g]) : [];
  const [ups, downs] = [moves.filter((m) => m.dollars > 0).length, moves.filter((m) => m.dollars < 0).length];
  const count = moves.length ? ` ${ups} of your ${moves.length} holdings ${ups === 1 ? 'is' : 'are'} up today and ${downs} ${downs === 1 ? 'is' : 'are'} down.` : '';
  const counts = moves.length ? [num('Up today', ups), num('Down today', downs)] : [];
  if (!rows) return { ...today, headline: today.headline + count, values: [...today.values, ...counts], notes: [...(today.notes ?? []), 'I haven’t read what you paid for everything, so this is only today.'] };
  if (!rows.length) return today;
  const mine = since(rows);
  const whole = g === 'Stocks' && !strictStocks(q) ? boughtRows(book) : null;
  const all = whole && whole.length > rows.length ? since(whole) : null;
  return {
    headline: `${today.headline}${count} Since you bought, you’re ${up(mine.ret)} (${spct(mine.p)})${g ? ` on your ${groupWord(g, 'individual')}` : ' on what you hold'}${all ? `, and ${up(all.ret)} (${spct(all.p)}) on everything you hold` : ''}.`,
    values: [...today.values, ...counts, usd('Total return', mine.ret), per('Total return', mine.p), ...(all ? [usd('Total return on everything', all.ret), per('Total return on everything', all.p)] : [])],
    steps: [...today.steps, ...rows.map(retStep)], notes: ['Dividends and shares you already sold aren’t included in the return.'], source: asRead(book),
  };
}
const asksDoing = (q) => about(q) && !/\bhow (long|far|many)\b/.test(q.lower) && !/\bwhat(?:'s| is)? (?:my )?(?:gain|loss|profit)/.test(q.lower)
  && every(q, 'GAIN', DOING) && every(q, 'LOSS', DOING) && every(q, 'RISE', MOVING) && every(q, 'FALL', MOVING) && every(q, 'THAN', /^or$/)
  && (!q.has('THAN') || (q.has('GAIN', 'RISE') && q.has('LOSS', 'FALL')))
  && (!q.has('HOWMUCH') || q.syms.length > 0)
  // A company or the market on its own isn't your account.
  && (q.syms.length > 0 || /\b(my|our|the) /.test(q.lower) || q.has('PORTFOLIO')) && !(q.syms.length && q.groups.length);

// ---- Leaving something out -------------------------------------------------------------------

/** "How much did I make this month without NVDA": price moves of everything else. */
function changeWithout(q, book) {
  const out = exclusion(q);
  for (const s of out.s.syms) if (!heldOne(book, s)) throw new Decline('not-in-data', `You don’t hold ${s}, so there’s nothing to leave out.`);
  let items; let w; let extra = {};
  if (q.time.today) { items = movesToday(book).map((m) => ({ ...m, before: m.before })); w = 'today'; } else {
    const time = q.time.kind === 'point' && q.time.ago ? { ...q.time, to: book.now, label: `since ${q.time.label}` } : q.time;
    const c = changeOver(book, time);
    if (c.unsure.length) throw new Decline('not-in-data', `It looks like ${joinAnd(c.unsure)} split its shares in that time, so a gain or loss would be a guess.`);
    items = c.holdings.filter((h) => h.priceBefore != null).map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, before: h.sharesBefore * h.priceBefore }));
    w = changeText(q.time); extra = { notes: c.notes };
  }
  const group = out.rest.find((t) => t.tag === 'GROUP')?.group;
  const pool = group ? items.filter((i) => i.kind === KIND[group]) : items;
  const left = pool.filter((i) => !out.skip(i));
  if (left.length === pool.length) throw new Decline('unclear', `${out.label} isn’t part of that, so leaving it out changes nothing.`);
  const [total, before, whole] = [sumOf(left, 'dollars'), left.reduce((n, i) => n + i.before, 0), sumOf(pool, 'dollars')];
  if (!left.length || !(before > 0)) throw new Decline('not-in-data', 'That leaves nothing to count.');
  const p = (total / before) * 100;
  return {
    headline: `Leaving out ${out.label}, price moves ${total < 0 ? 'cost you' : 'made you'} ${money(Math.abs(total))} (${spct(p)})${group ? ` on your ${groupWord(group, 'individual')}` : ''} ${w}. With ${out.s.syms.length + out.s.groups.length > 1 ? 'them' : 'it'}, it’s ${signed(whole)}.`,
    values: [usd('Without it', total), per('Without it', p), usd('With it', whole)], steps: [...left.map((i) => `${i.symbol}: ${signed(i.dollars)}`), `Added up: ${signed(total)} ÷ ${money(before)} at the start = ${spct(p, 2)}`],
    notes: ['Counted from price moves on the shares you held at the start, without dividends.', ...(extra.notes ?? [])],
  };
}

/** The same account without some holdings, for "biggest holding besides NVDA". */
function leaving(book, skip) {
  const a = needHome(book);
  const positions = a.positions.filter((p) => !skip(p));
  return Object.create(book, { analysis: { value: Object.create(a, { positions: { value: positions }, unread: { value: a.unread } }) } });
}
function rankedWithout(q, book) {
  const out = exclusion(q);
  for (const s of out.s.syms) if (!heldOne(book, s)) throw new Decline('not-in-data', `You don’t hold ${s}, so there’s nothing to leave out.`);
  const groups = [...new Set(out.rest.filter((t) => t.tag === 'GROUP').map((t) => t.group))];
  const r = rankedIn({ ...q, syms: [], groups }, leaving(book, out.skip));
  return { ...r, headline: `Leaving out ${out.label}: ${r.headline}` };
}

const PLACE = { second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5 };
function nth(q, book) {
  const a = needHome(book);
  const g = q.groups[0];
  const loose = g === 'Stocks' && !strictStocks(q);
  const pool = a.positions.filter((p) => !g || p.kind === KIND[g] || (loose && p.kind === 'etf'));
  const small = q.has('SMALLEST');
  const [word] = lows(q, 'NTH');
  const n = PLACE[word];
  const list = (ps) => [...ps].sort((x, y) => (small ? x.value - y.value : y.value - x.value));
  const p = list(pool)[n - 1];
  if (!p) return { headline: `You only have ${plural(pool.length, 'holding')} like that.`, values: [num('Holdings', pool.length)], steps: [] };
  const only = loose ? list(pool.filter((x) => x.kind === 'stock'))[n - 1] : null;
  const long = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' }[n];
  return {
    headline: `Your ${long} ${small ? 'smallest' : 'largest'} ${g === 'ETFs' ? 'ETF' : g === 'Crypto' ? 'coin' : loose ? 'stock or ETF' : 'holding'} is ${p.symbol}: ${money(p.value)}, ${pct(p.pct)} of your portfolio.${only && only !== p ? ` Of your individual stocks, it’s ${only.symbol}: ${money(only.value)}.` : ''}`,
    values: [usd(`${p.symbol} value`, p.value), per(`${p.symbol} share of portfolio`, p.pct), ...(only && only !== p ? [usd(`${only.symbol} value`, only.value)] : [])],
    steps: list(pool).map((x) => `${x.symbol}: ${money(x.value)}`), notes: unreadNote(a), about: p.symbol,
  };
}

/** "What are the prices of my stocks". */
function prices(q, book) {
  const a = needHome(book);
  const g = q.groups[0];
  const list = a.positions.filter((p) => !g || p.kind === KIND[g] || (g === 'Stocks' && !strictStocks(q) && p.kind === 'etf'));
  if (!list.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  return { headline: `Prices now: ${joinAnd(list.map((p) => `${p.symbol} ${priceOf(p)}`))}.`, values: list.map((p) => usd(`${p.symbol} price`, p.price)), steps: ['Prices on your Robinhood home page'], notes: unreadNote(a) };
}

// ---- The account, asked sideways ----------------------------------------------------------------

function howRich(q, book) {
  const v = account(book).value;
  const goal = /billion/.test(q.lower) ? 1e9 : /million/.test(q.lower) ? 1e6 : null;
  const values = [usd('Account value', v)];
  const steps = [`Robinhood shows ${money(v)} on your home page`];
  if (!goal) return { headline: `That’s for you to say, but this account is worth ${money(v)}.`, values, steps };
  if (v >= goal) return { headline: `Yes: this account alone is worth ${money(v)}.`, values, steps };
  return { headline: `Not from this account: it’s worth ${money(v)}, ${money(goal - v)} short of ${money(goal)}.`, values: [...values, usd('Short by', goal - v)], steps: [...steps, `${money(goal)} − ${money(v)} = ${money(goal - v)}`] };
}

function summary(q, book) {
  const a = needHome(book);
  const { value, cash } = account(book);
  const s = book.snap.today;
  const rows = boughtRows(book);
  const r = rows?.length ? since(rows) : null;
  return {
    headline: `Your account is worth ${money(value)}: ${plural(a.positions.length, 'holding')} worth ${money(a.invested)}${cash == null ? '' : cash < 0 ? `, less ${money(-cash)} you’ve borrowed` : ` and ${money(cash)} in cash`}.${s ? ` Today you’re ${up(s.amount)} (${spct(s.pct, 2)}).` : ''}${r ? ` Since you bought, you’re ${up(r.ret)} (${spct(r.p)}).` : ''}`,
    values: [usd('Account value', value), ...(cash != null ? [usd('Cash', cash)] : []), ...(s ? [usd('Today', s.amount), per('Today', s.pct)] : []), ...(r ? [usd('Total return', r.ret), per('Total return', r.p)] : [])],
    steps: [`Robinhood shows ${money(value)} on your home page`, ...(rows ?? []).map(retStep)], notes: [...unreadNote(a), ...(r ? [] : ['I haven’t read what you paid for everything, so there’s no return since you bought.'])], ...(r ? { source: asRead(book) } : {}),
  };
}

/** A bank balance isn't here to see: says so, and gives what is. */
function notABank(q, book) {
  const { value, cash } = account(book);
  return { headline: `I can’t see your bank, only Robinhood. Your account there is worth ${money(value)}${cash != null && cash >= 0 ? `, and ${money(cash)} of that is cash` : ''}.`, values: [usd('Account value', value), ...(cash != null ? [usd('Cash', cash)] : [])], steps: [`Robinhood shows ${money(value)} on your home page`] };
}

function whereDividend(q, book) {
  const x = { ...q, nums: [], has: (...t) => t.includes('LAST') };
  let last = null;
  try { last = lastDividend(x, book); } catch (e) { if (!(e instanceof Decline)) throw e; }
  const next = nextDividend({ ...q, nums: [] }, book);
  // What Robinhood lists as pending is the one on its way.
  const sym = q.syms[0]?.symbol;
  const [due] = (book.details.income?.pending ?? []).filter((x) => x.date >= book.now - 864e5 && (!sym || book.names[sym]?.raw === x.name)).sort((a, b) => a.date - b.date);
  if (due) return { headline: `${money(due.amount)} from ${due.name} is on its way, due ${day(due.date)}.${last ? ` ${last.headline}` : ''}`, values: [usd('On its way', due.amount), date('Due', due.date), ...(last?.values ?? [])], steps: ['Listed as pending on your History page', ...(last?.steps.slice(0, 1) ?? [])], source: last?.source };
  return { headline: `${next.headline}${last ? ` ${last.headline}` : ''}`, values: [...next.values, ...(last?.values ?? [])], steps: [...next.steps, ...(last?.steps.slice(0, 1) ?? [])], notes: next.notes ?? [], source: last?.source };
}

// ---- Arithmetic on a percent ------------------------------------------------------------------

/** "If I lose 20%, what do I need to get back": more than was lost, as there's less to grow. */
function recover(q) {
  const { v } = q.nums[0];
  const need = (1 / (1 - v / 100) - 1) * 100;
  return {
    headline: `After losing ${pct(v, v % 1 ? 1 : 0)}, it takes a gain of ${pct(need)} to get back to where you were.`, values: [per('Gain needed', need)], whole: true,
    steps: [`What’s left: 100% − ${qty(v)}% = ${qty(100 - v)}%`, `100 ÷ ${qty(100 - v)} − 1 = ${pct(need, 2)}`], notes: ['The size of the account doesn’t matter for this.'],
  };
}

/** "$1,000, up 60%": what is made and what comes back. */
function grown(q) {
  const base = q.nums.find((n) => n.unit === 'usd').v;
  const { v } = q.nums.find((n) => n.unit === 'pct');
  const lost = q.has('FALL', 'LOSS') && !q.has('RISE');
  const by = (base * v) / 100 * (lost ? -1 : 1);
  return {
    headline: `${money(base)} ${lost ? 'down' : 'up'} ${qty(v)}% is ${money(base + by)}: you’d ${lost ? 'lose' : 'make'} ${money(Math.abs(by))}, and ${money(base + by)} is what you’d have in all.`, values: [usd(lost ? 'Loss' : 'Profit', Math.abs(by)), usd('In all', base + by)], whole: true,
    steps: [`${money(base)} × ${qty(v)}% = ${money(Math.abs(by))}`, `${money(base)} ${lost ? '−' : '+'} ${money(Math.abs(by))} = ${money(base + by)}`], notes: ['Without taxes or fees.'],
  };
}

/** "What is 15% of $2,000". */
function percentOfNumber(q) {
  const [a, b] = q.nums;
  const v = (a.v * b.v) / 100;
  const show = b.unit === 'usd' ? money : qty;
  return { headline: `${qty(a.v)}% of ${show(b.v)} is ${show(v)}.`, values: [b.unit === 'usd' ? usd('Amount', v) : num('Amount', v)], steps: [`${show(b.v)} × ${qty(a.v)}% = ${show(v)}`] };
}

const noSubject = (q) => !q.syms.length && !q.groups.length;
const samePct = (q) => q.nums.length > 0 && q.nums.every((n) => n.unit === 'pct' && n.v === q.nums[0].v) && q.nums[0].v > 0 && q.nums[0].v < 100;
/** The dollars and the percent, and any other amount only as one of the choices offered: "would I have $600 or $1,600". */
const oneSum = (q) => {
  const usdAt = q.nums.filter((n) => ['usd', 'plain'].includes(n.unit));
  return q.nums.filter((n) => n.unit === 'pct').length === 1 && q.nums.findIndex((n) => n.unit === 'usd') >= 0 && q.nums.indexOf(usdAt[0]) < 2 && usdAt[0].unit === 'usd' && (usdAt.length === 1 || (usdAt.length === 3 && /\$?[\d,.]+k? or \$?[\d,.]+k?$/.test(q.lower)));
};

export const MORE = [
  { id: 'summary', need: 'SUMMARY PORTFOLIO', read: () => 'your account: its value, today and since you bought', run: summary },
  { id: 'doing', need: 'GAIN|LOSS|RISE|FALL', may: 'SYM GROUP PORTFOLIO HOLDINGS GAIN LOSS RISE FALL HAVE HOWMUCH PRICE WORTH SHARES TOTAL ALL', uses: 'THAN', syms: [0, 6], groups: [0, 1], rank: 6, time: () => false,
    read: (q) => `how ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : q.groups[0] ? `your ${groupWord(q.groups[0])}` : 'your account'} ${q.syms.length > 1 || q.groups[0] ? 'are' : 'is'} doing, today and since you bought`, run: doing,
    if: (q) => asksDoing(q) && !(q.syms.length && q.has('PORTFOLIO')) && (!q.has('HAVE') || /^have\b|\bhave (gone|been)\b/.test(q.lower)) && !(q.has('PRICE', 'WORTH') && q.has('HOWMUCH')) && !(noSubject(q) && !q.has('RISE', 'FALL')) && !/\banything|any of|any (stock|holding|position)/.test(q.lower) },
  { id: 'change-without', need: 'TIME NOT|EXCEPT SYM|GROUP', may: 'RISE FALL HOWMUCH PORTFOLIO HOLDINGS TOTAL HAVE GAIN LOSS CHANGE SYM GROUP ALL', uses: 'NOT PCT', syms: [0, 5], groups: [0, 3], rank: 3, time: (t) => !t.future, read: (q) => `price moves leaving out ${exclusion(q).label}`, run: changeWithout,
    if: (q) => { const x = exclusion(q); return !!x?.s && !x.s.cash && (q.has('EXCEPT') || (q.time.today && /^today\b/.test(q.lower) && !q.has('HOWMUCH', 'PORTFOLIO', 'HAVE')) || q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL')) && !x.rest.some((t) => t.tag === 'SYM' || t.tag === 'CASH') && new Set(x.rest.filter((t) => t.tag === 'GROUP').map((t) => t.group)).size <= 1; } },
  { id: 'ranked-without', need: 'BIGGEST|SMALLEST NOT|EXCEPT SYM|GROUP', may: 'NUM HOLDINGS GROUP SYM WHICH HAVE PORTFOLIO WORTH HOWMUCH COMPANY', uses: 'BIGGEST SMALLEST NOT', syms: [0, 5], groups: [0, 2], nums: [0, 1], rank: 3, read: (q) => `your ${q.has('SMALLEST') ? 'smallest' : 'largest'} holding, leaving out ${exclusion(q).label}`, run: rankedWithout,
    if: (q) => { const x = exclusion(q); return !!x?.s && !x.s.cash && !(q.has('BIGGEST') && q.has('SMALLEST')) && [...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].every((w) => /biggest|largest|smallest|top|main|tiniest/.test(w)) && !x.rest.some((t) => t.tag === 'SYM' || t.tag === 'CASH') && x.rest.some((t) => ['HOLDINGS', 'GROUP', 'COMPANY'].includes(t.tag)) && q.nums.every((n) => n.unit === 'plain' && Number.isInteger(n.v) && n.v >= 1 && n.v <= 50); } },
  { id: 'nth-biggest', need: 'NTH BIGGEST|SMALLEST', may: 'GROUP HOLDINGS COMPANY WHICH HAVE PORTFOLIO WORTH', uses: 'NTH BIGGEST SMALLEST', groups: [0, 1], rank: 3, time: isNow, read: (q) => `your ${lows(q, 'NTH')[0]} ${q.has('SMALLEST') ? 'smallest' : 'largest'} holding`, run: nth,
    if: (q) => lows(q, 'NTH').length === 1 && new RegExp(`\\b${lows(q, 'NTH')[0]} (biggest|largest|smallest|tiniest)\\b`).test(q.lower) && !(q.has('BIGGEST') && q.has('SMALLEST')) },
  { id: 'prices', need: 'PRICE HOLDINGS|GROUP', may: 'TIME HAVE ALL GROUP PORTFOLIO', uses: 'LIST', groups: [0, 1], time: isNow, read: () => 'the price of each holding now', run: prices, if: (q) => /\bprices\b/.test(q.lower) || q.has('LIST') || /\bprice of (each|all|every|my (stocks|holdings|etfs))\b/.test(q.lower) },
  { id: 'how-rich', need: 'RICH', read: () => 'your account’s value', run: howRich, if: (q) => /^how (rich|wealthy) (am|are) (i|we)$/.test(q.lower) || /^(so )?(am|are) (i|we) (a |yet |now |officially )*[a-z]+( yet| now)?$/.test(q.lower) },
  { id: 'bank', need: 'BANK', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL ALL', time: isNow, uses: '', read: () => 'your Robinhood account, as your bank isn’t here', run: notABank, if: (q) => !/\b(from|to|into|between)\b/.test(q.lower) },
  { id: 'dividend-where', need: 'WHERE DIVIDEND', may: 'SYM', uses: 'LAST EXPECTED', syms: [0, 1], read: () => 'your next dividend and your last one', run: whereDividend, if: (q) => /^where\b/.test(q.lower) && !/\bfrom\b/.test(q.lower) },
  { id: 'recover-math', need: 'NUM LOSS|FALL BREAKEVEN|REACH', groups: [0, 1], may: 'GROUP IT IF GAIN RISE NEED HOWMUCH PORTFOLIO HOLDINGS HAVE BREAKEVEN TIME WORTH CHANGE', uses: 'IF PCT', nums: [1, 2], rank: 3, maxTimes: 1, time: () => true, read: (q) => `the gain that undoes a ${qty(q.nums[0].v)}% loss`, run: recover,
    if: (q) => samePct(q) && !q.syms.length && (!q.groups.length || /\b(an?|the) (stock|etf|fund|coin|crypto)\b/.test(q.lower)) && q.has('BREAKEVEN') && q.has('IF') && !/\bhow (long|many)\b|\bprobab|\bchance/.test(q.lower) },
  { id: 'grown-math', need: 'NUM IF RISE|FALL|GAIN|LOSS', may: 'HOWMUCH BUY SHARES WORTH GAIN LOSS RISE FALL HAVE INVESTED TOTAL COST', uses: 'IF BUY SELL THAN', nums: [2, 4], rank: 4, read: () => 'an amount after a percent change', run: grown,
    if: (q) => noSubject(q) && oneSum(q) && !(q.has('RISE') && q.has('FALL')) && !(q.has('GAIN') && q.has('LOSS')) && !(q.has('GAIN') && q.has('FALL')) && !(q.has('LOSS') && q.has('RISE')) && every(q, 'THAN', /^or$/) && !/\bmore\b/.test(q.lower) && q.has('BUY', 'INVESTED', 'HAVE') },
  { id: 'percent-of-number', need: 'NUM', may: 'HOWMUCH', nums: 2, rank: 1, read: () => 'a percent of a number', run: percentOfNumber, if: (q) => q.nums[0].unit === 'pct' && ['usd', 'plain'].includes(q.nums[1].unit) && /^(so )?(what|whats|how much)( is| s)? (about )?[\d.,]+ ?% of (about )?\$?[\d.,]+(k|m)?( dollars| bucks)?$/.test(q.lower) },
];
