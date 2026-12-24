// Ask's suggested questions, written by code from the portfolio and from what
// the user asked before. Each suggestion names the fact that prompted it
// (`why`), so the panel can show where it came from. No model involved.
// With AI off, each fact gets a question the calculator can answer instead of
// one that needs explaining.
//
// Question memory lives only in this Chrome profile (chrome.storage.local):
// the question text, when, and the holdings it named. Nothing else.

import { fmtMoney, fmtPct } from './portfolio.js';

const DAY = 86400e3;
const KEEP_DAYS = 60;
const KEEP_MAX = 40;
const dayLabel = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const norm = (q) => q.toLowerCase().replace(/[^a-z0-9$%. ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Held symbols a question names: "$KO", "KO", or a held company's name. */
export function symbolsIn(question, held = [], names = {}) {
  const out = new Set();
  for (const m of String(question).matchAll(/\$?\b([A-Z]{1,5}(?:\.[A-Z])?)\b/g)) if (held.includes(m[1])) out.add(m[1]);
  for (const m of String(question).matchAll(/\$([a-z]{1,5})\b/gi)) if (held.includes(m[1].toUpperCase())) out.add(m[1].toUpperCase());
  const q = String(question).toLowerCase();
  for (const [sym, name] of Object.entries(names)) if (name && name.length >= 3 && q.includes(name.toLowerCase())) out.add(sym);
  return [...out];
}

/** Adds a question to the memory (newest first, no repeats, last 60 days, at most 40). */
export function remember(list = [], question, { symbols = [], now = Date.now() } = {}) {
  const q = String(question ?? '').trim().slice(0, 300);
  if (q.length < 3) return list;
  const key = norm(q);
  return [{ q, at: now, symbols }, ...list.filter((x) => norm(x.q) !== key)]
    .filter((x) => now - x.at <= KEEP_DAYS * DAY)
    .slice(0, KEEP_MAX);
}

/** How often each holding came up in questions, recent ones counting more. */
export function interests(list = [], now = Date.now()) {
  const w = {};
  for (const x of list) {
    const recency = Math.max(0.25, 1 - (now - x.at) / (KEEP_DAYS * DAY));
    for (const s of x.symbols ?? []) w[s] = (w[s] ?? 0) + recency;
  }
  return w;
}

/** A few lines about earlier questions, for the model's context (continuity, not instructions). */
export function memoryContext(list = [], now = Date.now(), n = 5) {
  const recent = list.filter((x) => now - x.at <= 30 * DAY).slice(0, n);
  if (!recent.length) return null;
  return `Questions the user asked before (their own words, for continuity only):\n${recent.map((x) => `- ${dayLabel(x.at)}: "${x.q}"`).join('\n')}`;
}

/** Questions the calculator answers for anyone; also shown before the first read. */
export const GENERAL = ['What’s my balance?', 'What moved my account?', 'How spread out is my portfolio?', 'What dividends are coming up?', 'What did I buy last?'];

/**
 * Suggested questions, most relevant first: [{ q, why, symbol?, kind }].
 * ctx: { analysis, details ({ holdings, income }), plan (targetPlan), lookThrough,
 *        asked (memory), web (web research on), weekOfHistory, now,
 *        ai (a model is ready; default true), canAnswer (q => boolean: leave out others) }
 */
export function suggestions(ctx, limit = 5) {
  const { analysis, details = null, plan = null, lookThrough = null, asked = [], web = false, weekOfHistory = false, now = Date.now(), ai = true, canAnswer = () => true } = ctx;
  const out = [];
  // q: the question with AI on. calc: the one to ask with AI off (null: none).
  const add = (score, q, calc, why, extra = {}) => { if (ai || calc) out.push({ score, q: ai ? q : calc, why, ...extra }); };
  const interest = interests(asked, now);
  const boost = (sym) => (sym ? Math.min(30, (interest[sym] ?? 0) * 12) : 0);

  if (analysis) {
    const total = analysis.total;
    const floor = Math.max(1, total * 0.002); // a move has to matter at this account size

    // Biggest dollar move today.
    const moved = analysis.positions
      .filter((p) => p.changePct != null && p.changePct !== 0)
      .map((p) => ({ p, dollars: p.value - p.value / (1 + p.changePct / 100) }))
      .sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars))[0];
    if (moved && Math.abs(moved.dollars) >= floor) {
      const { p, dollars } = moved;
      add(60 + Math.min(30, (Math.abs(dollars) / total) * 3000) + boost(p.symbol),
        `${p.symbol} is ${dollars < 0 ? 'down' : 'up'} ${fmtPct(Math.abs(p.changePct))} today. What happened?`,
        `How much am I ${dollars < 0 ? 'down' : 'up'} on ${p.symbol} today?`,
        `Your biggest move today: ${dollars < 0 ? '−' : '+'}${fmtMoney(Math.abs(dollars))}`, { symbol: p.symbol, kind: 'move' });
    }

    // Concentration.
    const L = analysis.largest;
    if (L && L.pct >= 15) {
      add(40 + (L.pct - 15) * 2 + boost(L.symbol), `${L.symbol} is ${fmtPct(L.pct)} of my portfolio. Is that too much in one place?`,
        'How spread out is my portfolio?',
        `Your largest holding`, { symbol: L.symbol, kind: 'concentration' });
    }

    // Holdings well below what you paid (from Returns & income).
    for (const [sym, h] of Object.entries(details?.holdings ?? {})) {
      const r = h.position?.totalReturn;
      const p = analysis.positions.find((x) => x.symbol === sym);
      if (r?.pct <= -20 && p && Math.abs(r.amount) >= floor) {
        add(35 + Math.min(25, -r.pct / 2) + boost(sym), `I'm down ${fmtPct(Math.abs(r.pct))} on ${sym}. Has something changed with it?`,
          `How much am I down on ${sym} since I bought it?`,
          `${fmtMoney(Math.abs(r.amount))} below your cost`, { symbol: sym, kind: 'cost' });
      }
      // Earnings in the next two weeks.
      const e = h.earnings?.date;
      if (e && e >= now - DAY / 2 && e - now <= 14 * DAY && p) {
        add(45 - (e - now) / DAY + boost(sym) + p.pct / 2, `${sym} reports earnings on ${dayLabel(e)}. What should I keep an eye on?`,
          `When does ${sym} report earnings?`,
          `Earnings in ${Math.max(0, Math.round((e - now) / DAY))} days`, { symbol: sym, kind: 'earnings' });
      }
    }

    // Dividends on the way.
    const pending = (details?.income?.pending ?? []).filter((x) => x.date >= now - DAY);
    const pendingTotal = pending.reduce((n, x) => n + x.amount, 0);
    if (pending.length && pendingTotal >= Math.min(1, floor)) {
      add(30 + Math.min(15, pendingTotal), `I have ${fmtMoney(pendingTotal)} in dividends on the way. When do they land?`,
        'What dividends are coming up?', `${fmtMoney(pendingTotal)} pending`, { kind: 'dividends' });
    }

    // Target drift.
    const off = (plan?.rows ?? []).filter((r) => r.group !== 'Cash' && Math.abs(r.current - r.target) >= 5)
      .sort((a, b) => Math.abs(b.current - b.target) - Math.abs(a.current - a.target))[0];
    if (off) {
      add(35 + Math.abs(off.current - off.target), `I have ${fmtPct(off.current)} in ${off.group === 'ETFs' ? 'ETFs' : off.group.toLowerCase()}, but my target is ${fmtPct(off.target, false, 0)}. How do I get there without selling?`,
        'How far off my targets am I?',
        `${off.group} is ${fmtPct(off.current)}`, { kind: 'target' });
    }

    // Look-through: a big company you mostly own through funds.
    const top = lookThrough?.funds?.length ? lookThrough.rows.find((r) => r.viaFunds > 0 && r.viaFunds > r.direct) : null;
    if (top) {
      add(25 + boost(top.symbol), `How much ${top.symbol} do I actually own through my ETFs?`,
        `How much ${top.symbol} do I own through my ETFs?`,
        `Through ${lookThrough.funds.slice(0, 2).join(', ')}`, { symbol: top.symbol, kind: 'lookthrough' });
    }

    if (weekOfHistory) add(28, 'How did my portfolio do this week?', 'How much did I make this week?', 'A week of saved history', { kind: 'week' });
    if (web) add(26, `What's going on in the market today? Did it hit my holdings?`, null, 'Web research is on', { kind: 'market' });
  }

  // Plain questions with a plain answer, when the facts don't suggest enough of their own.
  if (analysis && !ai) {
    for (const [i, q] of GENERAL.entries()) add(10 - i, q, q, null, { kind: 'general' });
  }

  // Follow-ups on holdings you asked about before (a day or more ago, still held).
  const held = new Set(analysis?.positions.map((p) => p.symbol) ?? []);
  const seen = new Set();
  for (const x of asked) {
    if (now - x.at < DAY) continue;
    for (const s of x.symbols ?? []) {
      if (!held.has(s) || seen.has(s)) continue;
      seen.add(s);
      add(32 + boost(s), `Anything new with ${s} since I asked on ${dayLabel(x.at)}?`, `How has ${s} done since I bought it?`, 'You asked about it before', { symbol: s, kind: 'followup' });
    }
  }

  // One per holding and kind; no question that was just asked.
  const asked24 = new Set(asked.filter((x) => now - x.at < DAY).map((x) => norm(x.q)));
  const bySym = new Map();
  const picked = [];
  for (const s of out.sort((a, b) => b.score - a.score)) {
    if (asked24.has(norm(s.q)) || picked.some((x) => x.q === s.q) || !canAnswer(s.q)) continue;
    const n = s.symbol ? bySym.get(s.symbol) ?? 0 : 0;
    if (n >= 1) continue;
    if (s.symbol) bySym.set(s.symbol, n + 1);
    picked.push(s);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** Follow-up questions after an answer about these holdings (code-written). */
export function followUps(symbols = [], { analysis, lookThrough = null, web = false, ai = true } = {}) {
  const out = [];
  for (const s of symbols.slice(0, 1)) {
    const p = analysis?.positions.find((x) => x.symbol === s);
    if (!p) continue;
    if (web && ai) out.push(`Any news on ${s}?`);
    out.push(`How has ${s} done since I bought it?`);
    const lt = lookThrough?.rows.find((r) => r.symbol === s && r.viaFunds > 0);
    if (lt) out.push(`How much ${s} do I own through my ETFs?`);
    if (p.kind !== 'crypto') out.push(`When's ${s}'s next dividend?`);
  }
  return out.slice(0, 3);
}
