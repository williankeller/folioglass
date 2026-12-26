// How sure the matcher has to be, learned and chosen on real sessions: people who
// asked first and were labelled afterwards. Each set goes through weights that
// never saw it, by judges learned from the other folds. Usage, from the repo's root:
//   node scripts/ask-reader/natural.mjs --folds "<work>/a=attack3+writer2,<work>/b=attack4+writer3" [--into reader.bin]
//        [--learned file] [--first 0.9,0.94] [--stands 0.8,0.9] [--sure 0.9,0.95] [--show wrong] [--new 0.007] [--follow 0.015] [--none 0.04]
//   node scripts/ask-reader/natural.mjs --score reader.bin --set sessions.jsonl [--show wrong,neither]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { calculate } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, matchQuestion, useMatcher } from '../../extension/data/reader.js';
import { book, bytesOf, learn, sureOf, writeHead } from './runs.mjs';
import { count, fits, groupOf, plain, replay, sessionsOf, table } from './sessions.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const here = new URL('.', import.meta.url).pathname;
const said = (r) => (r.parts[0].headline ?? r.parts[0].reason ?? '').slice(0, 110);
/** What goes between threads: no answers, only what came of them. */
const brief = (rows) => rows.map(({ t, k, had, before, r, mark }) => ({ t: { q: t.q, kind: t.kind, i: t.i, means: t.means, plain: t.plain, key: t.key }, k, before: before?.q ?? null, mark, how: r.guarded ? 'matched past the guard' : r.guardedAs ? 'guarded' : r.kind ?? null, readAs: r.readAs ?? null, said: said(r), offers: r.suggestions ?? [], stands: r.stands ?? null, sure: r.best?.sure ?? null, best: r.best?.question ?? null, no: r.best?.no ?? null, lost: !!(had?.lost || had?.missed || had?.gap), text: had?.text ?? null, supposed: !!had?.supposed, from: t.set, status: r.status, ruled: r.ruled ? { status: r.ruled.status, kind: r.ruled.kind ?? null, restated: r.ruled.parts[0].restated ?? null, right: r.ruled.status !== 'declined' && fits(r.ruled, t) } : null, agree: r.agree ?? null, seconded: r.alone ?? null, own: r.own ? { status: r.own.status, readAs: !!r.own.readAs, right: r.own.status !== 'declined' && fits(r.own, t) } : null, signs: r.signs ?? null, list: (r.list ?? []).map((x) => ({ q: x.question, sure: x.sure, no: x.no, carried: x.carried, right: fits(plain(x.question), t) })), firstRight: !!r.suggestions?.length && fits(plain(r.suggestions[0]), t), holding: had?.sym ?? null, bestRight: !!r.best && (t.plain.includes(r.best.question) || fits(plain(r.best.question), t)) }));

/** Everything there is to learn from the sets of one fold. */
function rowsToLearn(m, sessions) {
  const alone = []; const own = []; const match = [];
  const good = (q, t) => { const x = plain(q); return fits(x, t) || (x.status === 'declined' && t.plain.includes(q)); };
  for (const x of replay(m, sessions)) {
    const { t, had, r } = x;
    useMatcher(m);
    if (t.kind !== 'follow') { const [best] = matchQuestion(t.q, book)?.list ?? []; if (best && !best.no) alone.push({ features: best.features, right: good(best.question, t) }); }
    if (!had) continue;
    if (r.signs) { useMatcher(m); own.push({ features: r.signs, right: fits(calculate(t.q, book), t) }); }
    useMatcher(m);
    const [best] = matchQuestion(t.q, book, had)?.list ?? [];
    if (best && !best.no && had.text && !((had.lost || had.missed || had.gap) && best.carried.length)) match.push({ features: best.features, right: good(best.question, t) });
  }
  return { alone, own, match };
}

if (!isMainThread) {
  const m = makeMatcher(openWeights(bytesOf(join(workerData.dir, 'reader.bin'))), { keep: 40000 });
  const sessions = workerData.sets.flatMap((s) => sessionsOf(join(here, 'data/natural', `${s}.jsonl`)));
  parentPort.on('message', ({ op, meta }) => {
    Object.assign(m.meta, meta);
    parentPort.postMessage(op === 'learn' ? rowsToLearn(m, sessions) : brief(replay(m, sessions, { press: workerData.press })));
  });
} else if (arg('score')) {
  const rows = replay(makeMatcher(openWeights(bytesOf(arg('score')))), sessionsOf(arg('set')));
  console.log(table(rows));
  for (const x of brief(rows)) if ((arg('show') ?? '').split(',').includes(x.mark)) print(x);
} else {
  const folds = arg('folds').split(',').map((x) => { const [dir, sets] = x.split('='); return { dir, sets: sets.split('+') }; });
  for (const f of folds) f.worker = new Worker(fileURLToPath(import.meta.url), { workerData: { dir: f.dir, sets: f.sets, press: process.argv.includes('--press') } });
  const ask = (f, message) => new Promise((ok, no) => { f.worker.once('message', ok); f.worker.once('error', no); f.worker.postMessage(message); });
  const shipped = openWeights(bytesOf(join(here, '../../extension/data/reader.bin'))).meta;
  // Something to start from: what the shipped file learned before, or next to nothing for a new one.
  const start = { judge: shipped.judge ?? null, sure: 0.95, doubt: shipped.doubt ?? { other: 0.95 }, talk: { ...(shipped.talk ?? { judge: null, own: [0, 2, 1], sure: 0.9, stands: 0.8, other: 0.6 }), tell: true } };
  let set; let learned;
  if (arg('learned') && existsSync(arg('learned'))) ({ set, learned } = JSON.parse(readFileSync(arg('learned'), 'utf8')));
  else {
    const rows = await Promise.all(folds.map((f) => ask(f, { op: 'learn', meta: start })));
    const fit = (list) => ({ first: learn(list.flatMap((x) => x.alone)), own: learn(list.flatMap((x) => x.own)), judge: learn(list.flatMap((x) => x.match)) });
    set = rows.map((x) => fit(rows.filter((y) => y !== x || rows.length === 1)));
    learned = fit(rows);
    for (const [name, key] of [['alone', 'first'], ['own', 'own'], ['match', 'judge']]) {
      const got = rows.flatMap((x, i) => x[name].map((y) => ({ right: y.right, p: sureOf(set[i][key], y.features) })));
      console.log(`${name}: ${got.length}, ${got.filter((x) => x.right).length} right`);
      for (const at of [0.7, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97]) { const yes = got.filter((x) => x.p >= at); console.log(`  at ${at}: ${((yes.filter((x) => x.right).length / got.filter((x) => x.right).length) * 100).toFixed(1)}% of the right ones, ${yes.filter((x) => !x.right).length} wrong (${((yes.filter((x) => !x.right).length / Math.max(yes.length, 1)) * 100).toFixed(1)}%)`); }
    }
    if (arg('learned')) writeFileSync(arg('learned'), JSON.stringify({ set, learned }));
  }
  const list = (name, or) => (arg(name) ?? or).split(',').map(Number);
  const metaOf = (x, l) => ({ judge: x.first, sure: l.first, close: 0.86, doubt: { other: l.doubt }, talk: { judge: x.judge, own: x.own, sure: l.sure, stands: l.stands, wary: l.wary, other: 0.6 } });
  let pick = null;
  for (const first of list('first', '0.9')) for (const stands of list('stands', '0.85')) for (const sure of list('sure', '0.93')) for (const wary of list('wary', '0')) for (const doubt of list('doubt', String(shipped.doubt?.other ?? 0.95))) {
    const l = { first, stands, sure, wary, doubt };
    const rows = (await Promise.all(folds.map((f) => { f.whole = f.dir.endsWith('final'); const meta = metaOf(arg('learned') && f.whole ? learned : set[folds.filter((x) => !x.dir.endsWith('final')).indexOf(f)], l); meta.talk.tell = true; return ask(f, { op: 'replay', meta }); }))).flatMap((x) => x.map((y) => ({ ...y, set: y.from })));
    const share = (kind, what, of = kind) => { const x = rows.filter((r) => groupOf(r) === of); return (count(x)[what] ?? 0) / x.length; };
    console.log(`first ${first}, stands ${stands}, sure ${sure}, wary ${wary}, doubt ${doubt}`);
    // Each group of sets by itself: the weights that ship on the sets they never saw, and the folds on theirs.
    const parts = arg('parts') ? [...new Set(rows.map((x) => x.set))].map((n) => [n, rows.filter((x) => x.set === n)]) : [['', rows]];
    for (const [name, x] of parts) { if (name) console.log(` ${name}`); console.log(table(x)); }
    const firsts = rows.filter((r) => groupOf(r) === 'new'); for (const [name, x] of [['first in a session', firsts.filter((r) => !r.k)], ['later', firsts.filter((r) => r.k)]]) { const c = count(x); console.log(`    new, ${name} ${x.length}: right ${((((c.right ?? 0) + (c.told ?? 0) + (c.fair ?? 0)) / x.length) * 100).toFixed(1)}%, wrong ${c.wrong ?? 0} (${(((c.wrong ?? 0) / x.length) * 100).toFixed(1)}%)`); }
    if (arg('dump')) writeFileSync(arg('dump'), JSON.stringify(rows));
    for (const x of rows) if ((arg('show') ?? '').split(',').includes(x.mark)) print(x);
    const value = share('new', 'right') + share('new', 'fair') + share('follow', 'right') + share('follow', 'fair');
    if (share('new', 'wrong') <= Number(arg('new', 0.007)) && share('follow', 'wrong') <= Number(arg('follow', 0.015)) && share('none', 'wrong') <= Number(arg('none', 0.04)) && (!pick || value > pick.value)) pick = { ...l, value };
  }
  console.log('Chosen:', pick);
  const round = (w) => w.map((x) => Number(x.toFixed(5)));
  if (pick && arg('into')) writeHead(arg('into'), metaOf({ first: round(learned.first), own: round(learned.own), judge: round(learned.judge) }, pick));
  for (const f of folds) await f.worker.terminate();
}
function print(x) { console.log(`${x.mark.toUpperCase()} [${groupOf(x)}] (${x.before ?? ''}) ${x.t.q} => ${x.how ?? ''} ${x.readAs ?? ''} :: ${x.said} | ${x.t.means.slice(0, 90)} | ${x.t.plain[0] ?? ''} | ${x.stands?.toFixed(2) ?? ''} ${x.sure?.toFixed(2) ?? ''}${x.offers.length ? ` | ${x.offers.join(' / ')}` : ''}`); }
