// The conclusions code makes once per read, shared by Snapshot and Ask: was
// the move market-wide, is the portfolio concentrated, how much do tiny
// positions add up to, is there cash, are groups on target. Snapshot renders
// them; Ask gets them as settled facts; checkClaims() catches model sentences
// that contradict them (the number checker can't: it only sees numbers).

import { fmtMoney, fmtPct } from './portfolio.js';
import { contributions, marketContext, MARKET } from './moves.js';

/** Verdict thresholds, in one place so every surface says the same thing. */
export { MARKET }; // defined with the Summary's wording in moves.js, so both say the same
export const CONCENTRATION = { single: 25, topTwo: 50, moderate: 15 };

export function conclusions({ snap, analysis, plan = null }) {
  if (!snap || !analysis) return null;
  const out = {};

  // Market: today's move against a broad fund you hold (same numbers as the Summary).
  const today = contributions(snap, { mode: 'today' });
  const m = marketContext(snap, today);
  if (m) {
    const verdict = !m.sameWay ? 'not' : m.share >= MARKET.wide ? 'wide' : m.share >= MARKET.partly ? 'partly' : 'not';
    out.market = { verdict, fund: m.fund, fundPct: m.fundPct, share: m.share, sameWay: m.sameWay };
  }

  // Concentration.
  const largest = analysis.largest;
  const topTwo = analysis.topTwo;
  const verdict = largest.pct >= CONCENTRATION.single || (topTwo && topTwo.pct >= CONCENTRATION.topTwo) ? 'concentrated'
    : largest.pct >= CONCENTRATION.moderate ? 'moderate' : 'spread';
  out.concentration = { verdict, largest: { symbol: largest.symbol, pct: largest.pct }, topTwo };

  // Tiny positions (under 1% each).
  const tiny = analysis.positions.filter((p) => p.pct < 1);
  out.tiny = { count: tiny.length, pct: tiny.reduce((n, p) => n + p.pct, 0), value: tiny.reduce((n, p) => n + p.value, 0), symbols: tiny.map((p) => p.symbol) };

  // Cash.
  const cashPct = analysis.total > 0 ? (analysis.cash / analysis.total) * 100 : 0;
  out.cash = { verdict: cashPct < 1 ? 'none' : cashPct < 5 ? 'low' : 'some', pct: cashPct, value: analysis.cash };

  // Targets.
  out.targets = plan ? plan.rows.map((r) => ({ group: r.group, verdict: Math.abs(r.drift) < 2 ? 'on' : r.drift > 0 ? 'over' : 'under', drift: r.drift })) : null;

  out.sentences = conclusionSentences(out);
  return out;
}

export function conclusionSentences(c) {
  const s = [];
  if (c.market) {
    const { fund, fundPct, share } = c.market;
    s.push({
      wide: `Today's move in the stocks and ETFs was market-wide: ${fund} moved ${fmtPct(fundPct, true)}, which explains ${share >= 0.95 ? 'roughly all' : `about ${fmtPct(share * 100, false, 0)}`} of it.`,
      partly: `Today's move was partly market-wide: ${fund} moved ${fmtPct(fundPct, true)}, which explains about ${fmtPct(share * 100, false, 0)} of it; the rest came from the holdings themselves.`,
      not: `Today's move was not market-wide: ${fund} moved ${fmtPct(fundPct, true)}${c.market.sameWay ? '' : ', the other way'}, so it came from the holdings themselves.`,
    }[c.market.verdict]);
  }
  const { verdict, largest, topTwo } = c.concentration;
  s.push({
    concentrated: `The portfolio is concentrated: ${largest.symbol} alone is ${fmtPct(largest.pct)}${topTwo ? `, and the top two (${topTwo.symbols.join(' + ')}) are ${fmtPct(topTwo.pct)}` : ''}. It is not well diversified.`,
    moderate: `The portfolio is moderately concentrated: the largest holding, ${largest.symbol}, is ${fmtPct(largest.pct)}.`,
    spread: `The portfolio is spread out: the largest holding, ${largest.symbol}, is only ${fmtPct(largest.pct)}.`,
  }[verdict]);
  if (c.tiny.count) s.push(`${c.tiny.count} holding${c.tiny.count === 1 ? ' is' : 's are'} under 1% each, together ${fmtPct(c.tiny.pct)} of the portfolio (${fmtMoney(c.tiny.value)}).`);
  s.push({ none: 'There is almost no cash: the account is fully invested.', low: `Cash is low: ${fmtPct(c.cash.pct)} of the account.`, some: `Cash is ${fmtPct(c.cash.pct)} of the account.` }[c.cash.verdict]);
  for (const t of c.targets ?? []) {
    if (t.verdict !== 'on') s.push(`${t.group} is ${t.verdict} its target by ${Math.abs(t.drift).toFixed(1)} points.`);
  }
  return s;
}

// ---- Claim checks ----------------------------------------------------------------------

const sentencesOf = (text) => String(text).split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
const NEGATION = /\b(not|isn't|wasn't|aren't|weren't|no|rather than|instead of|unrelated to|independent of)\b|n't\b/i;
const MARKET_TALK = /\bmarket[- ]wide\b|\bbroad(?:er)? market\b|\boverall market\b|\bwhole market\b|\bmarket(?:-related| moves?| movement| trend)/i;
const DIVERSIFIED = /\b(?:well|highly|broadly|very|nicely|properly)[- ]diversified\b|\bnot (?:very |too |overly )?concentrated\b|\bevenly (?:spread|distributed|balanced)\b|\bwell[- ]balanced\b/i;
const CONCENTRATED = /\b(?:highly |heavily |very )?concentrated\b|\bheavily weighted\b/i;
const ON_TARGET = /\b(?:on|at|matches|in line with) (?:your )?targets?\b/i;
const CASH_PLENTY = /\b(?:plenty of|lots of|a lot of|large|significant|healthy) cash\b/i;

/**
 * Sentences in model text that contradict code's conclusions. Returns
 * [{ sentence, claim }]. Conservative: it looks for the contradictions small
 * models actually make, not every possible one.
 */
export function checkClaims(text, c) {
  if (!c) return [];
  const problems = [];
  for (const sentence of sentencesOf(text)) {
    const neg = NEGATION.test(sentence);
    if (c.market && MARKET_TALK.test(sentence)) {
      if (c.market.verdict === 'wide' && neg) problems.push({ sentence, claim: 'says the move was not market-wide' });
      if (c.market.verdict === 'not' && !neg) problems.push({ sentence, claim: 'says the move was market-wide' });
    }
    if (c.concentration.verdict === 'concentrated' && DIVERSIFIED.test(sentence)) problems.push({ sentence, claim: 'calls a concentrated portfolio diversified' });
    if (c.concentration.verdict === 'spread' && CONCENTRATED.test(sentence) && !NEGATION.test(sentence)) problems.push({ sentence, claim: 'calls a spread-out portfolio concentrated' });
    if (c.targets?.some((t) => t.verdict !== 'on') && ON_TARGET.test(sentence) && !neg) problems.push({ sentence, claim: 'says the allocation is on target' });
    if (c.cash.verdict !== 'some' && CASH_PLENTY.test(sentence) && !neg) problems.push({ sentence, claim: 'says there is plenty of cash' });
  }
  return problems;
}

/** Text with the given sentences removed (keeps the rest, including Markdown lines). */
export function withoutSentences(text, sentences) {
  let out = String(text);
  for (const s of sentences) out = out.replace(s, '');
  return out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/^\s*[-*]\s*$/gm, '').trim();
}
