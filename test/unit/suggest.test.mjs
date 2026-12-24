// Ask's suggestions from the portfolio and from earlier questions (made-up holdings).
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestions, remember, symbolsIn, interests, memoryContext, followUps } from '../../extension/data/suggest.js';
import { parseHome, analyze } from '../../extension/data/portfolio.js';
import { targetPlan } from '../../extension/data/extras.js';
import { lookThrough } from '../../extension/data/etfs.js';

const now = new Date(2026, 11, 11, 10, 0).getTime();
const DAY = 86400e3;
const analysis = analyze(parseHome({
  url: 'x', value: '$2,600.00', today: null, todayDirection: null, buyingPower: '$0.00',
  rows: [
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n3.5 shares\n$70.00\n-0.50%' }, // $245
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n0.4 shares\n$600.00\n+0.30%' }, // $240
    { href: '/stocks/O?source=lists_section_position', text: 'O\n12 shares\n$18.00\n+1.30%' }, // $216
    { href: '/stocks/NUV?source=lists_section_position', text: 'NUV\n10 shares\n$12.50\n+4.00%' }, // $125.00, +$4.81
    { href: '/stocks/XYZ?source=lists_section_position', text: 'XYZ\n40 shares\n$14.20\n0.00%' }, // $568
  ],
}));
const details = {
  holdings: {
    KO: { earnings: { date: now + 5 * DAY }, position: { totalReturn: { amount: 30, pct: 14 } } },
    XYZ: { position: { totalReturn: { amount: -230, pct: -28.8 } } },
  },
  income: { pending: [{ name: 'Realty Income', amount: 2.4, date: now + 4 * DAY }] },
};

test('suggestions come from the numbers, each with the fact behind it', () => {
  const s = suggestions({ analysis, details, now });
  const qs = s.map((x) => x.q);
  assert.ok(qs.includes('NUV is up 4.0% today. What happened?'), qs.join('\n'));
  assert.ok(qs.includes('XYZ is 40.7% of my portfolio. Is that too much in one place?') || qs.some((q) => /XYZ/.test(q)));
  assert.ok(qs.includes('KO reports earnings on Dec 16. What should I keep an eye on?'));
  assert.ok(qs.includes('I have $2.40 in dividends on the way. When do they land?'));
  assert.equal(s.find((x) => x.symbol === 'NUV').why, 'Your biggest move today: +$4.81');
  assert.equal(new Set(s.filter((x) => x.symbol).map((x) => x.symbol)).size, s.filter((x) => x.symbol).length, 'one per holding');
  assert.ok(s.every((x) => !/\b(should i (buy|sell)|buy now|sell now)\b/i.test(x.q)));
});

test('targets and look-through add their own questions', () => {
  const plan = targetPlan(analysis, { ETFs: 50, Stocks: 45, Crypto: 0, Cash: 5 });
  const s = suggestions({ analysis, plan, lookThrough: lookThrough(analysis), now }, 10).map((x) => x.q);
  assert.ok(s.some((q) => /^I have 82.8% in stocks, but my target is 45%. How do I get there without selling\?$/.test(q)), s.join('\n'));
  assert.ok(s.some((q) => /actually own through my ETFs/.test(q)));
});

test('memory: newest first, no repeats, old ones dropped; holdings you ask about rank higher', () => {
  let m = [];
  m = remember(m, 'Will O pay dividends?', { symbols: ['O'], now: now - 90 * DAY });
  m = remember(m, 'How is O doing?', { symbols: ['O'], now: now - 2 * DAY });
  m = remember(m, 'how is o doing', { symbols: ['O'], now: now - DAY });
  assert.deepEqual(m.map((x) => x.q), ['how is o doing'], 'the 90-day-old one is gone, the repeat replaced');
  m = remember(m, 'x', { now });
  assert.equal(m.length, 1, 'too short to keep');
  m = remember([...m], 'Anything new?', { now });
  assert.equal(m[0].q, 'Anything new?');
  assert.ok(interests(m, now).O > 0);
  const s = suggestions({ analysis, details, asked: m, now });
  const follow = s.find((x) => x.kind === 'followup');
  assert.match(follow.q, /^Anything new with O since I asked on Dec 10\?$/);
  assert.match(memoryContext(m, now), /Questions the user asked before[\s\S]*"how is o doing"/);
  assert.equal(memoryContext([], now), null);
});

test('symbols named in a question, by ticker or company name', () => {
  assert.deepEqual(symbolsIn('should I add to $ko or VOO?', ['KO', 'VOO', 'O']), ['VOO', 'KO']);
  assert.deepEqual(symbolsIn('How is Realty Income doing?', ['O'], { O: 'Realty Income' }), ['O']);
  assert.deepEqual(symbolsIn('I AM fine', ['KO']), []);
});

test('follow-ups after an answer about one holding', () => {
  const f = followUps(['KO'], { analysis, lookThrough: lookThrough(analysis), web: true });
  assert.deepEqual(f, ['Any news on KO?', 'How has KO done since I bought it?', 'How much KO do I own through my ETFs?']);
  assert.deepEqual(followUps(['ZZZ'], { analysis }), []);
});

test('AI off: the same facts, as questions the calculator answers', async () => {
  const { calculate, makeBook } = await import('../../extension/data/calculator.js');
  const { makeAccount } = await import('../fixtures/ask-account.mjs');
  const { GENERAL } = await import('../../extension/data/suggest.js');
  const { askQuestion } = await import('../../extension/data/flagactions.js');
  const account = makeAccount(now);
  const book = makeBook(account);
  const s = suggestions({
    analysis: book.analysis, details: account.details, plan: targetPlan(book.analysis, account.targets),
    lookThrough: lookThrough(book.analysis), weekOfHistory: true, web: true, ai: false, now,
    asked: [{ q: 'O?', at: now - 2 * DAY, symbols: ['O'] }],
  }, 20);
  assert.ok(s.length >= 8);
  assert.equal(new Set(s.map((x) => x.q)).size, s.length, 'no question twice');
  const flags = ['earnings:KO', 'cost:DIS', 'drop:NVDA', 'concentration:VOO'].map((id) => ({ id, symbol: id.split(':')[1] }))
    .concat([{ id: 'target:ETFs', group: 'ETFs' }, { id: 'group-drop:Crypto', group: 'Crypto' }, { id: 'group-drop:Stocks', group: 'Stocks' }, { id: 'group-drop:ETFs', group: 'ETFs' }, { id: 'crypto-share' }, { id: 'low-cash' }, { id: 'tiny-positions' }, { id: 'top-two' }]);
  for (const q of [...s.map((x) => x.q), ...GENERAL, ...flags.map((f) => askQuestion(f, { ai: false })), ...followUps(['AAPL'], { analysis: book.analysis, lookThrough: lookThrough(book.analysis), web: true, ai: false })]) {
    assert.equal(calculate(q, book).status, 'answered', q);
  }
});
