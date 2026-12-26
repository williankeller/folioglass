// How often the shipped matcher is right, on wordings that had no part in making
// it. Usage, from the repo's root:
//   node scripts/ask-reader/evaluate.mjs --held <prepare.mjs's folder>/held.json [--weights extension/data/reader.bin] [--show]
//   node scripts/ask-reader/evaluate.mjs --judged questions.json[,more.json] [--show]
// --judged takes questions with expected values, as the blind tests have them:
// { id, q, follows, want: 'answer' | 'decline', values }.
import { readFileSync } from 'node:fs';
import { calculate } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, useMatcher } from '../../extension/data/reader.js';
import { book, bytesOf, runAll, secondLook, summary, table } from './runs.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const show = process.argv.includes('--show');
const file = arg('weights', 'extension/data/reader.bin');
const weights = openWeights(bytesOf(file));
const { judge, sure: level, doubt = { other: 1.01 } } = weights.meta;
const pct = (a, b) => `${a} (${((a / Math.max(b, 1)) * 100).toFixed(1)}%)`;

if (arg('held')) {
  const rows = runAll(file, JSON.parse(readFileSync(arg('held'), 'utf8')).filter((x) => !x.new && !x.plain));
  const sure = (r) => 1 / (1 + Math.exp(-judge.reduce((s, w, i) => s + w * r.features[i], 0)));
  console.log(summary(rows)); console.log(table(rows, sure));
  const ask = rows.filter((r) => r.x.id); const none = rows.filter((r) => !r.x.id);
  const on = rows.filter((r) => r.stage === 'matcher' && sure(r) >= level);
  console.log(`At the level in the file, ${level}:`);
  for (const [name, list] of [['first questions', ask.filter((r) => !r.x.f)], ['follow-ups', ask.filter((r) => r.x.f)]]) {
    const rules = list.filter((r) => r.stage === 'rules' && r.right).length; const more = list.filter((r) => on.includes(r) && r.right).length;
    console.log(`  ${list.length} ${name} with an answer: rules right on ${pct(rules, list.length)}, matcher on ${more} more, together ${pct(rules + more, list.length)}; matcher wrong on ${list.filter((r) => on.includes(r) && !r.right).length}`);
  }
  const look = secondLook(rows, sure, doubt); const n = rows.length;
  console.log(`  A second look at the rules' answers: ${pct(look.lost, look.right)} of the right ones offered instead, ${pct(look.caught, look.wrong)} of the different ones, ${pct(look.stopped, look.none)} of those that should have none`);
  console.log(`  Not right, rules and matcher together: before ${pct(look.wrong + look.none + on.filter((r) => !r.right).length, n)}, after ${pct(look.wrong - look.caught + look.none - look.stopped + on.filter((r) => !r.right).length, n)} of all`);
  console.log(`  Counted as before round 2 (the rules' whole answer the same as the plain question's): first questions right ${pct(ask.filter((r) => !r.x.f && (r.stage === 'rules' ? r.exact : on.includes(r) && r.right)).length, ask.filter((r) => !r.x.f).length)}`);
  const quiet = ask.filter((r) => r.stage !== 'rules' && !on.includes(r));
  console.log(`  ${none.length} without an answer: matcher answers ${pct(none.filter((r) => on.includes(r)).length, none.length)}`);
  console.log(`  Wrong answers from the matcher: ${pct(on.filter((r) => !r.right).length, rows.length)} of all, ${pct(on.filter((r) => !r.right).length, on.length)} of its answers`);
  console.log(`  Of ${quiet.length} it leaves unanswered, the right question is among its first three for ${pct(quiet.filter((r) => r.list?.slice(0, 3).some((c) => c.id === r.x.id)).length, quiet.length)}`);
  // Question in, right number out: the numbers have to be the plain question's, so where it has none (a page that wasn't read, a day before the first one saved) or a follow-up leaves a place open, there is nothing to compare.
  const can = ask.filter((r) => (r.stage === 'rules' ? !r.unknown : r.stage === 'no' || r.compared));
  const right = can.filter((r) => (r.stage === 'rules' ? r.right : on.includes(r) && r.same && r.numbers)).length;
  console.log(`  Question in, right numbers out: ${pct(right, can.length)} of the answerable ones that can be compared; ${on.filter((r) => r.right && !r.numbers).length} more are read right and told why there is no number`);
  if (show) for (const r of on.filter((r) => !r.right).sort((a, b) => sure(b) - sure(a))) console.log(`${sure(r).toFixed(3)} [${r.x.kind ?? r.x.who}] "${r.x.text}"${r.x.about ? ` after "${r.x.about}"` : ''}\n        ${r.x.id} -> ${r.question}`);
}

const nums = (v) => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(nums) : []);
const load = async (f) => { const x = /\.mjs$/.test(f) ? (await import(new URL(f, `file://${process.cwd()}/`))).QUESTIONS : JSON.parse(readFileSync(f, 'utf8')); return Array.isArray(x) ? x : x.questions; };
for (const f of arg('judged')?.split(',') ?? []) {
  const qs = await load(f);
  const run = (matcher) => {
    useMatcher(matcher);
    const memory = {}; const tally = { right: 0, wrong: 0, 'not checked': 0, declined: 0 }; const seen = [];
    for (const x of qs) {
      const r = calculate(x.q, book, x.follows ? memory[x.follows] ?? null : null); memory[x.id] = r.memory;
      const have = r.parts.flatMap((p) => (p.values ?? []).map((v) => Math.abs(v.v))); const want = nums(x.values).map(Math.abs);
      const mark = r.status === 'declined' ? 'declined' : x.want === 'decline' ? 'wrong' : !want.length ? 'not checked' : want.some((v) => have.some((h) => Math.abs(h - v) <= 0.0501)) ? 'right' : 'wrong';
      tally[mark]++; seen.push({ x, mark, r });
    }
    return { tally, seen };
  };
  const [before, after] = [run(null), run(makeMatcher(weights))]; useMatcher(null);
  console.log(`${f}: ${qs.length} questions, ${qs.filter((x) => x.want === 'answer').length} with an answer (right: one of the expected values is in the answer)\n  rules alone   ${JSON.stringify(before.tally)}\n  with matcher  ${JSON.stringify(after.tally)}`);
  const taken = after.seen.filter((s, i) => s.r.status === 'declined' && before.seen[i].r.status !== 'declined');
  console.log(`  Answered by the rules, offered after a second look: ${taken.length}`); for (const s of taken) console.log(`    "${s.x.q}" -> ${s.r.suggestions?.join(' / ')}`);
  if (show) after.seen.forEach((s, i) => { if (s.r.readAs) console.log(`  ${s.mark.toUpperCase()} (was ${before.seen[i].mark})${s.x.follows ? ' follow-up' : ''} "${s.x.q}" -> ${s.r.readAs} | ${(s.r.parts[0].headline ?? s.r.parts[0].reason).slice(0, 140)} | wanted: ${s.x.reading} ${JSON.stringify(s.x.values)}`); });
}
