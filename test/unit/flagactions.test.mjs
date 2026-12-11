// Flag actions: dismissing, Look into it facts and considerations (made-up numbers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dismissRecord, isDismissed, pruneDismissed, lookFacts, lookDraft, askQuestion } from '../../extension/data/flagactions.js';
import { parseHome, analyze, flagsFor, checkAgainstFacts } from '../../extension/data/portfolio.js';
import { targetPlan, targetFlags } from '../../extension/data/extras.js';

const DAY = 86400e3;
const now = new Date(2026, 11, 10, 15, 0).getTime();
const analysis = analyze(parseHome({
  url: 'x', value: '$1,000.00', today: null, todayDirection: null, buyingPower: '$5.00',
  rows: [
    { href: '/stocks/ZZZ?source=lists_section_position', text: 'ZZZ\n10 shares\n$60.00\n-6.50%' },
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n0.5 shares\n$600.00\n-1.00%' },
    { href: '/crypto/BTC', text: 'BTC\n0.004\n$50,000.00\n-3.00%' },
  ],
}));
const flags = flagsFor(analysis);
const byId = Object.fromEntries(flags.map((f) => [f.id, f]));

test('flags carry stable ids, subjects and measures', () => {
  assert.ok(byId['concentration:ZZZ'] && byId['concentration:ZZZ'].symbol === 'ZZZ');
  assert.ok(byId['drop:ZZZ'] && byId['drop:ZZZ'].measure === 6.5);
  assert.ok(byId['crypto-share']);
});

test('dismiss hides for 7 days, comes back early only if clearly worse', () => {
  const f = byId['concentration:ZZZ'];
  const rec = { [f.id]: dismissRecord(f, now) };
  assert.equal(isDismissed(f, rec, now + DAY), true);
  assert.equal(isDismissed(f, rec, now + 8 * DAY), false, 'expired');
  assert.equal(isDismissed({ ...f, measure: f.measure * 1.1 }, rec, now + DAY), true, 'a bit worse: still hidden');
  assert.equal(isDismissed({ ...f, measure: f.measure * 1.5 }, rec, now + DAY), false, 'clearly worse: back');
  const ev = { id: 'earnings:KO', kind: 'event', measure: -10 };
  const evRec = { [ev.id]: dismissRecord(ev, now) };
  assert.equal(isDismissed({ ...ev, measure: -2 }, evRec, now + DAY), true, 'events have no "worse"');
  assert.deepEqual(Object.keys(pruneDismissed({ a: { until: now - 1 }, b: { until: now + 1 } }, now)), ['b']);
});

test('Look into it: facts and considerations for a holding, never trade instructions', () => {
  const detail = {
    position: { total_return: { amount: -40, pct: -6.25 }, average_cost: 64 },
    key_stats: { low52: 58, high52: 90 },
    next_earnings: { date: '2026-12-14', timing: 'After-Hours' },
    income_received: { this_year: 1.2 },
    news: [{ source: 'Example Wire', age: '2h', headline: 'ZZZ slips' }],
  };
  const look = lookFacts(byId['concentration:ZZZ'], { analysis, detail, now });
  assert.ok(look.facts.some((f) => /^ZZZ is \d+\.\d% of your portfolio, worth \$600\.00\.$/.test(f)));
  assert.ok(look.facts.some((f) => /total return on ZZZ is −\$40\.00 \(−6\.3%\), at an average cost of \$64\.00/.test(f)));
  assert.ok(look.facts.some((f) => /Next earnings: Mon, Dec 14, after-hours\./.test(f)));
  assert.ok(look.considerations.some((c) => /moves your whole account about/.test(c)));
  assert.ok(look.considerations.some((c) => /near the bottom of its 52-week range/.test(c)));
  assert.ok(look.considerations.some((c) => /decision made right before earnings/.test(c)));
  assert.equal(look.headlines.length, 1);
  const draft = lookDraft(look);
  assert.doesNotMatch(draft, /\b(buy|sell) (it|ZZZ|more|now)\b/i, 'no trade instructions');
  assert.deepEqual(checkAgainstFacts(draft, [...look.facts, ...look.considerations, look.nextStep], ['ZZZ', 'VOO', 'BTC']).problems, []);
});

test('Look into it for a target flag uses the plan arithmetic', () => {
  const plan = targetPlan(analysis, { ETFs: 50, Stocks: 30, Crypto: 10, Cash: 10 });
  const f = targetFlags(plan).find((x) => x.group === 'ETFs');
  const look = lookFacts(f, { analysis, plan, now });
  assert.match(look.facts.join(' '), /ETFs is \d+\.\d% of your portfolio now, against your 50% target\. Getting back to target would take about \$\d+\.\d\d more in ETFs\./);
  assert.match(look.considerations[0], /new deposits to ETFs/);
});

test('Ask about it starts with a question that fits the flag', () => {
  assert.equal(askQuestion(byId['drop:ZZZ']), 'Why did ZZZ drop today?');
  assert.match(askQuestion(byId['crypto-share']), /^Crypto is .* What should I consider\?$/);
});

test('tiny positions: look-through says how much your funds already hold (code, not opinion)', async () => {
  const { lookThrough } = await import('../../extension/data/etfs.js');
  const a = analyze(parseHome({
    url: 'x', value: '$2,000.00', today: null, todayDirection: null, buyingPower: '$0.00',
    rows: [
      { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n3 shares\n$600.00\n0.00%' },
      { href: '/stocks/PEP?source=lists_section_position', text: 'PEP\n0.002 shares\n$700.00\n0.00%' },
      { href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n0.1 shares\n$50.00\n0.00%' },
      { href: '/stocks/BBB?source=lists_section_position', text: 'BBB\n0.1 shares\n$40.00\n0.00%' },
    ],
  }));
  const tinyFlag = flagsFor(a).find((f) => f.id === 'tiny-positions');
  const look = lookFacts(tinyFlag, { analysis: a, lookThrough: lookThrough(a) });
  assert.ok(look.facts.some((f) => /^PEP: you hold \$1\.40 directly and about \$5\.40 more through VOO\.$/.test(f)), look.facts.join(' | '));
  assert.ok(look.considerations.some((c) => /For PEP, your funds already give you more of the company than the direct position/.test(c)));
});
