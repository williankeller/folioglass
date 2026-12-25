// What the matcher makes of held-out wordings, one row each, for calibrate.mjs
// and evaluate.mjs: through the whole calculator, as a question in Ask goes.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeBook, calculate, sameAnswer } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, matchQuestion, useMatcher } from '../../extension/data/reader.js';
import { makeAccount } from '../../test/fixtures/ask-account.mjs';

export const book = makeBook(makeAccount(new Date(2026, 11, 16, 15).getTime()));
export const bytesOf = (file) => { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
/** What an answer says, to compare two of them. */
export const saysOf = (r) => (r && r.status !== 'declined' ? JSON.stringify(r.parts.filter((p) => p.status === 'answered').flatMap((p) => (p.values.length ? p.values.map((v) => `${v.unit}:${typeof v.v === 'number' ? Math.abs(v.v).toFixed(2) : v.v}`) : [p.headline])).sort()) : null);

/**
 * held: prepare.mjs's held.json. Each row: { x, stage, right, ... }.
 *   stage   'rules' answered it, 'matcher' has a candidate that may answer, 'no' (why)
 *   right   the plain question is the one it stands for, or has the same answer
 */
export function runAll(weightsFile, held) {
  const weights = openWeights(bytesOf(weightsFile));
  const open = makeMatcher({ ...weights, meta: { ...weights.meta, sure: 0, maybe: 0, doubt: { other: 0 }, talk: { judge: weights.meta.judge, sure: 0, doubt: { other: 2 } } } });
  const by = new Map(open.intents.map((x) => [x.id, x]));
  const said = new Map();
  const plainAnswer = (q) => { if (!said.has(q)) said.set(q, calculate(q, book)); return said.get(q); };
  return held.map((x) => {
    useMatcher(null);
    const it = by.get(x.id);
    const plain = it && (it.timed && x.place.TIME ? it.timed : it.canonical);
    const places = plain ? [...plain.matchAll(/\{([A-Z]+\d?)\}/g)].map((m) => m[1]) : [];
    // A follow-up leaves a place open, so there's no plain question to compare its answer with.
    const truth = plain && places.every((k) => x.place[k] != null) ? plain.replace(/\{([A-Z]+\d?)\}/g, (_, k) => x.place[k]) : null;
    const wanted = x.plain ? plainAnswer(x.plain) : truth ? plainAnswer(truth) : null;
    const want = wanted ? saysOf(wanted) : null;
    const frame = x.about ? calculate(x.about, book).memory ?? { text: x.about } : null;
    const alone = calculate(x.text, book, frame);
    useMatcher(open);
    const m = matchQuestion(x.text, book, frame);
    const all = calculate(x.text, book, frame);
    // Half an answer by the rules, which a sure match takes the place of.
    const half = alone.status === 'partial' && !!all.readAs;
    if (alone.status !== 'declined' && !half) {
      useMatcher(null);
      const [best] = m?.list ?? [];
      // What a second look would have to go on: what the matcher takes it for, and whether that comes to the same.
      const look = m && alone.status === 'answered' && (!x.about || x.plain) ? { plain: open.isPlain(x.text, book), none: m.none, ...(best ? { id: best.id, no: best.no, question: best.question, features: best.features, same: sameAnswer(alone, plainAnswer(best.question)) } : {}) } : null;
      return { x, stage: 'rules', look, exact: want !== null && saysOf(alone) === want, right: !!x.id && want !== null && (saysOf(alone) === want || sameAnswer(alone, wanted)), unknown: !!x.id && want === null, says: alone.parts.find((p) => p.status === 'answered').headline };
    }
    useMatcher(null);
    const list = m?.list ?? [];
    const row = { x, offeredOnly: !!all.offered, list: list.map((c) => ({ id: c.id, question: c.question })), top: list[0]?.id === x.id, top3: list.slice(0, 3).some((c) => c.id === x.id), offered: all.status === 'declined' && list.slice(0, 3).some((c) => c.id === x.id && plainAnswer(c.question).status !== 'declined'), suggests: (all.suggestions ?? []).length > 0 };
    // Refused for the same reason as the plain question: read right, and nothing to give.
    if (!all.readAs && wanted && wanted.status === 'declined' && wanted.parts[0].id && wanted.parts[0].reason === alone.parts[0].reason) return { ...row, stage: 'no', told: true, why: 'read by the rules, and there is no number' };
    if (!all.readAs) return { ...row, stage: 'no', why: !m ? 'blocked' : !list.length ? 'no slots fit' : list[0].no ?? (all.offered ? 'a follow-up, only offered' : 'the rules refuse it, or its plain question') };
    const best = all.match;
    return { ...row, stage: 'matcher', half, id: best.id, question: all.readAs, features: best.features, p: best.p, right: !!x.id && (best.id === x.id || (want !== null && saysOf(all) === want)),
      // Whether the numbers that come out are those of the plain question; and whether numbers came out at all, or a reason why there are none.
      same: want !== null && saysOf(all) === want, numbers: all.status !== 'declined', compared: want !== null };
  });
}

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
/** Risk against coverage. rows: runAll's; sure(row) -> how sure the matcher is. */
export function table(rows, sure, levels = [0, 0.5, 0.7, 0.8, 0.85, 0.9, 0.92, 0.94, 0.95, 0.96, 0.97, 0.98, 0.99]) {
  const n = rows.length; const left = rows.filter((r) => r.stage !== 'rules' && r.x.id).length;
  const lines = ['| Level | Answered | Right of answered | Wrong of all | Answerable ones covered |', '|---|---|---|---|---|'];
  for (const at of levels) {
    const on = rows.filter((r) => r.stage === 'matcher' && sure(r) >= at); const right = on.filter((r) => r.right).length;
    lines.push(`| ${at.toFixed(3)} | ${on.length} | ${pct(right, on.length)} | ${pct(on.length - right, n)} | ${pct(right, left)} |`);
  }
  return lines.join('\n');
}
/** What comes before any level is set: how far each step gets. */
export function summary(rows) {
  const ask = rows.filter((r) => r.x.id); const rules = rows.filter((r) => r.stage === 'rules'); const left = ask.filter((r) => r.stage !== 'rules');
  const why = {}; for (const r of left) if (r.stage === 'no') why[r.why] = (why[r.why] ?? 0) + 1;
  return `${rows.length} wordings, ${ask.length} with an answer.
Rules: ${rules.filter((r) => r.right).length} answered as the plain question is, ${rules.filter((r) => !r.right && !r.unknown && r.x.id).length} differently, ${rules.filter((r) => r.unknown).length} can't be compared, ${rules.filter((r) => !r.x.id).length} that should have none.
Left for the matcher: ${left.length} answerable. Right question first ${pct(left.filter((r) => r.top).length, left.length)}, in the first three ${pct(left.filter((r) => r.top3).length, left.length)}.
Not answered, however sure: ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, k]) => `${k} ${w}`).join(', ')}.`;
}
/**
 * A second look at what the rules answered (lookedAtTwice in calculator.js).
 * levels: { other }. Returns how many right answers it takes away, and
 * how many of the others: { right, lost, wrong, caught, none, stopped }.
 */
export function secondLook(rows, sure, levels) {
  const on = rows.filter((r) => r.stage === 'rules' && r.look && !r.unknown);
  const doubted = (r) => !r.look.plain && r.look.features && !r.look.no && !r.look.same && sure(r.look) >= levels.other;
  const count = (list) => [list.length, list.filter(doubted).length];
  const [[right, lost], [wrong, caught], [none, stopped]] = [on.filter((r) => r.right), on.filter((r) => !r.right && r.x.id), on.filter((r) => !r.x.id)].map(count);
  return { right, lost, wrong, caught, none, stopped };
}
/** The lowest level for a second look that costs at most `most` of the right answers. */
export function doubtLevels(rows, sure, most) {
  const steps = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.98, 1.01];
  return { other: steps.find((x) => { const { right, lost } = secondLook(rows, sure, { other: x }); return lost <= most * right; }) ?? 1.01 };
}
/** The lowest level at which wrong answers are at most `goal` of all wordings. */
export function levelFor(rows, sure, goal) {
  const on = rows.filter((r) => r.stage === 'matcher').map((r) => [sure(r), r.right]).sort((a, b) => b[0] - a[0]);
  let wrong = 0; let level = 1;
  for (const [s, right] of on) { wrong += !right; if (wrong > goal * rows.length) break; level = s; }
  return level;
}

export const sig = (z) => 1 / (1 + Math.exp(-z));
export const dot = (w, x) => w.reduce((s, a, i) => s + a * x[i], 0);
/** Logistic regression, by Newton's method, with a little weight decay. */
export function learn(rows) {
  const xs = rows.map((r) => r.features); const n = xs[0].length; let w = Array(n).fill(0);
  for (let step = 0; step < 30; step++) {
    const g = w.map((v, i) => (i ? v : 0)); const h = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? (i ? 1 : 1e-6) : 0)));
    rows.forEach((r, k) => { const x = xs[k]; const p = sig(dot(w, x)); const e = p - (r.right ? 1 : 0); const v = p * (1 - p); for (let i = 0; i < n; i++) { g[i] += e * x[i]; for (let j = 0; j < n; j++) h[i][j] += v * x[i] * x[j]; } });
    // h · d = g
    const m = h.map((row, i) => [...row, g[i]]);
    for (let i = 0; i < n; i++) { let q = i; for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[q][i])) q = j; [m[i], m[q]] = [m[q], m[i]]; for (let j = 0; j < n; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k]; } }
    const d = m.map((row, i) => row[n] / row[i]); w = w.map((v, i) => v - d[i]);
    if (Math.max(...d.map(Math.abs)) < 1e-6) break;
  }
  return w;
}

/** How sure a match with these features is, by these weights. */
export const sureOf = (judge, features) => sig(dot(judge, features));

/** Puts more into the header of a weights file. */
export function writeHead(file, more) {
  const buffer = bytesOf(file); const size = new DataView(buffer).getUint32(4, true);
  const text = Buffer.from(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))), ...more }));
  const lead = Buffer.alloc(8); lead.write('FGR1', 0, 'latin1'); lead.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([lead, text, Buffer.from(buffer, 8 + size)]));
}
