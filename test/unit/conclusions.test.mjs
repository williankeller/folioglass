// Shared conclusions and claim checks (made-up numbers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { conclusions, checkClaims, withoutSentences } from '../../extension/data/conclusions.js';
import { parseHome, analyze } from '../../extension/data/portfolio.js';
import { draftNarrative, moveFacts } from '../../extension/data/moves.js';

const snap = parseHome({
  url: 'x', value: '$2,600.00', today: null, todayDirection: null, buyingPower: '$0.00',
  rows: [
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$70.00\n-0.30%' },
    { href: '/stocks/O?source=lists_section_position', text: 'O\n12 shares\n$18.00\n-0.30%' },
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n0.4 shares\n$600.00\n-0.30%' },
    { href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n0.1 shares\n$50.00\n-0.30%' },
  ],
});
const analysis = analyze(snap);
const c = conclusions({ snap, analysis });

test('code decides the verdicts once: market-wide, concentration, tiny positions, cash', () => {
  assert.equal(c.market.verdict, 'wide');
  assert.equal(c.concentration.verdict, 'concentrated');
  assert.equal(c.tiny.count, 1);
  assert.equal(c.cash.verdict, 'none');
  assert.match(c.sentences.join(' '), /market-wide: VOO moved −0\.3%, which explains roughly all of it/);
  assert.match(c.sentences.join(' '), /It is not well diversified/);
});

test('the Summary’s wording agrees with the shared verdict', () => {
  const draft = draftNarrative(moveFacts(snap, [], { mode: 'today', now: snap.readAt }));
  assert.match(draft, /roughly all of your stocks-and-ETFs move was market-wide/);
  assert.deepEqual(checkClaims(draft, c), []);
});

test('checkClaims catches the contradictions small models make', () => {
  const askAnswer = 'Your largest holding is VOO. VOO’s move was not a market-wide move, so it reflects the fund itself. You have 1 position under 1%, indicating a well-diversified portfolio.';
  const problems = checkClaims(askAnswer, c);
  assert.deepEqual(problems.map((p) => p.claim), ['says the move was not market-wide', 'calls a concentrated portfolio diversified']);
  const cleaned = withoutSentences(askAnswer, problems.map((p) => p.sentence));
  assert.equal(cleaned, 'Your largest holding is VOO.');
  assert.deepEqual(checkClaims('Most of today’s drop came from the broad market moving down.', c), []);
  assert.deepEqual(checkClaims('There is plenty of cash to buy more.', c).map((p) => p.claim), ['says there is plenty of cash']);
});

test('checkClaims leaves code’s own "not well diversified" alone', () => {
  assert.deepEqual(checkClaims(c.sentences.join(' '), c), []);
  assert.deepEqual(checkClaims("Your portfolio isn't well diversified.", c), []);
  assert.equal(checkClaims('Your portfolio is not concentrated.', c).length, 1);
  assert.equal(checkClaims('It is well diversified.', c).length, 1);
});
