// Ask's calculations that give one row for each: dividends by quarter, every
// payment of one holding, the average cost of every holding, whose report comes
// first, a company inside several funds. Pure functions; see calculator.js.

import { KNOWN_ETFS } from './portfolio.js';
import { ETF_HOLDINGS, HOLDINGS_AS_OF } from './etfs.js';
import { calendar } from './calc-time.js';
import { money, pct, qty, joinAnd, plural, usd, per, num, date, day, DAY_MS, Decline, needActivity, needDetails, needAllReturns, needHome, heldOrSay } from './calc-kit.js';
import { FLOWS, KIND, cap, itemLine, list, newest, onRecord, past, paysMe, periodNotes, periodOf, historySource, onAll, sum } from './calc-ledger.js';
import { dividendsOf } from './calc-flows.js';

// ---- By quarter ---------------------------------------------------------------------------

const TAGS = [['DEPOSIT', 'deposit'], ['WITHDRAW', 'withdrawal'], ['INTEREST', 'interest'], ['LENDING', 'lending'], ['DIVIDEND', 'dividend']];
const kindsIn = (q) => TAGS.filter(([t]) => q.has(t)).map(([, k]) => k);
const quarterName = (t) => `Q${Math.floor(new Date(t).getMonth() / 3) + 1} ${new Date(t).getFullYear()}`;

function byQuarter(q, book) {
  const [kind = 'income'] = kindsIn(q);
  const what = kind === 'income' ? 'income' : FLOWS[kind].what;
  const sym = q.syms[0]?.symbol ?? null;
  const time = periodOf(q, book);
  const items = (sym ? dividendsOf(sym, book, time) : onRecord(book, time, `your ${what} ${time.when}`).filter((a) => (kind === 'income' ? ['dividend', 'interest', 'lending'].includes(a.kind) : a.kind === kind))).sort(newest);
  const end = Math.min(time.to, book.now);
  const rows = [];
  for (let [from, to] = calendar(time.from, 'quarter'); from <= end; [from, to] = calendar(to + 1, 'quarter')) {
    const mine = items.filter((a) => a.date >= from && a.date <= to);
    rows.push({ name: quarterName(from), total: sum(mine), cut: to > book.now ? 'so far' : from < time.from - DAY_MS || to > end + DAY_MS ? 'part of it' : null });
  }
  const total = sum(items);
  return {
    headline: `${cap(what)}${sym ? ` from ${sym}` : ''} by quarter ${time.when}: ${rows.map((r) => `${r.name}${r.cut ? ` (${r.cut})` : ''} ${money(r.total)}`).join(', ')}. That’s ${money(total)} in all.`,
    values: [...rows.map((r) => usd(r.name, r.total)), usd('In all', total)], steps: list(items, itemLine(kind === 'income' ? 'dividend' : kind)), notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed,
  };
}

// ---- Every payment of one holding -----------------------------------------------------------

function dividendHistory(q, book) {
  const { symbol } = q.syms[0];
  needDetails(book, 'your dividends');
  needActivity(book, null, `${symbol}’s dividends`);
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = dividendsOf(symbol, book, time).sort(newest);
  if (!items.length) return { headline: `${symbol} paid you no dividends ${time.when}.`, values: [usd('Dividends', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const total = sum(items);
  return { headline: `${symbol} has paid you ${plural(items.length, 'dividend')} ${time.when}, ${money(total)} in all: ${list(items, (i) => `${day(i.date)} ${money(i.amount)}`, 12).join('; ')}.`, values: [usd('Dividends', total), num('Payments', items.length), ...items.slice(0, 12).map((i) => usd(day(i.date), i.amount))], steps: items.map((i) => `${day(i.date)} ${money(i.amount)}`), notes: periodNotes(book, time), source: historySource(book) };
}

// ---- The average cost of every holding --------------------------------------------------------

function averageCosts(q, book) {
  const { positions } = needHome(book);
  needAllReturns(book);
  const group = q.groups[0];
  const rows = positions.filter((p) => !group || p.kind === KIND[group]).map((p) => ({ symbol: p.symbol, r: book.returnOf(p.symbol) }));
  const known = rows.filter((x) => x.r?.averageCost != null);
  if (!known.length) throw new Decline('missing', 'I haven’t read what you paid for your holdings yet.', { need: { details: true } });
  const left = rows.filter((x) => x.r?.averageCost == null).map((x) => x.symbol);
  return { headline: `Your average cost for each: ${joinAnd(known.map((x) => `${x.symbol} ${money(x.r.averageCost)}`))}.${left.length ? ` I couldn’t read it for ${joinAnd(left)}.` : ''}`, values: known.map((x) => usd(`${x.symbol} average cost`, x.r.averageCost)), steps: known.map((x) => `${x.symbol}: ${money(x.r.cost)} ÷ ${qty(x.r.shares)} = ${money(x.r.averageCost)}`), source: `Your Robinhood pages, read ${day(book.details.readAt)}` };
}

// ---- Whose report comes first ------------------------------------------------------------------

function reportOrder(q, book) {
  needHome(book);
  needDetails(book, 'earnings dates');
  const rows = q.syms.map((s) => {
    const p = heldOrSay(book, s);
    if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I haven’t read its earnings date.`);
    const e = book.holdings[s.symbol]?.earnings;
    if (p.kind !== 'stock' || !e || e.date < calendar(book.now, 'day')[0]) throw new Decline('not-in-data', `I don’t have an upcoming earnings date for ${s.symbol}.`);
    return { symbol: s.symbol, at: e.date };
  });
  const [first, ...rest] = [...rows].sort((a, b) => a.at - b.at);
  const same = rest.every((r) => r.at === first.at);
  const said = q.has('BEFOREAFTER') && rows.length === 2 && !same ? `${rows[0].at < rows[1].at ? 'Before' : 'After'}: ` : '';
  return { headline: same ? `${joinAnd(rows.map((r) => r.symbol))} are all expected to report on ${day(first.at)}.` : `${said}${first.symbol} is expected to report first, on ${day(first.at)}, then ${joinAnd(rest.map((r) => `${r.symbol} on ${day(r.at)}`))}.`, values: rows.map((r) => date(`${r.symbol} earnings`, r.at)), steps: [], source: `Your Robinhood pages, read ${day(book.details.readAt)}` };
}

// ---- One company in several funds ----------------------------------------------------------------

const fundsAnd = (q) => { const f = q.syms.filter((s) => KNOWN_ETFS.has(s.symbol)); const c = q.syms.filter((s) => !KNOWN_ETFS.has(s.symbol)); return f.length > 1 && c.length === 1 ? { funds: f, company: c[0] } : null; };
function inFunds(q, book) {
  const { funds, company } = fundsAnd(q);
  const rows = funds.map((f) => {
    const all = ETF_HOLDINGS[f.symbol];
    if (!all) throw new Decline('not-in-data', `I don’t have the holdings of ${f.symbol}, so I can’t see what’s inside.`);
    return { fund: f.symbol, weight: all[company.symbol] ?? null, value: book.held(f.symbol)?.value ?? null };
  });
  const known = rows.filter((r) => r.weight != null).sort((a, b) => b.weight - a.weight);
  if (!known.length) throw new Decline('not-in-data', `${company.symbol} isn’t among the largest holdings I have for ${joinAnd(rows.map((r) => r.fund))}.`);
  const small = rows.filter((r) => r.weight == null).map((r) => r.fund);
  return { headline: `${company.symbol} is about ${joinAnd(known.map((r) => `${pct(r.weight)} of ${r.fund}${r.value ? ` (${money((r.value * r.weight) / 100)} of yours)` : ''}`))}${known.length > 1 ? `, so it’s a bigger part of ${known[0].fund}` : ''}, as of ${HOLDINGS_AS_OF}.${small.length ? ` It isn’t among the largest holdings I have for ${joinAnd(small)}.` : ''}`, values: known.flatMap((r) => [per(`${company.symbol} in ${r.fund}`, r.weight), ...(r.value ? [usd(`${company.symbol} through ${r.fund}`, (r.value * r.weight) / 100)] : [])]), steps: known.filter((r) => r.value).map((r) => `${money(r.value)} of ${r.fund} × ${qty(r.weight)}% = ${money((r.value * r.weight) / 100)}`), notes: ['Fund weights change every day; these are close, not exact.'] };
}

// ---- How fresh the numbers are -------------------------------------------------------------------

const clock = (t) => `${day(t)} at ${new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
function asOf(q, book) {
  if (!book.snap?.readAt && !book.details?.readAt) throw new Decline('missing', 'I haven’t read your Robinhood pages yet.', { need: { home: true } });
  const [home, more] = [book.snap?.readAt, book.details?.readAt];
  return { headline: `${home ? `I read your holdings, prices and cash from Robinhood on ${clock(home)}.` : ''}${more ? ` Your returns and History are from ${clock(more)}.` : ''}`.trim(), values: [...(home ? [date('Home page read', home)] : []), ...(more ? [date('Returns and History read', more)] : [])], steps: [], source: 'When I last opened each page' };
}

export const EACH = [
  { id: 'as-of', need: 'ASOF', read: () => 'when your numbers were read', run: asOf },
  { id: 'by-quarter', need: 'BYQUARTER DIVIDEND|INCOME|INTEREST|LENDING|DEPOSIT|WITHDRAW|RECEIVED', may: 'HOWMUCH TOTAL HAVE PORTFOLIO HOLDINGS TIME DIVIDEND INCOME RECEIVED SYM', uses: 'LIST', syms: [0, 1], time: past, rank: 6, read: (q, b) => `by quarter ${periodOf(q, b).when}`, run: byQuarter, if: (q) => kindsIn(q).length < 2 && paysMe(q) && (!q.syms.length || !q.has('DEPOSIT', 'WITHDRAW', 'INTEREST', 'LENDING')) },
  { id: 'dividend-history', need: 'DIVIDEND SYM LIST|TRADE|TRACK', may: 'HAVE RECEIVED HOLDINGS ALL TOTAL TIME', uses: 'LIST TRADE', time: past, rank: 3, read: (q) => `every dividend from ${q.syms[0].symbol}`, run: dividendHistory, if: (q) => paysMe(q) && q.tokens.filter((t) => t.tag === 'TRADE').every((t) => /^(?:history|activity|transactions?|transaction history)$/.test(t.low)) },
  { id: 'average-costs', need: 'AVGCOST HOLDINGS|LIST|GROUP|ALL|PORTFOLIO', may: 'HOLDINGS ALL HAVE COMPANY SHARES GROUP PORTFOLIO', uses: 'LIST AVGCOST', groups: [0, 1], rank: 4, read: () => 'the average cost of each holding', run: averageCosts, if: (q) => q.has('HOLDINGS', 'GROUP') || q.has('LIST') },
  { id: 'report-order', need: 'EARNINGS SYM SYM', may: 'EARNINGS COMPANY HAVE THAN', uses: 'WHEN BEFOREAFTER FIRST WHICH THAN EXPECTED', syms: [2, 5], rank: 5, read: (q) => `when ${joinAnd(q.syms.map((s) => s.symbol))} report`, run: reportOrder, if: (q) => !/\b(?:was|were|did|last|beat|missed)\b/.test(q.lower) },
  { id: 'in-funds', need: 'SYM SYM SYM', may: 'HOWMUCH HAVE THROUGH HOLDINGS WORTH', uses: 'PCT MORE THAN WHICH BIGGEST', syms: [3, 5], rank: 6, read: (q) => `how much ${fundsAnd(q).company.symbol} is in ${joinAnd(fundsAnd(q).funds.map((f) => f.symbol))}`, run: inFunds, if: (q) => !!fundsAnd(q) && !/\btogether|total|combined\b/.test(q.lower) && /\b(?:in|inside|of|within)\b (?:my |the |either |both )*[a-z.]+(?: or| and|,)/.test(q.lower) && (/\b(?:part|percent|percentage|share|weight|slice|piece)\b.*\bof\b/.test(q.lower) || /\bhow much\b.*\b(?:in|inside|within)\b/.test(q.lower) || /\b(?:bigger|larger|more)\b.*\b(?:in|inside|of)\b/.test(q.lower)) },
];
