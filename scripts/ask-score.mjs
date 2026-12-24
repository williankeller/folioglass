// Scores Ask's calculator on questions with known answers: right, wrong or
// declined, counted separately, because a wrong answer is the one that matters.
//   node scripts/ask-score.mjs [--all]     our 60 questions
//   node scripts/ask-score.mjs --cases     questions that once got a wrong answer, on awkward accounts

import { pathToFileURL } from 'node:url';
import { calculate, makeBook } from '../extension/data/calculator.js';

const near = (v, x, unit) => (unit === '$' ? Math.abs(v - x) < 0.006 : unit === '%' ? Math.abs(v - x) <= 0.0501 : Math.abs(v - x) < 1e-4);
const KIND = { $: 'usd', '%': 'pct', n: 'count' };

/**
 * One answer against what was expected. The sign counts for dollars and
 * percents, except that "$327.60 short" may be given as a positive amount when
 * the headline says which way it goes (values carry the sign).
 */
export function grade(expect, got) {
  if (expect.status === 'declined') return got.status === 'answered' ? 'wrong' : 'right';
  if (got.status === 'declined') return 'declined';
  const parts = got.parts.filter((p) => p.status === 'answered');
  const values = parts.flatMap((p) => p.values);
  const text = parts.map((p) => p.headline).join(' ');
  const ok = expect.values.every((x, i) => values.some((v) => (v.unit === KIND[expect.units[i]] || (expect.units[i] === '%' && v.unit === 'count')) && near(v.v, x, expect.units[i])))
    && expect.text.every((t) => text.toLowerCase().includes(t.toLowerCase()));
  if (ok) return 'right';
  return got.status === 'partial' ? 'declined' : 'wrong';
}

export function score(questions, account) {
  const book = makeBook(account);
  return questions.map((x) => { const got = calculate(x.q, book); return { ...x, got, mark: grade(x.expect, got) }; });
}

/** Marks one case from ask-cases.json: 'right', 'wrong' or 'declined' (an answer was wanted). */
export function markCase(x, got) {
  const parts = got.parts.filter((p) => p.status === 'answered');
  if (x.want === 'decline') return parts.length ? 'wrong' : 'right';
  if (got.status === 'declined') return x.declineOk ? 'right' : 'declined';
  const text = parts.map((p) => p.headline).join(' ');
  if (x.match && !new RegExp(x.match, 'i').test(text)) return 'wrong';
  if (x.not && new RegExp(x.not, 'i').test(text)) return 'wrong';
  const values = parts.flatMap((p) => p.values.map((v) => Math.abs(v.v)));
  const ok = (x.values ?? []).every((v) => values.some((y) => Math.abs(y - Math.abs(v)) <= (x.tolerance ?? 0.051)));
  return ok ? 'right' : got.status === 'partial' ? 'declined' : 'wrong';
}

/** Every case with its result. `follows` is asked first, for questions that lean on the answer before. */
export function runCases(cases, variants) {
  const books = new Map();
  return cases.map((x) => {
    if (!books.has(x.account)) books.set(x.account, makeBook(variants[x.account]()));
    const book = books.get(x.account);
    const got = calculate(x.q, book, x.follows ? calculate(x.follows, book).memory : null);
    return { ...x, got, mark: markCase(x, got) };
  });
}

if (process.argv.includes('--cases') && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { V } = await import('../test/fixtures/ask-variants.mjs');
  const { default: cases } = await import('../test/fixtures/ask-cases.json', { with: { type: 'json' } });
  const rows = runCases(cases, V);
  for (const r of rows) if (r.mark !== 'right') console.log(`${r.mark.toUpperCase().padEnd(8)} #${r.finding ?? '-'} (${r.account}) ${r.follows ? `${r.follows} → ` : ''}${r.q}\n         ${r.got.parts.map((p) => `[${p.id ?? ''}] ${p.headline ?? p.reason}`).join(' | ')}\n         want: ${r.want} ${(r.values ?? []).join(', ')} ${r.match ? `match ${r.match}` : ''} ${r.not ? `not ${r.not}` : ''}`);
  console.log(`\n${rows.filter((r) => r.mark === 'right').length} right, ${rows.filter((r) => r.mark === 'wrong').length} wrong, ${rows.filter((r) => r.mark === 'declined').length} declined, of ${rows.length}`);
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { QUESTIONS, NOW } = await import('../test/fixtures/ask-60.mjs');
  const { makeAccount } = await import('../test/fixtures/ask-account.mjs');
  const rows = score(QUESTIONS, makeAccount(NOW));
  for (const r of rows) {
    if (r.mark === 'right' && !process.argv.includes('--all')) continue;
    console.log(`${r.mark.toUpperCase().padEnd(8)} ${r.id}: ${r.q}\n         expected ${r.expect.status === 'declined' ? 'a decline' : `${r.expect.values.join(', ')} ${r.expect.text.join(', ')}`}\n         got ${r.got.parts.map((p) => `[${p.id ?? ''}] ${p.headline ?? p.reason}`).join(' | ')}`);
  }
  const n = (m) => rows.filter((r) => r.mark === m).length;
  console.log(`\n${n('right')} right, ${n('wrong')} wrong, ${n('declined')} declined, of ${rows.length}`);
  process.exitCode = n('wrong') ? 1 : 0;
}
