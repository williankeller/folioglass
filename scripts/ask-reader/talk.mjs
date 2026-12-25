// Conversations: how sure a match has to be there, and how it comes out. Usage,
// from the repo's root, after calibrate.mjs has set the levels for first questions:
//   node scripts/ask-reader/talk.mjs --folds <work>/a,<work>/b,<work>/c [--into reader.bin] [--goal 0.01]
//   node scripts/ask-reader/talk.mjs --score reader.bin --talk conversations.jsonl [--show]
// A row is a follow-up with the plain question before it, or a question of its
// own asked after something else, which should get what it gets alone.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calculate, sameAnswer } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, matchQuestion, useMatcher } from '../../extension/data/reader.js';
import { book, bytesOf, learn, sureOf, writeHead } from './runs.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const pct = (a, b) => `${a} (${((a / Math.max(b, 1)) * 100).toFixed(1)}%)`;
const known = new Map();
/** What the rules make of a plain question. */
const plain = (q) => { if (!known.has(q)) { useMatcher(null); known.set(q, calculate(q, book)); } return known.get(q); };
const reason = (r) => r.parts[0].reason?.replace(/^I read this as: “[^”]*” /, '');
/** 'right', 'told' (the right reason why there is no number), 'wrong', 'offered' (the right one is a button), 'neither'. */
export function markOf(r, want) {
  if (r.status !== 'declined') return want && want.status !== 'declined' && sameAnswer(r, want) ? 'right' : 'wrong';
  if (!want) return 'none';
  if (want.status === 'declined' && reason(r) === reason(want)) return 'told';
  return 'open';
}
const offers = (r, want) => !!want && (r.suggestions ?? []).slice(0, 3).some((q) => { const x = plain(q); return x.status === 'declined' ? reason(x) === reason(want) : want.status !== 'declined' && sameAnswer(x, want); });

/** The held-out rows of one fold that come after another question, with what is right for each. */
function rowsOf(dir, by, skip) {
  return JSON.parse(readFileSync(join(dir, 'held.json'), 'utf8')).filter((x) => x.about && (x.plain || x.new) && !skip.includes(x.who)).map((x) => {
    const it = by.get(x.id); const form = it && (it.timed && x.place.TIME ? it.timed : it.canonical);
    const q = !x.id ? null : x.plain ?? form.replace(/\{([A-Z]+\d?)\}/g, (_, k) => x.place[k] ?? '?');
    return { x, want: q ? plain(q) : null, memory: plain(x.about).memory ?? { text: x.about } };
  });
}
const OTHER = Number(arg('other') ?? 0.6); // how sure it has to be to speak against the rules
const LEVELS = (arg('levels') ?? '0.8,0.88,0.94,0.97').split(',').map(Number);

function score(weights, rows, talk) {
  const m = makeMatcher({ ...weights, meta: { ...weights.meta, talk } });
  const out = { follow: {}, own: {}, none: {} };
  for (const r of rows) {
    useMatcher(m); const got = calculate(r.x.text, book, r.memory);
    let mark = markOf(got, r.want);
    if (mark === 'open') mark = offers(got, r.want) ? 'offered' : 'neither';
    const kind = !r.x.id ? 'none' : r.x.new ? 'own' : 'follow';
    out[kind][mark] = (out[kind][mark] ?? 0) + 1; out[kind].n = (out[kind].n ?? 0) + 1;
    if (process.argv.includes('--show') && mark === 'wrong') console.log(`WRONG [${kind}] (${r.x.about}) ${r.x.text} => ${got.kind} ${got.readAs ?? got.parts[0].restated ?? ''} ${got.parts[0].headline?.slice(0, 70)} | ${r.x.plain ?? r.x.id}${r.best ? ` | ${sureOf(talk.judge, r.best.features).toFixed(2)}` : ''}`);
    // What a question of its own gets when nothing was asked before.
    if (kind === 'own') { useMatcher(m); const a = calculate(r.x.text, book); if (a.status === 'answered') { out.own.alone = (out.own.alone ?? 0) + 1; if (got.status !== 'declined' && sameAnswer(a, got)) out.own.same = (out.own.same ?? 0) + 1; } }
  }
  useMatcher(null);
  return out;
}
const add = (list) => list.reduce((sum, x) => { for (const [k, v] of Object.entries(x)) { sum[k] ??= {}; for (const [n, c] of Object.entries(v)) sum[k][n] = (sum[k][n] ?? 0) + c; } return sum; }, {});
const line = ({ follow: f = {}, own: o = {}, none: z = {} }) => `follow-ups ${f.n}: right ${pct((f.right ?? 0) + (f.told ?? 0), f.n)}, wrong ${pct(f.wrong ?? 0, f.n)}, offered ${pct(f.offered ?? 0, f.n)}; own questions ${o.n}: as alone ${pct(o.same ?? 0, o.alone ?? 0)}, wrong ${pct(o.wrong ?? 0, o.n)}; none ${z.n}: answered ${pct(z.wrong ?? 0, z.n)}`;

if (arg('folds')) {
  const skip = (arg('without') ?? 'writer1').split(',');
  const folds = arg('folds').split(',').map((dir) => {
    const weights = openWeights(bytesOf(join(dir, 'reader.bin')));
    const open = makeMatcher({ ...weights, meta: { ...weights.meta, talk: { judge: weights.meta.judge, sure: 0, other: 0, carries: 0 } } });
    const rows = rowsOf(dir, new Map(open.intents.map((x) => [x.id, x])), skip);
    for (const r of rows) {
      useMatcher(open); const [best] = matchQuestion(r.x.text, book, r.memory)?.list ?? []; useMatcher(null);
      r.best = best && !best.no ? { features: best.features, right: !!r.want && (best.id === r.x.id || (r.want.status !== 'declined' && sameAnswer(plain(best.question), r.want))) } : null;
    }
    return { weights, rows };
  });
  const fit = (list) => learn(list.flatMap((f) => f.rows).filter((r) => r.best).map((r) => r.best));
  for (const f of folds) f.judge = folds.length > 1 ? fit(folds.filter((x) => x !== f)) : fit(folds);
  const judge = fit(folds);
  const goal = Number(arg('goal', 0.01));
  let pick = null;
  for (const sure of LEVELS) {
    for (const carries of [0.5]) {
      const got = add(folds.filter((_, i) => arg('only') === null || i === Number(arg('only'))).map((f) => score(f.weights, f.rows, { judge: f.judge, sure, other: OTHER, carries })));
      console.log(`sure ${sure}, carries ${carries}: ${line(got)}`);
      const wrong = ((got.follow.wrong ?? 0) + (got.none?.wrong ?? 0)) / (got.follow.n + (got.none?.n ?? 0));
      const value = (got.follow.right ?? 0) / got.follow.n + got.own.same / got.own.alone;
      if (wrong <= goal && (!pick || value > pick.value)) pick = { sure, carries, value };
    }
  }
  if (!pick) throw new Error(`No level keeps wrong answers under ${goal}`);
  console.log('Chosen:', pick);
  if (arg('into')) writeHead(arg('into'), { talk: { judge: judge.map((x) => Number(x.toFixed(5))), sure: pick.sure, other: OTHER, carries: pick.carries } });
}

if (arg('score')) {
  const m = makeMatcher(openWeights(bytesOf(arg('score'))));
  const c = { first: {}, follow: {}, none: {} }; const seen = [];
  for (const l of readFileSync(arg('talk'), 'utf8').split('\n').filter(Boolean)) {
    let memory = null; let before = '';
    JSON.parse(l).turns.forEach((t, k) => {
      const want = plain(t.means); useMatcher(m); const r = calculate(t.q, book, memory); if (r.memory !== undefined) memory = r.memory;
      // No plain question the rules can read: nothing to compare with.
      const unread = want.status === 'declined' && !want.parts[0].id && ['unclear', 'unknown-words', 'advice'].includes(want.parts[0].code);
      const kind = t.i === 'none' && want.status !== 'answered' ? 'none' : k ? 'follow' : 'first';
      if (kind !== 'none' && unread) return void (before = t.means);
      let mark = markOf(r, kind === 'none' ? null : want); if (mark === 'open') mark = offers(r, want) ? 'offered' : 'neither';
      c[kind][mark] = (c[kind][mark] ?? 0) + 1; c[kind].n = (c[kind].n ?? 0) + 1;
      if (mark === 'wrong' || mark === 'neither') seen.push(`${mark} [${kind}] (${before}) ${t.q} => ${r.readAs ?? ''} ${(r.parts[0].headline ?? r.parts[0].reason).slice(0, 80)} | ${t.means} | ${(r.suggestions ?? []).join(' / ')}`);
      before = t.means;
    });
  }
  for (const [k, v] of Object.entries(c)) console.log(k, v.n, Object.entries(v).filter(([n]) => n !== 'n').map(([n, x]) => `${n} ${pct(x, v.n)}`).join(', '));
  if (process.argv.includes('--show')) console.log(seen.join('\n'));
}
