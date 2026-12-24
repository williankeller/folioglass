// The home page as text for the Ask model: Folioglass's numbers, not the page's
// own scrambled text. The model's window is small, so this fits a budget by
// dropping the least useful detail first (small holdings are summarised, long
// lists shortened); totals, targets, returns and income are always kept.
// Pure functions, no browser APIs.

import { fmtMoney, fmtPct } from './portfolio.js';
import { WINDOWS, pickBaseline, compare } from './history.js';
import { moveFacts } from './moves.js';
import { lookThrough } from './etfs.js';
import { dividendCalendar, yieldOnCost } from './dividends.js';
import { returnsSummary } from './positions.js';

/** How much of one page the model reads (research.js): about 1,560 of its 4,096 tokens. */
export const PAGE_CHARS = 5000;

const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const date = (t) => new Date(t).toLocaleDateString();

/** How many of each list to show. */
const ALL = {
  holdings: Infinity, small: true, returns: Infinity, facts: Infinity, headlines: Infinity,
  compared: 3, missing: true, lookThrough: 10, yields: 8, payouts: 8, earnings: Infinity,
};
/** What to give up, in order, until the text fits. */
const CUTS = [
  { lookThrough: 5, yields: 4 },
  { small: false },
  { headlines: 600, payouts: 4, missing: false },
  { holdings: 20, returns: 12, compared: 2 },
  { lookThrough: 0, yields: 0, earnings: 8 },
  { holdings: 15, returns: 8, compared: 1 },
  { headlines: 0, facts: 4, payouts: 2 },
  { holdings: 10, returns: 5, earnings: 5 },
  { facts: 2, payouts: 0 },
  { holdings: 6, returns: 3, facts: 1, compared: 0, earnings: 3 },
];

/**
 * snap, analysis: the current read. conclusions: conclusions.js. records: saved
 * snapshots, oldest first. details: the Returns & income read, or null.
 * plan: targetPlan() or null. headlines: { since, today } text read from the
 * holdings' pages.
 */
export function homeText({ snap, analysis, conclusions = null, records = [], details = null, plan = null, headlines = {} }, maxChars = PAGE_CHARS) {
  const latest = records.at(-1);
  const data = {
    snap, analysis, conclusions, details, plan, headlines,
    compared: Object.entries(WINDOWS).map(([, w]) => {
      const base = latest && pickBaseline(records, latest.readAt, w.ms);
      return { label: w.label.toLowerCase(), change: base ? compare(base.record, latest, records) : null };
    }),
    moves: ['today', 'since'].map((mode) => moveFacts(snap, records, { mode, now: snap.readAt })).filter(Boolean),
    look: lookThrough(analysis),
    returns: details ? returnsSummary(details.holdings) : null,
    calendar: details ? dividendCalendar(details.holdings, details.income?.pending ?? [], snap.readAt) : null,
    yields: details ? yieldOnCost(details.holdings, Object.fromEntries(snap.positions.map((p) => [p.symbol, p.price])), snap.readAt) : [],
  };
  let show = ALL;
  let text = write(data, show);
  for (const cut of CUTS) {
    if (text.length <= maxChars) break;
    show = { ...show, ...cut };
    text = write(data, show);
  }
  return text;
}

/** The text at one level of detail. What must survive any later clipping comes first. */
function write({ snap: s, analysis: a, conclusions, details, plan, headlines, compared, moves, look, returns, calendar, yields }, show) {
  const lines = [
    ...(conclusions ? ['Conclusions (already decided by Folioglass’s code, the same ones Snapshot shows; build on them, never contradict them):', ...conclusions.sentences.map((x) => `- ${x}`), ''] : []),
    `Account value: ${fmtMoney(s.accountValue)}`,
    s.today ? `Today: ${fmtMoney(s.today.amount)} (${fmtPct(s.today.pct, true)})` : null,
    `Cash (buying power): ${fmtMoney(s.buyingPower)}`,
  ];
  if (a) {
    lines.push(`Allocation: ${a.groups.map((g) => `${g.name} ${fmtPct(g.pct)}${g.changePct != null && g.name !== 'Cash' ? ` (today ${fmtPct(g.changePct, true)})` : ''}`).join(', ')}`);
    lines.push(`Largest position: ${a.largest.symbol} ${fmtPct(a.largest.pct)}${a.topTwo ? `; top two (${a.topTwo.symbols.join(' + ')}): ${fmtPct(a.topTwo.pct)}` : ''}`);
  }
  if (plan) lines.push(`Target allocation: ${plan.rows.map((x) => `${x.group} ${fmtPct(x.current)} now vs target ${fmtPct(x.target, false, 0)} (${x.dollars >= 0 ? '+' : '−'}${fmtMoney(Math.abs(x.dollars))} to get there)`).join('; ')}.`);

  // Returns, income and upcoming events, if they were read (Snapshot > Returns & income).
  if (returns?.rows.length) {
    lines.push(`Returns (read ${when(details.readAt)}): total ${fmtMoney(returns.totalReturn)} (${fmtPct(returns.totalReturnPct, true)}) on ${fmtMoney(returns.cost)} paid.`);
  }
  if (details?.income) {
    const i = details.income;
    lines.push(`Income: dividends ${fmtMoney(i.dividendsThisMonth)} this month, ${fmtMoney(i.dividendsThisYear)} this year; stock lending ${fmtMoney(i.lendingThisYear ?? 0)} this year; pending dividends: ${i.pending.length ? i.pending.map((p) => `${p.name} ${fmtMoney(p.amount)} on ${date(p.date)}`).join(', ') : 'none'}.`);
  }
  if (calendar?.entries.length) {
    const next = calendar.entries.slice(0, show.payouts);
    lines.push(`Dividends expected in the next 90 days: ${fmtMoney(calendar.total)} (${fmtMoney(calendar.confirmed)} confirmed, ${fmtMoney(calendar.estimated)} estimated)${next.length ? `: ${next.map((e) => `${date(e.date)} ${e.symbol ?? e.name} ${fmtMoney(e.amount)} (${e.status})`).join('; ')}` : ''}.`);
  }

  if (a) {
    // Small holdings go first, but they are still named and counted.
    const shown = a.positions.filter((p, i) => i < show.holdings && (show.small || p.pct >= 1));
    const rest = a.positions.filter((p) => !shown.includes(p));
    lines.push('Holdings, largest first (percent of portfolio; shares; price; change today):');
    for (const p of shown) lines.push(`- ${p.symbol} (${p.kind}): ${fmtPct(p.pct)}; ${p.quantity}; ${fmtMoney(p.price)}; ${fmtPct(p.changePct, true)}`);
    if (rest.length) lines.push(`- ${rest.length} smaller, together ${fmtPct(rest.reduce((n, p) => n + p.pct, 0))} (${fmtMoney(rest.reduce((n, p) => n + p.value, 0))}): ${names(rest)}`);
  }
  if (returns?.rows.length) {
    // Best first. When shortened, the worst losses stay along with the best gains.
    const losses = Math.min(Math.floor(show.returns / 2), returns.rows.filter((r) => r.totalReturn < 0).length);
    const shown = returns.rows.filter((r, i, all) => i < show.returns - losses || i >= all.length - losses);
    const rest = returns.rows.filter((r) => !shown.includes(r));
    lines.push(`Return per holding since bought, best first: ${shown.map((x) => `${x.symbol} ${fmtMoney(x.totalReturn)} (${fmtPct(x.totalReturnPct, true)}), average cost ${fmtMoney(x.averageCost)}`).join('; ')}${rest.length ? `; ${rest.length} others in between, together ${fmtMoney(rest.reduce((n, x) => n + x.totalReturn, 0))}` : ''}.`);
  }

  // What moved the money (dollar impact, market context, multi-day trend).
  const said = new Set(); // the trend is the same for both periods: say it once
  for (const f of moves) {
    const facts = f.facts.filter((x) => !said.has(x));
    for (const x of facts) said.add(x);
    lines.push(`What moved the money ${f.period}:`, ...facts.slice(0, show.facts).map((x) => `- ${x}`));
    const heads = String(headlines[f.mode] ?? '').slice(0, show.headlines);
    if (heads) lines.push('Headlines read from those holdings’ Robinhood pages (page text; possibly related, not proof of cause):', heads);
  }
  // Changes against saved snapshots, so "what changed this week?" has an answer.
  for (const { label, change: c } of compared) {
    if (!c) {
      if (show.missing) lines.push(`Compared with ${label} ago: no saved snapshot that old yet.`);
      continue;
    }
    const top = c.holdings.slice(0, show.compared).map((h) => `${h.symbol} ${fmtMoney(h.valueChange)} (${h.status}${h.priceChangePct != null ? `, price ${fmtPct(h.priceChangePct, true)}` : ''})`).join('; ');
    lines.push(`Since ${when(c.from)} (${label}): holdings + cash ${fmtMoney(c.change)} (${fmtPct(c.changePct, true, 2)}); from price moves ${fmtMoney(c.priceEffect)}, from buys and sells ${fmtMoney(c.shareEffect)}, from cash ${fmtMoney(c.cashChange)}.${top ? ` Biggest: ${top}.` : ''}`);
  }

  const events = Object.entries(details?.holdings ?? {}).filter(([, d]) => d.earnings?.date).sort(([, x], [, y]) => x.earnings.date - y.earnings.date);
  if (events.length) lines.push(`Next earnings dates: ${events.slice(0, show.earnings).map(([sym, d]) => `${sym} ${date(d.earnings.date)}${d.earnings.timing ? ` (${d.earnings.timing})` : ''}`).join(', ')}.`);
  if (yields.length && show.yields) lines.push(`Yield on cost: ${yields.slice(0, show.yields).map((r) => `${r.symbol} ${fmtPct(r.onCost ?? r.trailingOnCost)} on cost${r.yieldNow != null ? ` (${fmtPct(r.yieldNow)} now)` : ''}`).join('; ')}.`);
  // Look-through: companies held directly and through funds (approximate fund weights).
  if (look?.funds.length && show.lookThrough) {
    lines.push(`Look-through via ${look.funds.join(', ')} (fund weights approximate, ${look.asOf}): ${look.rows.filter((r) => r.viaFunds > 0).slice(0, show.lookThrough).map((r) => `${r.symbol} ${fmtPct(r.pct)} (${fmtMoney(r.direct)} direct + ${fmtMoney(r.viaFunds)} via funds)`).join('; ')}.`);
  }
  return lines.filter((x) => x != null).join('\n');
}

const names = (ps) => `${ps.slice(0, 25).map((p) => p.symbol).join(', ')}${ps.length > 25 ? '…' : ''}`;
