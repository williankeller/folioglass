// Upcoming events, returns-based flags and target allocation. Pure functions
// over numbers Folioglass already read (snapshot analysis, stock-page details,
// account history); flags are ideas to look into, never trade instructions.

import { GROUP_ORDER, fmtMoney, fmtPct } from './portfolio.js';

const DAY = 86400e3;
const dayLabel = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * details: { SYMBOL: { position?, earnings?, ... } } (holding_detail-like, see positions.js)
 * income: summarizeActivity() result, or null. Returns flags { level, title, text, kind }.
 */
export function extraFlags(analysis, details = {}, income = null, now = Date.now(), { horizonDays = 14 } = {}) {
  const out = [];
  const pctOf = (sym) => analysis?.positions.find((p) => p.symbol === sym)?.pct;
  // Earnings soon.
  const soon = Object.entries(details)
    .filter(([, d]) => d?.earnings?.date && d.earnings.date >= now - DAY && d.earnings.date - now <= horizonDays * DAY)
    .sort((a, b) => a[1].earnings.date - b[1].earnings.date);
  for (const [sym, d] of soon) {
    const share = pctOf(sym);
    out.push({
      id: `earnings:${sym}`, symbol: sym, date: d.earnings.date, measure: -Math.round((d.earnings.date - now) / DAY),
      kind: 'event', level: 'info',
      title: `${sym} reports earnings ${dayLabel(d.earnings.date)}${d.earnings.timing ? ` (${d.earnings.timing.toLowerCase()})` : ''}`,
      text: `${share != null ? `It is ${fmtPct(share)} of your portfolio. ` : ''}Prices often move more around earnings.`,
    });
  }
  // Dividends on the way: one grouped flag (materiality decides whether it shows).
  const pending = income?.pending ?? [];
  if (pending.length) {
    const total = pending.reduce((n, p) => n + p.amount, 0);
    const next = pending.map((p) => p.date).filter(Boolean).sort((a, b) => a - b)[0];
    out.push({
      id: 'dividends-pending', measure: total, dollars: total, kind: 'event', level: 'info',
      title: pending.length === 1 ? `Dividend coming: ${pending[0].name} ${fmtMoney(total)}` : `${pending.length} dividends pending, ${fmtMoney(total)} total`,
      text: `${pending.map((p) => p.name).slice(0, 4).join(', ')}${pending.length > 4 ? '…' : ''}${next ? `; the next is expected ${dayLabel(next)}` : ''}.`,
    });
  }
  // Big losses against what was paid.
  for (const [sym, d] of Object.entries(details)) {
    const r = d?.position?.totalReturn;
    if (r?.pct != null && r.pct <= -20) {
      out.push({ id: `cost:${sym}`, symbol: sym, measure: Math.abs(r.pct), kind: 'return', level: 'warn', title: `${sym} is ${fmtPct(r.pct)} from what you paid`, text: `That is ${fmtMoney(r.amount)} on this holding so far (average cost ${fmtMoney(d.position.averageCost)}).` });
    }
  }
  return out;
}

/** Targets as entered: { ETFs, Stocks, Crypto, Cash } percentages. Valid if they add up to 100. */
export function validTargets(t) {
  if (!t) return false;
  const vals = GROUP_ORDER.map((g) => Number(t[g] ?? 0));
  return vals.every((v) => Number.isFinite(v) && v >= 0) && Math.abs(vals.reduce((a, b) => a + b, 0) - 100) < 0.01;
}

/**
 * Current vs target allocation, with the plain arithmetic to get back:
 * dollars = target share of today's total - current value (positive: add).
 */
export function targetPlan(analysis, targets) {
  if (!analysis || !validTargets(targets)) return null;
  const rows = GROUP_ORDER.map((g) => {
    const cur = analysis.groups.find((x) => x.name === g);
    const current = cur?.pct ?? 0;
    const target = Number(targets[g] ?? 0);
    const dollars = Math.round(((target / 100) * analysis.total - (cur?.value ?? 0)) * 100) / 100;
    return { group: g, current, target, drift: current - target, dollars };
  }).filter((r) => r.current > 0 || r.target > 0);
  return { rows, total: analysis.total };
}

export function targetFlags(plan, { thresholdPts = 5 } = {}) {
  if (!plan) return [];
  return plan.rows
    .filter((r) => Math.abs(r.drift) >= thresholdPts)
    .map((r) => ({
      id: `target:${r.group}`, group: r.group, measure: Math.abs(r.drift), dollars: r.dollars,
      kind: 'target', level: 'warn',
      title: `${r.group} ${Math.abs(r.drift).toFixed(1)} points ${r.drift > 0 ? 'over' : 'under'} your target`,
      text: `${fmtPct(r.current)} now, target ${fmtPct(r.target, false, 0)}. Back to target would take about ${fmtMoney(Math.abs(r.dollars))} ${r.dollars > 0 ? 'more' : 'less'} in ${r.group === 'Cash' ? 'cash' : r.group}.`,
    }));
}
