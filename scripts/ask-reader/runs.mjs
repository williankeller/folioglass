// What the matcher makes of held-out wordings, one row each, for calibrate.mjs
// and evaluate.mjs: through the whole calculator, as a question in Ask goes.
import { readFileSync } from 'node:fs';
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
  const open = makeMatcher({ ...weights, meta: { ...weights.meta, sure: 0, maybe: 0 } });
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
    const wanted = truth ? plainAnswer(truth) : null;
    const want = wanted ? saysOf(wanted) : null;
    const frame = x.about ? calculate(x.about, book).memory ?? { text: x.about } : null;
    const alone = calculate(x.text, book, frame);
    useMatcher(open);
    const m = matchQuestion(x.text, book, frame);
    if (alone.status !== 'declined') {
      useMatcher(null);
      const [best] = m?.list ?? [];
      // What a second look would have to go on: what the matcher takes it for, and whether that comes to the same.
      const look = m && !x.about && alone.status === 'answered' ? { plain: open.isPlain(x.text, book), none: m.none, ...(best ? { id: best.id, no: best.no, question: best.question, features: best.features, same: sameAnswer(alone, plainAnswer(best.question)) } : {}) } : null;
      return { x, stage: 'rules', look, exact: want !== null && saysOf(alone) === want, right: !!x.id && want !== null && (saysOf(alone) === want || sameAnswer(alone, wanted)), unknown: !!x.id && want === null, says: alone.parts.find((p) => p.status === 'answered').headline };
    }
    const all = calculate(x.text, book, frame);
    useMatcher(null);
    const list = m?.list ?? [];
    const row = { x, offeredOnly: !!all.offered, list: list.map((c) => ({ id: c.id, question: c.question })), top: list[0]?.id === x.id, top3: list.slice(0, 3).some((c) => c.id === x.id), offered: all.status === 'declined' && list.slice(0, 3).some((c) => c.id === x.id && plainAnswer(c.question).status !== 'declined'), suggests: (all.suggestions ?? []).length > 0 };
    // Refused for the same reason as the plain question: read right, and nothing to give.
    if (!all.readAs && wanted && wanted.status === 'declined' && wanted.parts[0].id && wanted.parts[0].reason === alone.parts[0].reason) return { ...row, stage: 'no', told: true, why: 'read by the rules, and there is no number' };
    if (!all.readAs) return { ...row, stage: 'no', why: !m ? 'blocked' : !list.length ? 'no slots fit' : list[0].no ?? (all.offered ? 'a follow-up, only offered' : 'the rules refuse it, or its plain question') };
    const best = all.match;
    return { ...row, stage: 'matcher', id: best.id, question: all.readAs, features: best.features, p: best.p, right: !!x.id && (best.id === x.id || (want !== null && saysOf(all) === want)),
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
 * levels: { other, none }. Returns how many right answers it takes away, and
 * how many of the others: { right, lost, wrong, caught, none, stopped }.
 */
export function secondLook(rows, sure, levels) {
  const on = rows.filter((r) => r.stage === 'rules' && r.look && !r.unknown);
  const doubted = (r) => !r.look.plain && (r.look.none >= levels.none || (r.look.features && !r.look.no && sure(r.look) >= levels.other)) && !(r.look.same && r.look.none < levels.none);
  const count = (list) => [list.length, list.filter(doubted).length];
  const [[right, lost], [wrong, caught], [none, stopped]] = [on.filter((r) => r.right), on.filter((r) => !r.right && r.x.id), on.filter((r) => !r.x.id)].map(count);
  return { right, lost, wrong, caught, none, stopped };
}
/** The lowest levels for a second look that cost at most `most` of the right answers. */
export function doubtLevels(rows, sure, most) {
  const steps = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.98, 1.01];
  const ok = (l) => { const { right, lost } = secondLook(rows, sure, l); return lost <= most * right; };
  const other = steps.find((x) => ok({ other: x, none: 1.01 })) ?? 1.01;
  const none = steps.find((x) => { const { lost } = secondLook(rows, sure, { other: 1.01, none: x }); return lost <= (most / 2) * secondLook(rows, sure, { other: 1.01, none: x }).right; }) ?? 1.01;
  return { other, none };
}
/** The lowest level at which wrong answers are at most `goal` of all wordings. */
export function levelFor(rows, sure, goal) {
  const on = rows.filter((r) => r.stage === 'matcher').map((r) => [sure(r), r.right]).sort((a, b) => b[0] - a[0]);
  let wrong = 0; let level = 1;
  for (const [s, right] of on) { wrong += !right; if (wrong > goal * rows.length) break; level = s; }
  return level;
}
