// How often the matcher is right, end to end: the weights, the slot reading, the
// checks and the calculator together. Usage, from the repo's root:
//   node scripts/ask-reader/evaluate.mjs --weights extension/data/reader.bin [--held <prepare.mjs's folder>/held.json]
//        [--judged questions.json[,more.json]] [--set] [--goal 0.01] [--show]
// --held    wordings of writers that weren't trained on, with the question each stands for
// --only    just these of the held-out writers, with commas
// --judged  questions with expected values, as the blind tests have them ({ id, q, follows, want, values })
// --set     writes the level at which wrong answers stay under --goal into the weights file
import { readFileSync, writeFileSync } from 'node:fs';
import { makeBook, calculate } from '../../extension/data/calculator.js';
import { openWeights } from '../../extension/data/reader-net.js';
import { makeMatcher, useMatcher } from '../../extension/data/reader.js';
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
  const only = arg('only')?.split(',');
  const held = JSON.parse(readFileSync(arg('held'), 'utf8')).filter((x) => !only || only.includes(x.who));
  const by = new Map(open.intents.map((x) => [x.id, x]));
  const rows = []; const lost = {}; const rules = { right: 0, wrong: 0, list: [] }; let ask = 0; let left = 0; let top = 0; let top3 = 0; let offered = 0; let offeredRight = 0;
  const lose = (why, x, m) => { (lost[why] ??= []).push(`${x.text} [${x.id}] ${m?.list[0] ? `${m.list[0].p.toFixed(2)} ${m.list[0].id} ${m.list[0].unknown}` : ''}`); };
  for (const x of held) {
    const it = by.get(x.id);
    const plain = it && (it.timed && x.place.TIME ? it.timed : it.canonical);
    // Follow-ups leave a place open: what the question before says goes there, so there's no plain question to compare with.
    const truth = plain && [...plain.matchAll(/\{([A-Z]+\d?)\}/g)].every((m) => x.place[m[1]] != null) ? plain.replace(/\{([A-Z]+\d?)\}/g, (_, k) => x.place[k]) : null;
    if (x.id) ask++;
    useMatcher(null);
    const frame = x.about ? calculate(x.about, book).memory ?? { text: x.about } : null;
    const alone = calculate(x.text, book, frame);
    const want = truth ? answers(calculate(truth, book)) : null;
    if (alone.status !== 'declined') {
      // The rules' own answers: not the matcher's to get right or wrong.
      const ok = x.id && want && answers(alone) === want; rules[ok ? 'right' : 'wrong']++; if (!ok) rules.list.push(`${x.text} [${x.id}] ${alone.parts[0].headline ?? alone.parts[0].reason}`);
      continue;
    }
    if (x.id) left++;
    useMatcher(open);
    const m = open.match(x.text, book, frame);
    const list = m?.list ?? [];
    if (x.id && list[0]?.id === x.id) top++;
    if (x.id && list.slice(0, 3).some((c) => c.id === x.id)) top3++;
    const got = calculate(x.text, book, frame);
    if (!got.readAs) {
      if (x.id) lose(!m ? 'blocked' : !list.length ? 'no slot fit' : !list[0].first ? 'the first choice’s slots don’t fit' : list[0].unknown.length ? 'a word that could turn it around' : list[0].unsure ? 'two that could swap' : m.read.odd.length ? 'an unread ticker or number' : 'refused by the rules, or its plain question is', x, m);
      if (got.suggestions?.length) { offered++; if (x.id && list.some((c) => c.id === x.id && got.suggestions.includes(c.question))) offeredRight++; }
      continue;
    }
    const right = !!x.id && (list[0].id === x.id || (want !== null && want === answers(got)));
    rows.push({ p: list[0].p, right, x, q: got.readAs, id: list[0].id });
  }
  console.log(`Held out: ${held.length} wordings, ${ask} with an answer. The rules answer ${rules.right + rules.wrong}: ${rules.right} the same as the plain question, ${rules.wrong} not.`);
  console.log(`Of the ${left} answerable ones left for the matcher, the right question is first for ${pct(top, left)} and in the first three for ${pct(top3, left)}`);
  table(rows, held.length, left);
  const level = levelFor(rows, held.length);
  console.log(`Wrong answers stay under ${goal * 100}% of all from ${level.toFixed(3)}; the file has ${weights.meta.sure}`);
  console.log('Not answered, whatever the confidence:'); for (const [why, l] of Object.entries(lost).sort((a, b) => b[1].length - a[1].length)) { console.log(`  ${l.length} ${why}`); if (flag('show')) l.slice(0, 40).forEach((s) => console.log(`       ${s}`)); }
  console.log(`  ${offered} of all the unanswered get suggestions, ${offeredRight} with the right one`);
  if (flag('show')) {
    console.log('Wrong, most confident first:'); rows.filter((r) => !r.right).sort((a, b) => b.p - a.p).slice(0, 80).forEach((r) => console.log(`  ${r.p.toFixed(3)} "${r.x.text}"${r.x.about ? ` after "${r.x.about}"` : ''}\n        ${r.x.id} -> ${r.id}: ${r.q}`));
    console.log('Rules, different from the plain question:'); rules.list.slice(0, 80).forEach((s) => console.log(`  ${s}`));
  }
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
    useMatcher(null); const before = run();
    useMatcher(makeMatcher(weights)); const after = run();
    console.log(`${f}: ${qs.length} questions, ${qs.filter((x) => x.want === 'answer').length} with an answer\n  rules alone   ${JSON.stringify(before.tally)}\n  with matcher  ${JSON.stringify(after.tally)}`);
    if (flag('show')) after.seen.forEach((s, i) => { if (s.r.readAs) console.log(`  ${s.mark.toUpperCase()} (was ${before.seen[i].mark}) ${s.x.follows ? '(follow-up) ' : ''}"${s.x.q}" -> ${s.r.readAs} | ${s.r.parts[0].headline ?? s.r.parts[0].reason} | wanted: ${s.x.reading} ${JSON.stringify(s.x.values)}`); });
  }
}
