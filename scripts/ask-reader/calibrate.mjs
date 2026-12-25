// Learns how sure to be of a match, from writers each left out in turn, and sets
// the level for an answer. Usage, from the repo's root:
//   node scripts/ask-reader/calibrate.mjs --folds <work2>,<work3>,... [--into reader.bin] [--goal 0.005] [--show]
// Each folder has a reader.bin that never saw its held.json (prepare.mjs --hold, train.py).
// The level that is written comes from judging every writer with weights learned on the others.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { runAll, summary, table, levelFor, doubtLevels, secondLook, bytesOf } from './runs.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const goal = Number(arg('goal', 0.005));
const folds = arg('folds').split(',').map((dir) => {
  // The run takes minutes: kept next to its weights, and thrown away with --again.
  const kept = join(dir, 'runs.json');
  if (existsSync(kept) && !process.argv.includes('--again')) return JSON.parse(readFileSync(kept, 'utf8'));
  const skip = (arg('without') ?? '').split(',');
  const rows = runAll(join(dir, 'reader.bin'), JSON.parse(readFileSync(join(dir, 'held.json'), 'utf8')).filter((x) => !skip.includes(x.who)));
  writeFileSync(kept, JSON.stringify(rows));
  return rows;
});

const sig = (z) => 1 / (1 + Math.exp(-z));
const dot = (w, x) => w.reduce((s, a, i) => s + a * x[i], 0);
/** Logistic regression, by Newton's method, with a little weight decay. */
function learn(rows) {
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

const pool = [];
folds.forEach((rows, k) => {
  const judge = learn(folds.filter((_, j) => j !== k).flat().filter((r) => r.stage === 'matcher'));
  for (const r of rows) { if (r.stage === 'matcher') r.sure = sig(dot(judge, r.features)); if (r.look?.features) r.look.sure = sig(dot(judge, r.look.features)); pool.push(r); }
});
const judge = learn(folds.flat().filter((r) => r.stage === 'matcher'));
console.log(summary(pool)); console.log(table(pool, (r) => r.sure));
const level = levelFor(pool, (r) => r.sure, goal);
console.log(`Each fold at ${level.toFixed(3)}:`);
for (const rows of folds) for (const who of new Set(rows.filter((r) => r.x.id).map((r) => r.x.who))) { const all = rows.filter((r) => r.x.who === who); const first = all.filter((r) => !r.x.f); const on = all.filter((r) => r.stage === 'matcher' && r.sure >= level); console.log(`  ${who}: ${on.length} answered, ${on.filter((r) => !r.right).length} wrong of ${all.length}; first questions read right ${((first.filter((r) => (r.stage === 'rules' || on.includes(r)) && r.right).length / first.length) * 100).toFixed(1)}%, by the rules alone ${((first.filter((r) => r.stage === 'rules' && r.right).length / first.length) * 100).toFixed(1)}%`); }
const doubt = doubtLevels(pool, (r) => r.sure, Number(arg('lose', 0.0015)));
console.log('A second look at what the rules answer, from', doubt, secondLook(pool, (r) => r.sure, doubt));
console.log('Weights:', judge.map((x) => x.toFixed(3)).join(' '));
if (process.argv.includes('--show')) for (const r of pool.filter((r) => r.stage === 'matcher' && !r.right).sort((a, b) => b.sure - a.sure).slice(0, 150)) console.log(`${r.sure.toFixed(3)} [${r.x.who}${r.x.kind ? ` ${r.x.kind}` : ''}] "${r.x.text}"\n        ${r.x.id} -> ${r.question}`);
if (arg('into')) {
  const file = arg('into'); const buffer = bytesOf(file); const size = new DataView(buffer).getUint32(4, true);
  const head = { ...JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))), judge: judge.map((x) => Number(x.toFixed(5))), sure: Math.ceil(level * 1000) / 1000, doubt };
  const text = Buffer.from(JSON.stringify(head)); const lead = Buffer.alloc(8); lead.write('FGR1', 0, 'latin1'); lead.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([lead, text, Buffer.from(buffer, 8 + size)]));
  console.log(`Wrote the weights and the level ${head.sure} to ${file}`);
}
