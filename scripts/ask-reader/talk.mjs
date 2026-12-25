// Conversations: when a question stands by itself, how sure a match has to be
// for one that goes on from the last, and how it all comes out. Usage, from the
// repo's root, after calibrate.mjs has set the levels for first questions:
//   node scripts/ask-reader/talk.mjs --folds <work>/a,<work>/b,<work>/c [--into reader.bin] [--goal 0.01] [--same 0.95]
//   node scripts/ask-reader/talk.mjs --score reader.bin --talk conversations.jsonl [--show]
// Whole conversations are replayed, each through the weights that never saw its
// writer: what is remembered is what the calculator made of the turns before,
// mistakes included. Clean plain questions as the ones before gave a third of
// the wrong answers that real ones do.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculate, sameAnswer } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, matchQuestion, useMatcher } from '../../extension/data/reader.js';
import { book, bytesOf, learn, sureOf, writeHead } from './runs.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const pct = (a, b) => `${a} (${((a / Math.max(b, 1)) * 100).toFixed(1)}%)`;
const linesOf = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const known = new Map();
/** What the rules make of a plain question. */
const plain = (q) => { if (!known.has(q)) { useMatcher(null); known.set(q, calculate(q, book)); } return known.get(q); };
const reason = (r) => r.parts[0].reason?.replace(/^I read this as: “[^”]*” /, '');
const equal = (r, want) => !!want && r.status !== 'declined' && want.status !== 'declined' && sameAnswer(r, want);
/** The same figures, or rightly none. */
const fair = (r, want) => equal(r, want) || (!!want && r.status === 'declined' && want.status === 'declined' && reason(r) === reason(want));
/** 'right', 'told' (the right reason why there is no number), 'wrong', 'offered' (the right one is a button), 'neither', 'none' (rightly not answered). */
function markOf(r, want) {
  if (r.status !== 'declined') return equal(r, want) ? 'right' : 'wrong';
  if (!want) return 'none';
  if (want.status === 'declined' && reason(r) === reason(want)) return 'told';
  return (r.suggestions ?? []).slice(0, 3).some((q) => { const x = plain(q); return x.status === 'declined' ? reason(x) === reason(want) : equal(x, want); }) ? 'offered' : 'neither';
}

/** One writer's conversations through a matcher. */
function replay(m, talks) {
  const out = [];
  for (const { turns } of talks) {
    let memory = null; let before = '';
    turns.forEach((t, k) => {
      const want = plain(t.means); const had = memory;
      useMatcher(m); const r = calculate(t.q, book, memory); if (r.memory !== undefined) memory = r.memory;
      // No plain question the rules can read: nothing to compare with.
      const unread = want.status === 'declined' && !want.parts[0].id && ['unclear', 'unknown-words', 'advice'].includes(want.parts[0].code);
      const kind = t.i === 'none' && want.status !== 'answered' ? 'none' : k ? 'follow' : 'first';
      if (kind === 'none' || !unread) out.push({ kind, t, before, had, r, want: kind === 'none' ? null : want, mark: markOf(r, kind === 'none' ? null : want) });
      before = t.means;
    });
  }
  return out;
}

/** Questions of their own, each after another one of the same writer: what they get, and what they get alone. */
function apart(m, asked) {
  useMatcher(m); const alone = asked.map((q) => calculate(q, book));
  return asked.flatMap((q, i) => {
    const j = (i * 37 + 101) % asked.length;
    if (alone[i].status !== 'answered' || i === j) return [];
    const r = calculate(q, book, alone[j].memory);
    return [{ q, after: asked[j], r, alone: alone[i], same: r.status !== 'declined' && sameAnswer(r, alone[i]) }];
  });
}
const count = (rows) => rows.reduce((c, x) => { c[x.mark] = (c[x.mark] ?? 0) + 1; return c; }, {});
const line = (rows) => ['first', 'follow', 'none'].map((k) => { const x = rows.filter((r) => r.kind === k); return `${k} ${x.length}: ${Object.entries(count(x)).sort().map(([n, v]) => `${n} ${pct(v, x.length)}`).join(', ')}`; }).join('\n  ');

if (arg('folds')) {
  const data = join(dirname(fileURLToPath(import.meta.url)), 'data/talk');
  const folds = arg('folds').split(',').map((dir) => {
    const weights = openWeights(bytesOf(join(dir, 'reader.bin')));
    const held = JSON.parse(readFileSync(join(dir, 'held.json'), 'utf8')).filter((x) => x.who && x.who !== 'writer1');
    const who = [...new Set(held.map((x) => x.who.replace(/^talk-/, '')))].filter((w) => w !== 'writer1' && existsSync(join(data, `${w}.jsonl`)));
    const own = held.filter((x) => x.id && !x.f && !x.about);
    return { m: makeMatcher(weights, { keep: 30000 }), judge: weights.meta.judge, own: weights.meta.talk?.own ?? [0, 2, 1], talks: who.flatMap((w) => linesOf(join(data, `${w}.jsonl`))), asked: own.filter((_, i) => i % Math.ceil(own.length / 700) === 0).map((x) => x.text) };
  });
  // The network's part is the same at every level, and kept.
  const matcher = (f, talk) => { f.m.meta.talk = { other: 0.6, tell: true, ...talk }; return f.m; };
  // What there is to learn from, first by the weights in the file, then by what was learned.
  let set = folds.map((f) => ({ judge: f.judge, own: f.own, sure: 0.96, stands: 0.8 }));
  let learned = null;
  // --learned file: what an earlier run learned, to try other levels only.
  if (arg('learned') && existsSync(arg('learned'))) ({ set, learned } = JSON.parse(readFileSync(arg('learned'), 'utf8')));
  else for (let round = 0; round < 1; round++) {
    const rows = folds.map((f, i) => {
      const m = matcher(f, set[i]); const talks = replay(m, f.talks); const own = []; const match = [];
      for (const { r, t, had, want, kind } of talks) {
        if (!had || kind === 'first') continue;
        useMatcher(m);
        if (r.signs) own.push({ features: r.signs, right: equal(calculate(t.q, book), want) });
        const [best] = matchQuestion(t.q, book, had)?.list ?? [];
        // What follows a question without an answer isn't answered by a match that carries something, so it teaches nothing.
        if (best && !best.no && had.text && !((had.lost || had.missed || had.gap) && best.carried.length)) match.push({ features: best.features, right: fair(plain(best.question), want) });
      }
      for (const x of apart(m, f.asked)) if (x.r.signs) own.push({ features: x.r.signs, right: true });
      return { own, match };
    });
    const fit = (list) => ({ own: learn(list.flatMap((x) => x.own)), judge: learn(list.flatMap((x) => x.match)) });
    set = rows.map((x) => ({ ...set[0], ...fit(rows.filter((y) => y !== x)) }));
    learned = fit(rows);
    console.log(`Round ${round + 1}: ${rows.flatMap((x) => x.own).length} that may stand by themselves, ${rows.flatMap((x) => x.match).length} matches`);
    // How well each fold's are told apart by what the others taught.
    for (const stands of [0.7, 0.8, 0.9, 0.95, 0.97]) { const got = rows.flatMap((x, i) => x.own.map((y) => ({ y, p: sureOf(set[i].own, y.features) }))); const yes = got.filter((x) => x.p >= stands); console.log(`  stands ${stands}: ${pct(yes.filter((x) => x.y.right).length, got.filter((x) => x.y.right).length)} of the right ones, ${pct(yes.filter((x) => !x.y.right).length, got.filter((x) => !x.y.right).length)} of the wrong ones`); }
    for (const sure of [0.8, 0.85, 0.9, 0.93, 0.96]) { const yes = rows.flatMap((x, i) => x.match.map((y) => ({ y, p: sureOf(set[i].judge, y.features) }))).filter((x) => x.p >= sure); console.log(`  sure ${sure}: ${yes.length} matches, ${pct(yes.filter((x) => !x.y.right).length, yes.length)} wrong`); }
  }
  if (arg('learned')) writeFileSync(arg('learned'), JSON.stringify({ set, learned }));
  const goal = Number(arg('goal', 0.01)); const least = Number(arg('same', 0.95));
  const list = (name, or) => (arg(name) ?? or).split(',').map(Number);
  let pick = null;
  for (const stands of list('stands', '0.8,0.9,0.95')) for (const sure of list('sure', '0.96,0.98')) {
    const got = folds.map((f, i) => { const m = matcher(f, { ...set[i], stands, sure }); return { rows: replay(m, f.talks), apart: apart(m, f.asked) }; });
    const rows = got.flatMap((x) => x.rows); const own = got.flatMap((x) => x.apart); const follow = rows.filter((x) => x.kind === 'follow'); const c = count(follow);
    const wrong = (c.wrong ?? 0) / follow.length; const same = own.filter((x) => x.same).length / own.length;
    console.log(`stands ${stands}, sure ${sure}: questions of their own as alone ${pct(own.filter((x) => x.same).length, own.length)}, answered differently ${own.filter((x) => !x.same && x.r.status !== 'declined').length}\n  ${line(rows)}`);
    if (process.argv.includes('--show')) { for (const x of rows) if (x.mark === 'wrong') console.log(`WRONG [${x.kind}] (${x.before}) ${x.t.q} => ${x.r.kind} ${x.r.readAs ?? ''} ${x.r.parts[0].headline?.slice(0, 70)} | ${x.t.means} | ${x.r.stands?.toFixed(3)}`); for (const x of own) if (!x.same) console.log(`APART (${x.after}) ${x.q} => ${x.r.kind} ${x.r.parts[0].headline?.slice(0, 60) ?? (x.r.suggestions ?? []).join(' / ')} | ${x.alone.parts[0].headline.slice(0, 60)} | ${x.r.stands?.toFixed(3)}`); }
    if (wrong <= goal && same >= least && (!pick || c.right > pick.right)) pick = { stands, sure, right: c.right };
  }
  if (!pick) throw new Error(`No level keeps wrong answers under ${goal} with ${least} of the questions of their own as alone`);
  console.log('Chosen:', pick);
  const round = (w) => w.map((x) => Number(x.toFixed(5)));
  if (arg('into')) writeHead(arg('into'), { talk: { judge: round(learned.judge), own: round(learned.own), sure: pick.sure, stands: pick.stands, other: 0.6 } });
}

if (arg('score')) {
  const m = makeMatcher(openWeights(bytesOf(arg('score'))));
  const rows = replay(m, linesOf(arg('talk')));
  console.log(`  ${line(rows)}`);
  if (process.argv.includes('--show')) for (const x of rows) if (x.mark === 'wrong' || x.mark === 'neither') console.log(`${x.mark} [${x.kind}] (${x.before}) ${x.t.q} => ${x.r.readAs ?? ''} ${(x.r.parts[0].headline ?? x.r.parts[0].reason).slice(0, 80)} | ${x.t.means} | ${(x.r.suggestions ?? []).join(' / ')}`);
}
