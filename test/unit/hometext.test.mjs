// The home page text for the Ask model, trimmed to its window. Made-up accounts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { homeText, PAGE_CHARS } from '../../extension/data/hometext.js';
import { analyze } from '../../extension/data/portfolio.js';
import { conclusions } from '../../extension/data/conclusions.js';
import { targetPlan } from '../../extension/data/extras.js';
import { research } from '../../extension/llm/research.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const now = new Date(2026, 11, 10, 15, 0).getTime();

/** The made-up account, with `extra` more small stocks held all along. */
function inputFor(extra = 0) {
  const { snap, records, details, targets } = makeAccount(now);
  for (let i = 0; i < extra; i++) {
    const symbol = `Z${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}Q`;
    const p = { symbol, kind: 'stock', quantity: 3, price: 40 + i, changePct: 0.5 };
    snap.positions.push({ ...p, value: p.quantity * p.price });
    for (const r of records) r.positions.push(p);
    details.holdings[symbol] = {
      position: { marketValue: 3 * p.price, shares: 3, averageCost: 30, totalReturn: { amount: 3 * (p.price - 30), pct: ((p.price - 30) / 30) * 100 } },
      earnings: { date: now + (20 + i) * 86400e3, timing: 'After-Hours' }, dividends: [], dividendYield: null,
    };
  }
  const analysis = analyze(snap);
  const plan = targetPlan(analysis, targets);
  return { snap, analysis, records, details, plan, conclusions: conclusions({ snap, analysis, plan }) };
}

/** What a question about the account can't do without. */
function assertEssentials(text, input, label) {
  const total = Object.values(input.details.holdings).reduce((n, h) => n + h.position.totalReturn.amount, 0);
  const money = `$${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  assert.ok(text.includes(`Account value: $`), label);
  assert.match(text, /Target allocation: ETFs .* vs target 50% .*Stocks .* vs target 40% .*Crypto .* vs target 5% .*Cash .* vs target 5%/, label);
  assert.ok(text.includes(`total ${money} (`), `${label}: total return ${money}`);
  assert.match(text, /Income: dividends \$[\d,.]+ this month, \$[\d,.]+ this year; .*pending dividends: Coca-Cola \$22\.95/, label);
  assert.match(text, /- VOO \(etf\): /, label);
  assert.match(text, /What moved the money today:/, label);
}

test('with room to spare, everything is there', () => {
  const input = inputFor();
  const text = homeText(input, Infinity);
  assertEssentials(text, input, 'full');
  for (const p of input.snap.positions) assert.match(text, new RegExp(`^- ${p.symbol} \\(`, 'm'));
  assert.match(text, /Yield on cost: .*Look-through via/s);
  assert.ok(text.length > PAGE_CHARS, 'the case this trimming is for');
});

test('targets, returns and income survive at 12, 30 and 80 holdings', () => {
  for (const extra of [0, 18, 68]) {
    const input = inputFor(extra);
    const text = homeText(input);
    assert.ok(text.length <= PAGE_CHARS, `${12 + extra} holdings: ${text.length} characters`);
    assertEssentials(text, input, `${12 + extra} holdings`);
  }
});

test('holdings left out are counted and named, and the shares add up to the whole', () => {
  const text = homeText(inputFor(18));
  const rest = text.match(/^- (\d+) smaller, together ([\d.]+)% \(\$[\d,.]+\): (.+)$/m);
  assert.ok(rest);
  const shown = [...text.matchAll(/^- [A-Z]+ \((?:etf|stock|crypto)\): ([\d.]+)%/gm)].map((m) => Number(m[1]));
  assert.equal(shown.length + Number(rest[1]), 30);
  assert.equal(rest[3].split(', ').length, Number(rest[1]));
  const cash = Number(text.match(/Cash ([\d.]+)%/)[1]);
  assert.ok(Math.abs(shown.reduce((n, x) => n + x, 0) + Number(rest[2]) + cash - 100) < 1.5);
});

test('a shortened list of returns keeps the losses', () => {
  const text = homeText(inputFor(68));
  const line = text.match(/^Return per holding .*$/m)[0];
  // DIS: 9 x (111.80 - 148.20) = -327.60; O: 30 x (57.30 - 61.85) = -136.50; NVDA is the best at 52 x (186.50 - 71.24) = 5993.52
  assert.match(line, /DIS −\$327\.60/);
  assert.match(line, /best first: NVDA \$5,993\.52/);
  assert.match(line, /others in between, together \$/);
});

test('the least useful detail goes first', () => {
  const text = homeText({ ...inputFor(), headlines: { today: `NVDA: "${'x'.repeat(4000)}" (CNBC, 1h)` } });
  assert.ok(text.length <= PAGE_CHARS);
  assert.match(text, /^- DIS \(stock\): /m, 'holdings of 1% and more stay before headlines do');
});

test('Ask: what the model is sent has targets, returns and income, also with web context', async () => {
  for (const context of [null, 'Recent market headlines. '.repeat(50)]) {
    const input = inputFor(18);
    let prompt;
    const generate = async function* (messages) { prompt = messages; yield 'ok'; };
    const runTool = async () => ({ title: 'Home', url: 'u', text: homeText(input) });
    for await (const ev of research({ question: 'How far am I from my targets?', generate, runTool, ...(context ? { context } : {}) })) void ev;
    const read = prompt.at(-1).content;
    assert.match(read, /vs target 5%/);
    assert.match(read, /Returns \(read /);
    assert.match(read, /Income: dividends/);
  }
});
