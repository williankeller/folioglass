// What a flag can lead to: "Look into it" (facts and things to consider,
// written by code; the model only rewords them, checked like the Summary) and
// "Dismiss for 7 days" (it comes back early if it clearly gets worse).
//
// The considerations are things to check or weigh, never trade instructions:
// Folioglass isn't a financial advisor and never tells the user to buy or sell.

import { fmtMoney, fmtPct } from './portfolio.js';
import { overlapFor } from './etfs.js';

const DAY = 86400e3;
export const DISMISS_DAYS = 7;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))}`;
const dayLabel = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

// ---- Dismissing --------------------------------------------------------------------

/** What to store when a flag is dismissed. Event flags (dates) have no "worse". */
export function dismissRecord(flag, now = Date.now()) {
  return { until: now + DISMISS_DAYS * DAY, measure: flag.kind === 'event' ? null : flag.measure ?? null };
}

/** A dismissed flag stays hidden until it expires, unless its measure grew by more than 20%. */
export function isDismissed(flag, dismissed = {}, now = Date.now()) {
  const rec = dismissed[flag.id];
  if (!rec || now >= rec.until) return false;
  if (rec.measure != null && flag.measure != null && flag.measure > rec.measure * 1.2 + 0.5) return false;
  return true;
}

/** Drops expired records so storage doesn't grow. */
export function pruneDismissed(dismissed = {}, now = Date.now()) {
  return Object.fromEntries(Object.entries(dismissed).filter(([, r]) => now < r.until));
}

// ---- Look into it --------------------------------------------------------------------

/**
 * Facts (with exact numbers) and things to consider for one flag.
 * ctx: { analysis, detail (holding_detail result, for flags about a holding), plan, now }.
 * Returns { facts: [sentence], considerations: [sentence], nextStep, headlines: [{source, age, headline}] }.
 */
export function lookFacts(flag, ctx = {}) {
  const { analysis, detail = null, plan = null, now = Date.now() } = ctx;
  const facts = [];
  const consider = [];
  let nextStep = null;
  const sym = flag.symbol;
  const p = sym ? analysis?.positions.find((x) => x.symbol === sym) : null;

  if (sym) {
    if (p) facts.push(`${sym} is ${fmtPct(p.pct)} of your portfolio, worth ${fmtMoney(p.value)}.`);
    if (p?.changePct != null) facts.push(`${sym} moved ${fmtPct(p.changePct, true)} today.`);
    const pos = detail?.position;
    if (pos?.total_return) {
      facts.push(`Your total return on ${sym} is ${signed(pos.total_return.amount)} (${fmtPct(pos.total_return.pct, true)}), at an average cost of ${fmtMoney(pos.average_cost)}.`);
    }
    const st = detail?.key_stats ?? {};
    if (st.low52 != null && st.high52 != null && p?.price != null) {
      facts.push(`${sym} trades at ${fmtMoney(p.price)}; its 52-week range is ${fmtMoney(st.low52)} to ${fmtMoney(st.high52)}.`);
    }
    const income = detail?.income_received?.this_year;
    if (income > 0) facts.push(`${sym} paid you ${fmtMoney(income)} in dividends and lending this year.`);
    const e = detail?.next_earnings;
    const eDate = e ? new Date(`${e.date}T12:00`).getTime() : null;
    if (eDate) facts.push(`Next earnings: ${dayLabel(eDate)}${e.timing ? `, ${e.timing.toLowerCase()}` : ''}.`);

    // Things to consider, by what the flag is about.
    if (flag.id.startsWith('concentration:') && p) {
      consider.push(`At ${fmtPct(p.pct)} of your portfolio, a 10% move in ${sym} moves your whole account about ${fmtPct(p.pct / 10)}.`);
      consider.push('One way to lower that without selling is to put new money into other holdings.');
      nextStep = `Check how much of your portfolio you're comfortable having in one holding, and whether ${sym} is still there for the reason you bought it.`;
    }
    if (flag.id.startsWith('drop:')) {
      consider.push('A single-day drop is worth checking against the headlines before reacting: the price alone doesn’t say whether something changed in the business.');
      nextStep = detail?.news?.length
        ? `Read the headlines below and check whether the drop came with news about ${sym} itself or the whole market.`
        : `Check whether the drop came with news about ${sym} itself or moved with the whole market (no headlines were on its Robinhood page).`;
    }
    if (flag.id.startsWith('cost:') && pos?.total_return) {
      consider.push(`What you paid doesn’t change what ${sym} is worth now; the useful question is whether the reason you bought it still holds.`);
      nextStep = `Write down why you bought ${sym} and check whether that still holds today.`;
    }
    if (eDate && eDate - now <= 14 * DAY && eDate >= now - DAY) {
      consider.push('Results often move the price, so a decision made right before earnings carries extra uncertainty.');
      if (flag.id.startsWith('earnings:')) nextStep = `Mark ${dayLabel(eDate)} and decide whether you want to act before or after the results.`;
    }
    if (st.low52 != null && st.high52 != null && p?.price != null && st.high52 > st.low52) {
      const where = (p.price - st.low52) / (st.high52 - st.low52);
      if (where <= 0.1) consider.push(`${sym} is near the bottom of its 52-week range.`);
      if (where >= 0.9) consider.push(`${sym} is near the top of its 52-week range.`);
    }
  } else if (flag.id.startsWith('target:')) {
    const r = plan?.rows.find((x) => x.group === flag.group);
    if (r) {
      facts.push(`${r.group} is ${fmtPct(r.current)} of your portfolio now, against your ${fmtPct(r.target, false, 0)} target.`);
      facts.push(`Getting back to target would take about ${fmtMoney(Math.abs(r.dollars))} ${r.dollars > 0 ? 'more' : 'less'} in ${r.group}.`);
      consider.push(r.dollars > 0
        ? `Sending new deposits to ${r.group} closes the gap over time without selling anything.`
        : `Putting new money into the other groups closes the gap without selling; selling is faster but can mean taxes on gains.`);
      nextStep = 'Decide whether to close the gap with new money over time or all at once.';
    }
  } else if (flag.id.startsWith('group-drop:')) {
    const g = analysis?.groups.find((x) => x.name === flag.group);
    if (g) facts.push(`Your ${g.name} are ${fmtPct(g.pct)} of the portfolio and moved ${fmtPct(g.changePct, true)} together today.`);
    consider.push('When a whole group falls together, the cause is usually market-wide rather than about one company.');
    nextStep = 'Compare with how the broad market did today before reading much into it.';
  } else if (flag.id === 'crypto-share') {
    const g = analysis?.groups.find((x) => x.name === 'Crypto');
    if (g) {
      facts.push(`Crypto is ${fmtPct(g.pct)} of your portfolio.`);
      consider.push(`Crypto can swing far more than stocks: a 30% fall would cost your whole portfolio about ${fmtPct(g.pct * 0.3)}.`);
    }
    nextStep = 'Check that you’d be comfortable with a swing that size.';
  } else if (flag.id === 'top-two') {
    facts.push(`${flag.symbols.join(' and ')} together are ${fmtPct(flag.measure)} of your portfolio.`);
    consider.push('If the two tend to move together (similar businesses, or one fund holding the other’s shares), the concentration is larger than it looks.');
    nextStep = `Check how much ${flag.symbols.join(' and ')} overlap.`;
  } else if (flag.id === 'tiny-positions') {
    const tiny = (flag.symbols ?? []).map((s) => analysis?.positions.find((p) => p.symbol === s)).filter(Boolean);
    const pct = tiny.reduce((n, p) => n + p.pct, 0);
    const value = tiny.reduce((n, p) => n + p.value, 0);
    facts.push(`${tiny.length} holdings are under 1% of your portfolio each: ${tiny.map((p) => p.symbol).join(', ')}.`);
    facts.push(`Together they are ${fmtPct(pct)} of the portfolio, worth ${fmtMoney(value)}.`);
    consider.push(`Even all together they move your total about as much as one ${fmtPct(pct)} holding, so none of them changes much on its own.`);
    consider.push('Each is still a line to follow: its news, earnings and dividends, for little effect on the total.');
    consider.push('Selling to tidy up can mean taxes on gains (or a loss you could use); the tax center on Robinhood shows each one’s cost.');
    // Look-through: for tiny holdings your funds already hold, say how much (code, not opinion).
    const lt = ctx.lookThrough;
    const covered = tiny.map((p) => ({ p, o: overlapFor(p.symbol, lt) })).filter((x) => x.o);
    for (const { p, o } of covered.slice(0, 4)) {
      facts.push(`${p.symbol}: you hold ${fmtMoney(o.direct)} directly and about ${fmtMoney(o.viaFunds)} more through ${o.via.map((v) => v.fund).join(' and ')}.`);
    }
    if (covered.some((x) => x.o.fundsDwarfDirect)) {
      consider.push(`For ${covered.filter((x) => x.o.fundsDwarfDirect).map((x) => x.p.symbol).join(', ')}, your funds already give you more of the company than the direct position does, so the direct shares add little.`);
    }
    consider.push('A small fund that holds the same companies as your bigger funds adds overlap, not diversification.');
    nextStep = 'For each, decide whether it’s a deliberate small bet or a leftover: keep the bets, and consider folding the leftovers into holdings you follow anyway.';
  } else if (flag.id === 'low-cash') {
    const cashPct = analysis && analysis.total > 0 ? (analysis.cash / analysis.total) * 100 : null;
    if (cashPct != null) facts.push(`Cash (buying power) is ${fmtPct(cashPct)} of the account.`);
    consider.push('With almost no cash, any buy needs a deposit first; some people keep a small buffer for opportunities or emergencies.');
  } else if (flag.id === 'dividends-pending') {
    facts.push(flag.title + '.');
  }
  return {
    facts,
    considerations: consider,
    nextStep,
    headlines: (detail?.news ?? []).slice(0, 3),
  };
}

/** A short draft from the facts and considerations (passes the number check by construction). */
export function lookDraft(look) {
  return [...look.considerations, look.nextStep ? `Next step: ${look.nextStep}` : null].filter(Boolean).join(' ');
}

/** The question "Ask about it" starts with. ai: whether a model is ready to discuss it. */
export function askQuestion(flag, { ai = true } = {}) {
  if (!ai) {
    // AI off: the number behind the flag, which the calculator can work out.
    const s = flag.symbol;
    if (s && flag.id.startsWith('earnings:')) return `When does ${s} report earnings?`;
    if (s && flag.id.startsWith('cost:')) return `How much am I down on ${s} since I bought it?`;
    if (s && flag.id.startsWith('drop:')) return `How much am I down on ${s} today?`;
    if (s) return `How big is ${s} in my portfolio?`;
    if (flag.id.startsWith('target:')) return 'How far off my targets am I?';
    if (flag.id.startsWith('group-drop:')) return flag.group === 'Crypto' ? 'How is my crypto doing today?' : `How are my ${flag.group === 'ETFs' ? 'ETFs' : 'stocks'} doing today?`;
    if (flag.id === 'crypto-share') return 'How much crypto do I have?';
    if (flag.id === 'low-cash') return 'How much cash do I have?';
    if (flag.id === 'tiny-positions') return 'Which holdings are under 1%?';
    return 'How spread out is my portfolio?';
  }
  if (flag.symbol) {
    if (flag.id.startsWith('earnings:')) return `${flag.symbol} reports earnings soon. What should I know before then?`;
    if (flag.id.startsWith('cost:')) return `${flag.symbol} is below what I paid. What should I consider?`;
    if (flag.id.startsWith('drop:')) return `Why did ${flag.symbol} drop today?`;
    return `What should I consider about ${flag.symbol} being such a large part of my portfolio?`;
  }
  if (flag.id.startsWith('target:')) return `My ${flag.group} allocation is off my target. What are my options?`;
  return `${flag.title}. What should I consider?`;
}
