// How often the matcher is right, end to end: the weights, the slot reading, the
// checks and the calculator together. Usage, from the repo's root:
//   node scripts/ask-reader/evaluate.mjs --weights extension/data/reader.bin [--held <prepare.mjs's folder>/held.json]
//        [--judged questions.json[,more.json]] [--set] [--goal 0.01] [--show]
// --held    wordings of writers that weren't trained on, with the question each stands for
// --judged  questions with expected values, as the blind tests have them ({ id, q, follows, want, values })
// --set     writes the level at which wrong answers stay under --goal into the weights file
import { readFileSync, writeFileSync } from 'node:fs';
import { makeBook, calculate } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, loadReader, unloadReader } from '../../extension/data/reader.js';
import { makeAccount } from '../../test/fixtures/ask-account.mjs';

const arg = (name, or = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);
const file = arg('weights', 'extension/data/reader.bin');
const goal = Number(arg('goal', 0.01));
const bytes = readFileSync(file);
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const weights = openWeights(buffer);
const book = makeBook(makeAccount(new Date(2026, 11, 16, 15).getTime()));
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
const answers = (r) => (r?.status === 'answered' ? JSON.stringify(r.parts.flatMap((p) => p.values.map((v) => `${v.unit}:${typeof v.v === 'number' ? Math.abs(v.v).toFixed(2) : v.v}`)).sort()) + (r.parts.some((p) => p.values.length) ? '' : r.parts.map((p) => p.headline).join()) : null);

/** The table and the best level for a list of { p, right, wrong } among n questions; `ask` those that have an answer. */
function table(rows, n, ask) {
  console.log('  level   answered   right of answered   wrong of all   answerable covered');
  for (const at of [0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.98, 0.99]) {
    const on = rows.filter((x) => x.p >= at);
    const right = on.filter((x) => x.right).length;
    console.log(`  ${at.toFixed(2)}   ${String(on.length).padStart(7)}   ${pct(right, on.length).padStart(17)}   ${pct(on.length - right, n).padStart(12)}   ${pct(right, ask).padStart(18)}`);
  }
}
/** The lowest level that keeps wrong answers under the goal. */
function levelFor(rows, n) {
  const sorted = [...rows].sort((a, b) => b.p - a.p);
  let wrong = 0; let level = 1;
  for (const x of sorted) { wrong += !x.right; if (wrong / n > goal) break; level = x.p; }
  return level;
}

const meta = { ...weights.meta, sure: 0, maybe: 0 };
const open = makeMatcher({ ...weights, meta }); // everything that passes the other checks, whatever its confidence

if (arg('held')) {
  const held = JSON.parse(readFileSync(arg('held'), 'utf8'));
  const by = new Map(open.intents.map((x) => [x.id, x]));
  const rows = []; const lost = {}; let ask = 0; let top = 0; let top3 = 0;
  for (const x of held) {
    const m = open.match(x.text, book, x.about ? { text: x.about } : null);
    if (x.id) ask++;
    const list = m?.list ?? [];
    if (x.id && list[0]?.id === x.id) top++;
    if (x.id && list.slice(0, 3).some((c) => c.id === x.id)) top3++;
    if (m?.status !== 'sure') {
      if (x.id) { const why = !m ? 'blocked' : !list.length ? 'no slot fit' : !list[0].first ? 'the first choice’s slots don’t fit' : list[0].unknown.length ? 'a word that could turn it around' : list[0].unsure ? 'two that could swap' : 'an unread ticker or number'; (lost[why] ??= []).push(`${x.text} [${x.id}] ${list[0]?.id ?? ''} ${list[0]?.unknown ?? ''}`); }
      continue;
    }
    const got = calculate(list[0].question, book);
    if (got.status !== 'answered' && !got.need) { if (x.id) (lost['the calculator declines its own plain question'] ??= []).push(`${x.text} -> ${list[0].question}`); continue; }
    let right = list[0].id === x.id;
    // Another plain question with the same answer isn't a mistake.
    if (!right && x.id) { const it = by.get(x.id); const want = calculate((it.timed && x.place.TIME ? it.timed : it.canonical).replace(/\{([A-Z]+\d?)\}/g, (_, k) => x.place[k] ?? '?'), book); right = answers(want) !== null && answers(want) === answers(got); }
    rows.push({ p: list[0].p, right, x, q: list[0].question, id: list[0].id });
  }
  console.log(`Held out: ${held.length} wordings, ${ask} with an answer. Right question first ${pct(top, ask)}, in the first three ${pct(top3, ask)}`);
  table(rows, held.length, ask);
  const level = levelFor(rows, held.length);
  console.log(`Wrong answers stay under ${goal * 100}% from ${level.toFixed(3)}; the file has ${weights.meta.sure}`);
  console.log('Not answered, whatever the confidence:'); for (const [why, l] of Object.entries(lost).sort((a, b) => b[1].length - a[1].length)) { console.log(`  ${l.length} ${why}`); if (flag('show')) l.slice(0, 25).forEach((s) => console.log(`       ${s}`)); }
  if (flag('show')) { console.log('Wrong, most confident first:'); rows.filter((r) => !r.right).sort((a, b) => b.p - a.p).slice(0, 60).forEach((r) => console.log(`  ${r.p.toFixed(3)} "${r.x.text}"${r.x.about ? ` after "${r.x.about}"` : ''}\n        ${r.x.id} -> ${r.id}: ${r.q}`)); }
  if (flag('set')) {
    const size = new DataView(buffer).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size)));
    head.sure = Math.ceil(level * 1000) / 1000;
    const text = Buffer.from(JSON.stringify(head));
    const lead = Buffer.alloc(8); lead.write('FGR1', 0, 'latin1'); lead.writeUInt32LE(text.length, 4);
    writeFileSync(file, Buffer.concat([lead, text, Buffer.from(buffer, 8 + size)]));
    console.log(`Wrote ${head.sure} to ${file}`);
  }
}

if (arg('judged')) {
  const nums = (v) => (v == null ? [] : typeof v === 'number' ? [v] : typeof v === 'object' ? Object.values(v).flatMap(nums) : []);
  for (const f of arg('judged').split(',')) {
    const qs = JSON.parse(readFileSync(f, 'utf8'));
    const run = () => {
      const memory = {}; const tally = { right: 0, unsure: 0, declined: 0, wrong: 0, suggested: 0 }; const seen = [];
      for (const x of qs) {
        const r = calculate(x.q, book, x.follows ? memory[x.follows] ?? null : null);
        memory[x.id] = r.memory;
        const have = r.parts.flatMap((p) => (p.values ?? []).map((v) => Math.abs(v.v)));
        const want = nums(x.values).map(Math.abs);
        const hit = want.some((v) => have.some((h) => Math.abs(h - v) <= 0.0501));
        const mark = r.status === 'declined' ? 'declined' : x.want === 'decline' ? 'wrong' : !want.length ? 'unsure' : hit ? 'right' : 'wrong';
        tally[mark]++; if (r.status === 'declined' && r.suggestions?.length) tally.suggested++;
        seen.push({ x, mark, r });
      }
      return { tally, seen };
    };
    unloadReader(); const before = run();
    await loadReader(async () => buffer); const after = run();
    console.log(`${f}: ${qs.length} questions, ${qs.filter((x) => x.want === 'answer').length} with an answer\n  rules alone   ${JSON.stringify(before.tally)}\n  with matcher  ${JSON.stringify(after.tally)}`);
    if (flag('show')) after.seen.forEach((s, i) => { if (s.r.readAs) console.log(`  ${s.mark.toUpperCase()} (was ${before.seen[i].mark}) ${s.x.follows ? '(follow-up) ' : ''}"${s.x.q}" -> ${s.r.readAs} | ${s.r.parts[0].headline ?? s.r.parts[0].reason} | wanted: ${s.x.reading} ${JSON.stringify(s.x.values)}`); });
  }
}
