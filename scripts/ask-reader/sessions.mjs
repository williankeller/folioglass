// Whole sessions through the whole calculator, for natural.mjs. A line of a set:
//   {"turns": [{"q": "as typed", "kind": "new|follow|none", "means": "what was meant", "i": "<intent id, none or missing>",
//               "or": [other fair ids], "key": [figures], "keys": [figures any of which is right], "graded": [[answer, grade]]}]}
// `keyed`: no label, only the figures that are right for it.
// `missing`: a fair question that no plain question stands for. `key`: the figures that are right for it, where known.
import { readFileSync } from 'node:fs';
import { calculate, sameAnswer } from '../../extension/data/calculator.js';
import { fitSlots, useMatcher, written } from '../../extension/data/reader.js';
import { inOne, slotsOf } from '../../extension/data/reader-slots.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { book, bytesOf } from './runs.mjs';

const here = new URL('.', import.meta.url).pathname;
// With what each question says without a place for it ("today", "the 30 day rule"), as the shipped weights hold that.
const shipped = new Map(openWeights(bytesOf(`${here}../../extension/data/reader.bin`)).meta.intents.map((x) => [x.id, x]));
const intents = new Map(JSON.parse(readFileSync(`${here}intents.json`, 'utf8')).map((x) => [x.id, { ...x, timed: x.with?.TIME ?? null, today: /\btoday\b/.test(x.canonical), said: shipped.get(x.id)?.said ?? [] }]));
const ORDERS = /\b(?:open|pending) orders?\b|\bstop[ -]?loss\b|\blimit orders?\b|\b(?:last )?(?:updated|refreshed)\b|\bhow (?:old|fresh|recent) (?:is|are) (?:this|these|the)\b/i;

/** Turns that got a plain question after they were labelled: "writer2:<line from 0>:<turn from 0>". */
const relabel = JSON.parse(readFileSync(`${here}data/relabel.json`, 'utf8'));
const known = new Map();
/** What the rules make of a plain question. */
export const plain = (q) => { if (!known.has(q)) { useMatcher(null); known.set(q, calculate(q, book)); } return known.get(q); };

/** The plain question a label stands for, with the places that its meaning, the text or the turn before name. */
function plainOf(id, t, before) {
  const x = intents.get(id);
  if (!x) return null;
  const tries = [t.means, t.q].map((s) => slotsOf(s ?? '', book));
  for (const read of tries) for (const swapped of [false, true]) { const fit = fitSlots(x, read.slots, { swapped, now: book.now }); if (fit) return written(x, fit); }
  if (!before) return null;
  const past = slotsOf(before, book);
  for (const read of tries) { const both = inOne(past, read); const fit = fitSlots(x, both.slots, { before: both.before, leans: true, now: book.now }); if (fit) return written(x, fit); }
  return null;
}

/** The sessions of a file, each turn with `plain`, the plain questions that are right for it, the first one meant most. */
export function sessionsOf(file) {
  const set = file.split('/').pop().replace('.jsonl', '');
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l, n) => {
    let before = null;
    return JSON.parse(l).turns.map((y, k) => {
      const x = relabel[`${set}:${n}:${k}`] ? { ...y, i: relabel[`${set}:${n}:${k}`], or: y.i === 'missing' || y.i === 'none' ? y.or : [...(y.or ?? []), y.i] } : y;
      // Writers differ on these: a fair question, with no plain one for it yet.
      const t = x.i === 'none' && ORDERS.test(x.q) ? { ...x, i: 'missing' } : x;
      const ids = ['none', 'missing', 'keyed'].includes(t.i) ? [] : [t.i, ...(t.or ?? []).filter((i) => intents.has(i))];
      const plains = [...new Set(ids.map((id) => (id === t.i && t.key && !relabel[`${set}:${n}:${k}`] ? t.means : plainOf(id, t, before))).filter(Boolean))];
      const out = { ...t, set, plain: plains, ...(!['none', 'missing', 'keyed'].includes(t.i) && !plains.length ? { unread: true } : {}) };
      if (plains.length) [before] = plains;
      return out;
    });
  });
}

// Read one by one: another reading than the label's that is as fair, or the right answer in other figures. Only that very answer counts.
const judged = JSON.parse(readFileSync(`${here}data/fair.json`, 'utf8'));
const fair = (r, t, before) => { const says = (r.parts[0].headline ?? r.parts[0].reason ?? '').slice(0, 40); return judged.some((x) => x.q === t.q && x.after === (before?.q ?? null) && x.says === says); };
const reason = (r) => r.parts[0].reason?.replace(/^I read this as: “[^”]*” /, '');
const near = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= Math.max(0.0101, Math.abs(a) * 0.0006);
const figures = (r) => [...r.parts.flatMap((p) => p.values ?? []).map((v) => v.v).filter((v) => typeof v === 'number').slice(0, 3), ...(r.parts.map((p) => p.headline ?? '').join(' ').match(/\d[\d,]*\.?\d*/g) ?? []).map((x) => Number(x.replace(/,/g, '')))];
/** Whether an answer is one that was asked for. */
export const fits = (r, t) => r.status !== 'declined' && (t.plain.some((q) => { const x = plain(q); return x.status !== 'declined' && sameAnswer(r, x); }) || (t.keys ?? t.key?.slice(0, 1) ?? []).some((k) => figures(r).some((v) => near(k, v))));
const told = (r, t) => r.status === 'declined' && t.plain.some((q) => { const x = plain(q); return x.status === 'declined' && reason(x) === reason(r); });
/** 'right', 'told' (the right reason why there is no number), 'wrong', 'offered' (the right one is a button), 'neither', 'none' (rightly not answered). */
export function markOf(r, t, before = null) {
  // Graded by someone else: that very answer keeps its grade.
  const grade = r.status !== 'declined' ? t.graded?.find(([says]) => says === (r.parts[0].headline ?? r.parts[0].reason ?? '').slice(0, 60))?.[1] : null;
  if (grade && /^(?:right|partly)/.test(grade)) return t.i === 'none' ? 'none' : 'right';
  if (grade === 'wrong' || grade === 'doubtful') return 'wrong';
  if (r.status !== 'declined' && fair(r, t, before)) return t.i === 'none' ? 'none' : 'fair';
  if (t.i === 'none') return r.status === 'declined' ? 'none' : 'wrong';
  if (r.status !== 'declined') return fits(r, t) ? 'right' : 'wrong';
  if (told(r, t)) return 'told';
  return (r.suggestions ?? []).slice(0, 3).some((q) => { const x = plain(q); return fits(x, t) || told(x, t); }) ? 'offered' : 'neither';
}
/** Every turn of every session through a matcher, with what is remembered from the turns before. */
export function replay(m, sessions, { press = false } = {}) {
  const out = [];
  for (const turns of sessions) {
    let memory = null; let before = null;
    turns.forEach((t, k) => {
      const had = memory;
      useMatcher(m); const r = calculate(t.q, book, memory); if (r.memory !== undefined) memory = r.memory;
      const mark = markOf(r, t, before);
      if (!t.unread) out.push({ t, k, had, before, r, mark });
      // The right button is pressed where there is one, as people do.
      const right = press && mark === 'offered' ? r.suggestions.slice(0, 3).find((q) => { const x = plain(q); return fits(x, t) || told(x, t); }) : null;
      if (right) { useMatcher(m); const p = calculate(right, book, memory); if (p.memory !== undefined) memory = p.memory; }
      before = t;
    });
  }
  useMatcher(null);
  return out;
}

const pct = (a, b) => `${((a / Math.max(b, 1)) * 100).toFixed(1)}%`;
export const count = (rows) => rows.reduce((c, x) => { c[x.mark] = (c[x.mark] ?? 0) + 1; return c; }, {});
export const groupOf = (x) => (x.t.i === 'missing' ? 'missing' : x.t.i === 'none' ? 'none' : x.t.kind);
/** One line a kind: new, follow, none, and apart the ones that no plain question stands for. */
export const table = (rows) => ['new', 'follow', 'missing', 'none'].map((k) => {
  const x = rows.filter((r) => groupOf(r) === k); const c = count(x); const n = x.length; const right = (c.right ?? 0) + (c.told ?? 0) + (c.fair ?? 0);
  if (k === 'none' || k === 'missing') return `  ${k} ${n}: answered ${(c.wrong ?? 0) + (c.right ?? 0)} (${pct((c.wrong ?? 0) + (c.right ?? 0), n)})${c.right ? `, ${c.right} of them rightly` : ''}`;
  return `  ${k} ${n}: right ${pct(right, n)}, with the button ${pct(right + (c.offered ?? 0), n)}, wrong ${c.wrong ?? 0} (${pct(c.wrong ?? 0, n)})${c.fair ? `; ${(c.wrong ?? 0) + c.fair} (${pct((c.wrong ?? 0) + c.fair, n)}) strictly` : ''}`;
}).join('\n');
