// Ask's calculations about what you hold now: balance, cash, holdings, groups,
// shares of the portfolio, sums and comparisons. See calculator.js for how a
// calculation is declared. Pure functions.

import { conclusions } from './conclusions.js';
import { money, pct, qty, joinAnd, plural, usd, per, num, needHome, heldOrSay, notHeld, Decline } from './calc-kit.js';

const isNow = (t) => !!t.today;
const line = (p) => `${p.symbol}: ${qty(p.quantity)} × ${money(p.price)} = ${money(p.value)}`;
const shareStep = (label, value, total) => `${money(value)} ÷ ${money(total)} (holdings plus cash) = ${pct((value / total) * 100, 2)}${label ? ` for ${label}` : ''}`;
const group = (a, name) => a.groups.find((g) => g.name === name) ?? { name, value: 0, pct: 0, count: 0, changePct: null };
const groupWord = (g) => ({ ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto', Cash: 'cash' })[g];

function holdingCard(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  const a = book.analysis;
  const unit = p.kind === 'crypto' ? '' : p.quantity === 1 ? ' share' : ' shares';
  const wantsShares = q.has('SHARES', 'HOWMANY');
  const wantsPrice = q.has('PRICE');
  const wantsPct = q.has('PCT');
  const onlyPrice = wantsPrice && !q.has('WORTH', 'HAVE', 'PCT', 'SHARES', 'HOWMANY');
  const headline = onlyPrice ? `${symbol} is at ${money(p.price)}.`
    : wantsPct && !wantsShares ? `${symbol} is ${pct(p.pct)} of your portfolio (${money(p.value)}).`
      : `You have ${qty(p.quantity)}${unit}${unit ? ' of' : ''} ${symbol}, worth ${money(p.value)}${wantsPct ? `, ${pct(p.pct)} of your portfolio` : ''}.`;
  return {
    headline,
    values: onlyPrice ? [usd(`${symbol} price`, p.price)] : [usd(`${symbol} value`, p.value), num(`${symbol} shares`, p.quantity), per(`${symbol} share of portfolio`, p.pct)],
    steps: onlyPrice ? [`Price on your Robinhood home page: ${money(p.price)}`] : [line(p), shareStep('', p.value, a.total)],
  };
}

function holdingsSum(q, book) {
  const a = needHome(book);
  const found = q.syms.map((s) => ({ s, p: heldOrSay(book, s.symbol) }));
  const missing = found.filter((f) => !f.p).map((f) => f.s.symbol);
  const ps = found.filter((f) => f.p).map((f) => f.p);
  if (!ps.length) return { headline: `You don’t hold ${joinAnd(missing)}.`, values: [usd('Value', 0)], steps: ['None of these are among your holdings.'] };
  const total = ps.reduce((n, p) => n + p.value, 0);
  const [x, y] = [...ps].sort((m, n) => n.value - m.value);
  const comparing = q.has('MORE', 'LESS', 'THAN', 'DIFF', 'WHICH', 'BIGGEST', 'SMALLEST', 'OVER', 'UNDER') && !q.has('TOTAL');
  if (comparing && missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}, so there’s nothing to compare.`);
  if (comparing && ps.length === 2) {
    const diff = x.value - y.value;
    return {
      headline: `${x.symbol} is worth more: ${money(x.value)} against ${money(y.value)} for ${y.symbol}, a difference of ${money(diff)}.`,
      values: [usd('Difference', diff), usd(`${x.symbol} value`, x.value), usd(`${y.symbol} value`, y.value)],
      steps: [line(x), line(y), `${money(x.value)} − ${money(y.value)} = ${money(diff)}`],
    };
  }
  return {
    headline: `${joinAnd(ps.map((p) => p.symbol))} ${ps.length === 1 ? 'is' : 'are together'} worth ${money(total)}, ${pct((total / a.total) * 100)} of your portfolio.`,
    values: [usd('Together', total), per('Share of portfolio', (total / a.total) * 100), ...ps.map((p) => usd(`${p.symbol} value`, p.value))],
    steps: [...ps.map(line), `Added up: ${money(total)}`, shareStep('', total, a.total)],
    notes: missing.length ? [`You don’t hold ${joinAnd(missing)}.`] : [],
  };
}

function groupCard(q, book) {
  const a = needHome(book);
  const names = [...new Set(q.groups)];
  if (q.has('CASH')) names.push('Cash');
  const gs = names.map((n) => group(a, n));
  const steps = gs.map((g) => `${g.name}${g.name === 'Cash' ? '' : ` (${plural(g.count, 'holding')})`}: ${money(g.value)} ÷ ${money(a.total)} = ${pct(g.pct, 2)}`);
  const values = gs.flatMap((g) => [usd(`${g.name} value`, g.value), per(`${g.name} share of portfolio`, g.pct)]);
  const notes = [];
  if (gs.length === 1) {
    const g = gs[0];
    // "My stocks" can mean everything that isn't crypto: say both, so neither reading misleads.
    const etfs = group(a, 'ETFs');
    if (g.name === 'Stocks' && etfs.value > 0 && !/individual|single|regular/i.test(q.text)) notes.push(`Counting your ETFs too, it’s ${money(g.value + etfs.value)} (${pct(g.pct + etfs.pct)}).`);
    return { headline: `Your ${groupWord(g.name)} are worth ${money(g.value)}, ${pct(g.pct)} of your portfolio.`.replace('crypto are', 'crypto is'), values, steps, notes };
  }
  const total = gs.reduce((n, g) => n + g.value, 0);
  const [x, y] = [...gs].sort((m, n) => n.value - m.value);
  return {
    headline: `${joinAnd(gs.map((g) => `${g.name} ${money(g.value)} (${pct(g.pct)})`))}. Together ${money(total)} (${pct((total / a.total) * 100)})${gs.length === 2 ? `; ${x.name} are ahead by ${money(x.value - y.value)}` : ''}.`.replace('Crypto are', 'Crypto is').replace('Cash are', 'Cash is'),
    values: [...values, usd('Together', total), ...(gs.length === 2 ? [usd('Difference', x.value - y.value)] : [])], steps,
  };
}

function ranked(q, book) {
  const a = needHome(book);
  const small = q.has('SMALLEST') && !q.has('BIGGEST');
  const n = Math.min(q.nums[0]?.v ?? (/s\b/.test(q.tokens.find((t) => ['HOLDINGS', 'GROUP'].includes(t.tag))?.text ?? '') && !q.has('WHICH') ? 3 : 1), a.positions.length);
  const kind = { ETFs: 'etf', Crypto: 'crypto' }[q.groups[0]];
  const pool = (kind ? a.positions.filter((p) => p.kind === kind) : a.positions);
  if (!pool.length) return { headline: `You don’t hold any ${groupWord(q.groups[0])}.`, values: [num('Holdings', 0)], steps: [] };
  const list = (small ? [...pool].reverse() : pool).slice(0, n);
  const total = list.reduce((s, p) => s + p.value, 0);
  const notes = [];
  // "Biggest stock" may mean individual stocks only: name that one too when it differs.
  if (q.groups[0] === 'Stocks') {
    const only = (small ? [...a.positions].reverse() : a.positions).filter((p) => p.kind === 'stock').slice(0, n);
    if (only.length && only.map((p) => p.symbol).join() !== list.map((p) => p.symbol).join()) notes.push(`Counting individual stocks only: ${joinAnd(only.map((p) => `${p.symbol} ${money(p.value)} (${pct(p.pct)})`))}.`);
  }
  return {
    headline: list.length === 1 ? `Your ${small ? 'smallest' : 'largest'} holding is ${list[0].symbol}: ${money(list[0].value)}, ${pct(list[0].pct)} of your portfolio.`
      : `Your ${small ? 'smallest' : 'top'} ${list.length}: ${joinAnd(list.map((p) => `${p.symbol} ${money(p.value)} (${pct(p.pct)})`))}. Together that’s ${pct((total / a.total) * 100)}.`,
    values: [...list.flatMap((p) => [usd(`${p.symbol} value`, p.value), per(`${p.symbol} share of portfolio`, p.pct)]), ...(list.length > 1 ? [per('Together', (total / a.total) * 100), usd('Together', total)] : [])],
    about: list.length === 1 ? list[0].symbol : null,
    steps: [...list.map(line), `Shares are of ${money(a.total)}, holdings plus cash`], notes,
  };
}

const HOLD = 'HOWMUCH HOWMANY SHARES WORTH PRICE HAVE PCT PORTFOLIO TOTAL HOLDINGS INVESTED TIME ALL';

export const HOLDINGS = [
  {
    id: 'account-value', need: 'PORTFOLIO|WORTH|HAVE|HOWMUCH', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL TIME ALL', time: isNow, rank: -1,
    read: () => 'your whole account’s value now',
    run(q, book) {
      const a = needHome(book);
      const v = book.snap.accountValue ?? a.total;
      return {
        headline: `Your account is worth ${money(v)}.`,
        values: [usd('Account value', v)],
        steps: [book.snap.accountValue != null ? `Robinhood shows ${money(v)} on your home page` : 'Holdings plus cash', `Holdings ${money(a.invested)} + cash ${money(a.cash)} = ${money(a.total)}`],
      };
    },
  },
  {
    id: 'invested-value', need: 'HOLDINGS|INVESTED WORTH|HOWMUCH|HAVE', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL HOLDINGS INVESTED TIME ALL NOT CASH IF', time: isNow,
    if: (q) => q.has('NOT') === q.has('CASH') && (!q.has('IF') || q.has('NOT')),
    read: () => 'what your holdings are worth now, without cash',
    run(q, book) {
      const a = needHome(book);
      const cost = q.has('INVESTED') && book.returns?.rows.length === a.positions.length ? book.returns.cost : null;
      return {
        headline: `Your holdings are worth ${money(a.invested)}${cost != null ? `. You paid ${money(cost)} for them` : ''}.`,
        values: [usd('Holdings value', a.invested), ...(cost != null ? [usd('Paid', cost)] : [])],
        steps: [`${plural(a.positions.length, 'holding')} added up: ${money(a.invested)}`, `Not counted: ${money(a.cash)} in cash`],
      };
    },
  },
  {
    id: 'cash', need: 'CASH', may: 'HOWMUCH HAVE PCT PORTFOLIO TOTAL WORTH HOLDINGS TIME ALL', time: isNow, rank: 1,
    read: () => 'your cash (Robinhood’s buying power)',
    run(q, book) {
      const a = needHome(book);
      if (book.snap.buyingPower == null) throw new Decline('missing', 'I couldn’t find your buying power on the home page.', { need: { home: true } });
      const share = (a.cash / a.total) * 100;
      return {
        headline: `You have ${money(book.snap.buyingPower)} in cash, ${pct(share)} of your portfolio.`,
        values: [usd('Cash', book.snap.buyingPower), per('Cash share of portfolio', share)],
        steps: [`Buying power on your Robinhood home page: ${money(book.snap.buyingPower)}`, shareStep('', a.cash, a.total)],
      };
    },
  },
  { id: 'holding', need: 'SYM', may: HOLD, time: isNow, read: (q) => `your ${q.syms[0].symbol} holding now`, run: holdingCard,
    if: (q) => q.has('HOWMUCH', 'HOWMANY', 'SHARES', 'WORTH', 'PRICE', 'HAVE', 'PCT') },
  { id: 'holdings-sum', need: 'SYM', may: `${HOLD} MORE LESS THAN DIFF WHICH BIGGEST SMALLEST OVER UNDER LIST`, syms: [2, 12], time: isNow, read: (q) => `${joinAnd(q.syms.map((s) => s.symbol))} now`, run: holdingsSum,
    if: (q) => !q.has('PRICE') && (!q.has('SHARES', 'HOWMANY') || q.has('WORTH')) },
  { id: 'group', need: 'GROUP', may: `${HOLD} CASH THAN DIFF LIST MIX`, groups: [1, 3], time: isNow, read: (q) => `${joinAnd(q.groups)} in your portfolio now`, run: groupCard,
    if: (q) => !q.has('HOWMANY', 'PRICE') && q.has('HOWMUCH', 'WORTH', 'PCT', 'THAN', 'DIFF', 'MIX', 'HAVE') && !(q.groups.length === 1 && q.has('THAN', 'DIFF') && !q.has('CASH')) },
  { id: 'ranked', need: 'BIGGEST|SMALLEST', may: 'HOLDINGS GROUP NUM WHICH HAVE PCT PORTFOLIO WORTH HOWMUCH LIST COMPANY TOTAL TIME', groups: [0, 1], nums: [0, 1], time: isNow, read: (q) => `${q.has('SMALLEST') ? 'smallest' : 'largest'} holdings by value now`, run: ranked,
    if: (q) => !(q.has('BIGGEST') && q.has('SMALLEST')) && q.has('HOLDINGS', 'GROUP', 'HAVE', 'WHICH', 'COMPANY', 'NUM') && (!q.nums[0] || (q.nums[0].unit === 'plain' && q.nums[0].v <= 50)) },
  {
    id: 'count', need: 'HOWMANY HOLDINGS|GROUP|COMPANY', may: 'HAVE PORTFOLIO TOTAL TIME', groups: [0, 1], time: isNow, read: () => 'how many holdings you have',
    run(q, book) {
      const a = needHome(book);
      const n = Object.fromEntries(a.groups.map((g) => [g.name, g.count]));
      const parts = ['Stocks', 'ETFs', 'Crypto'].filter((g) => n[g]).map((g) => `${n[g]} ${groupWord(g)}`);
      const g = q.groups[0];
      const list = g ? a.positions.filter((p) => p.kind === { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' }[g]) : a.positions;
      return { headline: g ? `You hold ${list.length} ${groupWord(g)}${g === 'Stocks' && n.ETFs ? `, plus ${n.ETFs} ETFs` : ''}.` : `You hold ${plural(a.positions.length, 'position')}: ${joinAnd(parts)}.`, values: [num('Holdings', list.length)], steps: [list.map((p) => p.symbol).join(', ')] };
    },
  },
  {
    id: 'list', need: 'HOLDINGS|HAVE|GROUP', may: 'LIST ALL PORTFOLIO WORTH PCT WHICH TOTAL TIME HAVE HOLDINGS', groups: [0, 1], time: isNow, rank: -2, read: () => 'a list of your holdings',
    if: (q) => q.has('LIST', 'WHICH', 'HOLDINGS', 'GROUP') || q.tags === 'HAVE',
    run(q, book) {
      const a = needHome(book);
      const g = q.groups[0];
      const list = g ? a.positions.filter((p) => p.kind === { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' }[g]) : a.positions;
      if (!list.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [num('Holdings', 0)], steps: [] };
      return {
        headline: `${plural(list.length, 'holding')}${g ? ` in ${g}` : ''}, worth ${money(list.reduce((n, p) => n + p.value, 0))}: ${list.map((p) => `${p.symbol} ${money(p.value)} (${pct(p.pct)})`).join(', ')}.`,
        values: list.map((p) => usd(`${p.symbol} value`, p.value)), steps: list.map(line),
      };
    },
  },
  {
    id: 'mix', need: 'MIX|PCT|LIST', may: 'PORTFOLIO HOLDINGS HAVE INVESTED MIX PCT GROUP CASH LIST TIME TOTAL', groups: [0, 3], time: isNow, rank: -1, read: () => 'your portfolio split into ETFs, stocks, crypto and cash',
    if: (q) => q.has('MIX') || (q.has('PORTFOLIO', 'HOLDINGS') && !q.groups.length && !q.has('CASH')),
    run(q, book) {
      const a = needHome(book);
      return { headline: `${joinAnd(a.groups.map((g) => `${g.name} ${pct(g.pct)}`))}.`, values: a.groups.flatMap((g) => [per(`${g.name} share of portfolio`, g.pct), usd(`${g.name} value`, g.value)]), steps: a.groups.map((g) => `${g.name}: ${money(g.value)} ÷ ${money(a.total)} = ${pct(g.pct, 2)}`) };
    },
  },
  {
    id: 'concentration', need: 'SPREAD', may: 'PORTFOLIO HOLDINGS PCT BIGGEST NUM HAVE TIME HOWMUCH TOTAL WHICH ALL', nums: [0, 1], time: isNow, rank: 1, read: () => 'how concentrated your portfolio is',
    if: (q) => !/\brisk/i.test(q.text) && (!q.nums[0] || (q.nums[0].unit === 'plain' && q.has('BIGGEST') && q.nums[0].v <= 50)),
    run(q, book) {
      const a = needHome(book);
      const c = conclusions({ snap: book.snap, analysis: a });
      const n = Math.min(q.nums[0]?.v ?? 2, a.positions.length);
      const top = a.positions.slice(0, n);
      const sum = top.reduce((s, p) => s + p.pct, 0);
      const word = { concentrated: 'It’s concentrated', moderate: 'It’s moderately concentrated', spread: 'It’s fairly spread out' }[c.concentration.verdict];
      return {
        headline: `${word}: ${a.largest.symbol} is ${pct(a.largest.pct)} of your portfolio, and your top ${n} (${joinAnd(top.map((p) => p.symbol))}) are ${pct(sum)}.`,
        values: [per(`Top ${n}`, sum), per('Largest', a.largest.pct)],
        steps: [...top.map((p) => shareStep(p.symbol, p.value, a.total)), 'Folioglass calls it concentrated when one holding is 25% or more, or the top two are 50% or more; the same rule as on Snapshot'],
      };
    },
  },
  {
    id: 'over-share', need: 'OVER|UNDER NUM', may: 'WHICH HOLDINGS GROUP HAVE PCT PORTFOLIO LIST WORTH HOWMANY TIME ALL', groups: [0, 1], time: isNow, read: (q) => `holdings ${q.has('OVER') ? 'over' : 'under'} that size`,
    if: (q) => ['pct', 'usd'].includes(q.nums[0].unit) && q.has('WHICH', 'HOLDINGS', 'GROUP', 'HOWMANY') && !q.groups.some((g) => g !== 'Stocks'),
    run(q, book) {
      const a = needHome(book);
      const { v, unit } = q.nums[0];
      const of = (p) => (unit === 'pct' ? p.pct : p.value);
      const list = a.positions.filter((p) => (q.has('OVER') ? of(p) > v : of(p) < v));
      const limit = unit === 'pct' ? `${v}% of your portfolio` : money(v);
      return { headline: `${list.length ? joinAnd(list.map((p) => `${p.symbol} (${unit === 'pct' ? pct(p.pct) : money(p.value)})`)) : 'None of your holdings'} ${list.length === 1 || !list.length ? 'is' : 'are'} ${q.has('OVER') ? 'over' : 'under'} ${limit}.`, values: [num('Holdings', list.length), ...list.map((p) => (unit === 'pct' ? per(p.symbol, p.pct) : usd(p.symbol, p.value)))], steps: list.map((p) => shareStep(p.symbol, p.value, a.total)) };
    },
  },
];
