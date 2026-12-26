// Sums on the last answers themselves: "what's half of that", "12 times that",
// "per month?" after a yearly sum, "together", "what's the difference". The
// figures are the ones the rules gave; nothing else is taken from the
// conversation. Pure functions, no browser APIs.

import { money, pct, qty, usd, per, num, r2 } from './calc-kit.js';

/** Which figure of an answer the question was after, by its label. */
const LABEL = { price: /price/i, avgcost: /average cost/i, cost: /cost|paid/i, gain: /return|gain|change|together/i, value: /value|worth|account/i, shares: /shares/i };
/** The figure "that" is, for an answer: { label, v, unit }, or null when it could be one of several. */
export function mainFigure(part, topic, figure = null) {
  const list = (part.values ?? []).filter((x) => ['usd', 'pct', 'count'].includes(x.unit) && typeof x.v === 'number');
  const unit = figure === 'pct' ? 'pct' : topic === 'shares' ? 'count' : 'usd';
  const of = list.filter((x) => x.unit === unit);
  if (of.length < 2) return of[0] ?? null;
  // "4% of my account a year": the answer has the year first.
  if (/^a (?:year|month)$/i.test(of[0].label ?? '')) return of[0];
  const named = of.filter((x) => LABEL[topic]?.test(x.label ?? ''));
  return named.length === 1 ? named[0] : named[0] ?? (LABEL[topic] ? null : of[0]);
}

const PARTS = { half: 1 / 2, 'a half': 1 / 2, 'one half': 1 / 2, 'a third': 1 / 3, 'one third': 1 / 3, 'two thirds': 2 / 3, 'a quarter': 1 / 4, 'one quarter': 1 / 4, 'three quarters': 3 / 4, 'a fifth': 1 / 5, 'a tenth': 1 / 10, double: 2, twice: 2, triple: 3 };
const show = (x) => (x.unit === 'usd' ? money(x.v) : x.unit === 'pct' ? pct(x.v) : qty(x.v));
const value = (label, v, unit) => (unit === 'usd' ? usd(label, r2(v)) : unit === 'pct' ? per(label, v) : num(label, v));
const TWO = { sum: /^(?:(?:what(?:'s| is| are| do)|how much(?: is| are| do)?) (?:(?:they|those|these|that|it|the two|both) )?)?(?:(?:come to |make |the )?(?:sum|total)(?: of (?:the two|both|those|them))?|together|combined|both together|in total|altogether|all together|(?:add|sum|added) (?:them |those |both |the two |up )*(?:up|together)?|come to together|(?:add|come) (?:them )?(?:up )?to(?: together)?)$/, net: /^(?:so )?(?:the )?net(?: (?:of (?:both|the two|those)|then|total|gain|result))?$|^(?:what(?:'s| is) )?(?:the )?net$/, diff: /^(?:(?:what(?:'s| is)|and) )?(?:the )?(?:difference|diff|gap)(?: (?:between (?:them|the two|those|both)|then|is what))?$|^how much (?:is )?(?:the )?difference(?: is (?:that|there))?$/ };
const IN = new Set(['dividend', 'interest', 'lending']);
const LEVEL = new Set(['value', 'price', 'avgcost', 'cost']);

/**
 * low: the follow-up in small letters. frame: see calc-frame.js; its `trail`
 * holds the main figure of the last few answers. An answer
 * { headline, values, steps, reading } or null.
 */
export function onLast(low, frame) {
  const trail = frame?.trail ?? [];
  if (!frame?.answered || frame.missed || frame.gap || !trail.length || frame.trailEnd !== frame.text) return null;
  const [a, b] = [trail.at(-2), trail.at(-1)];
  const done = (label, v, unit, how) => ({ headline: `That’s ${show({ v: unit === 'usd' ? r2(v) : v, unit })}: ${how}.`, values: [value(label, v, unit)], steps: [`${how} = ${show({ v, unit })}`], reading: 'a sum on the last answer' });
  // ---- Two answers ----
  if (a && a.unit === b.unit && a.unit === 'usd' && a.text !== b.text) {
    const two = `${show(a)} (${a.label}) and ${show(b)} (${b.label})`;
    const flows = IN.has(a.topic) && IN.has(b.topic) && a.topic !== b.topic && a.when === b.when;
    const sides = a.topic === 'gain' && b.topic === 'gain' && a.side && b.side && a.side !== b.side && a.when === b.when;
    if (TWO.sum.test(low) && flows) return { ...done('Together', a.v + b.v, 'usd', `${show(a)} + ${show(b)}`), headline: `Together that’s ${money(r2(a.v + b.v))}: ${two}.` };
    if ((TWO.net.test(low) || TWO.sum.test(low)) && sides) return { ...done('Net', a.v + b.v, 'usd', `${show(a)} + ${show(b)}`), headline: `Together that’s ${money(r2(a.v + b.v))}: ${two}.` };
    const alike = (LEVEL.has(a.topic) && LEVEL.has(b.topic) && a.of && a.of === b.of && (a.topic === b.topic ? a.when !== b.when : [a.topic, b.topic].every((t) => ['value', 'cost'].includes(t)) || [a.topic, b.topic].every((t) => ['price', 'avgcost'].includes(t)))) || (a.topic === b.topic && a.when === b.when && a.of !== b.of) || (a.topic === b.topic && a.topic !== 'gain' && a.of === b.of && a.when !== b.when);
    if (TWO.diff.test(low) && alike) { const [hi, lo] = a.v >= b.v ? [a, b] : [b, a]; return { ...done('Difference', hi.v - lo.v, 'usd', `${show(hi)} − ${show(lo)}`), headline: `The difference is ${money(r2(hi.v - lo.v))}: ${show(hi)} (${hi.label}) against ${show(lo)} (${lo.label}).` }; }
  }
  // ---- One figure ----
  let m;
  const it = '(?:that|it|this)';
  if (!b || b.unit === 'pct') return null;
  if ((m = low.match(new RegExp(`^(?:what(?:'s| is|s)? |how much is |and )?(\\d+(?:\\.\\d+)?) ?(?:times|x|\\*) ${it}$`))) || (m = low.match(new RegExp(`^(?:what(?:'s| is|s)? |how much is |and )?${it} (?:times|x|\\*) ?(\\d+(?:\\.\\d+)?)$`)))) return done(`${m[1]} times`, b.v * Number(m[1]), b.unit, `${m[1]} × ${show(b)}`);
  if (b.unit === 'usd' && (m = low.match(new RegExp(`^(?:what(?:'s| is|s)? |how much is |and )?(?:(${Object.keys(PARTS).sort((x, y) => y.length - x.length).join('|')})|(\\d+(?:\\.\\d+)?) ?(?:%|percent))(?: of)? ${it}$`)))) { const k = m[1] ? PARTS[m[1]] : Number(m[2]) / 100; return done(m[1] ?? `${m[2]}%`, b.v * k, 'usd', k >= 2 ? `${k} × ${show(b)}` : `${m[1] ? m[1].replace(/^one /, 'a ') : `${m[2]}%`} of ${show(b)}`); }
  const yearly = /\b(?:(?:a|per|each|every) year|annual(?:ly)?|yearly)\b/i.test(b.text) || frame.topic === 'fees' || frame.intent === 'fund-fees';
  if (yearly && (m = low.match(/^(?:(?:so |and )?(?:how much|what) (?:is (?:that|it))?(?:'s that)? ?|(?:that's|thats) (?:about )?)?(?:(?:per|a|each|every) (month|week|day|quarter)|(monthly|weekly|daily|quarterly)(?:,? (?:that's|thats|is)(?: about)? (?:what|how much))?)$/))) {
    const unit = m[1] ?? { monthly: 'month', weekly: 'week', daily: 'day', quarterly: 'quarter' }[m[2]];
    const n = { month: 12, week: 52, day: 365, quarter: 4 }[unit];
    return { ...done(`A ${unit}`, b.v / n, 'usd', `${show(b)} ÷ ${n}`), headline: `That’s ${money(r2(b.v / n))} a ${unit}: ${show(b)} a year ÷ ${n}.` };
  }
  return null;
}
