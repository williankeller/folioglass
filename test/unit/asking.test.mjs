// Ask's calculator with its reads: home page, chart periods, Returns & income (made-up account).
import test from 'node:test';
import assert from 'node:assert/strict';
import { workOut, currentDetails, isForModel, nextMemory, FRESH_MS } from '../../extension/data/asking.js';
import { makeBook } from '../../extension/data/calculator.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const now = new Date(2026, 11, 11, 15, 0).getTime();
const account = makeAccount(now);

/** Fake reads over a state that starts with `saved`; each read fills in the account's part. */
function setup(saved = {}, over = {}) {
  const state = { snap: null, records: [], details: null, targets: null, homeWarnings: [], ...saved };
  const calls = [];
  const reads = {
    home: async () => { calls.push('home'); state.snap = account.snap; state.records = account.records; return null; },
    chart: async (s, p) => { calls.push(`${s}:${p}`); return { amount: 5, pct: 8.1, label: 'Past year' }; },
    details: async () => { calls.push('details'); state.details = account.details; return null; },
    ...over,
  };
  return { state, calls, ask: (q, o = {}) => workOut(q, { numbers: () => state, reads, now: () => now, ...o }) };
}

test('reads the home page once when nothing is saved or it is old, and not when it is fresh', async () => {
  const empty = setup();
  assert.equal((await empty.ask('whats my balance')).status, 'answered');
  assert.deepEqual(empty.calls, ['home']);

  const fresh = setup({ snap: account.snap, records: account.records });
  await fresh.ask('whats my balance');
  assert.deepEqual(fresh.calls, []);

  const old = setup({ snap: { ...account.snap, readAt: now - FRESH_MS - 1000 }, records: account.records });
  await old.ask('whats my balance');
  assert.deepEqual(old.calls, ['home']);
  const advice = setup({ snap: { ...account.snap, readAt: now - FRESH_MS - 1000 }, records: account.records });
  await advice.ask('Should I sell KO?');
  assert.deepEqual(advice.calls, [], 'a question with nothing to calculate reads nothing');
});

test('a failed read is tried once, and the old numbers are marked as old', async () => {
  const fails = { home: async () => { fails.n = (fails.n ?? 0) + 1; return 'You’re signed out of Robinhood'; } };
  const none = await setup({}, fails).ask('whats my balance');
  assert.equal(none.status, 'declined');
  assert.equal(fails.n, 1);
  assert.deepEqual(none.problems, ['You’re signed out of Robinhood']);

  const old = await setup({ snap: { ...account.snap, readAt: now - 3600e3 }, records: account.records }, fails).ask('whats my balance');
  assert.equal(old.status, 'answered');
  assert.equal(old.stale, true);
  assert.equal(old.problems.length, 1);
});

test('the long read waits for a yes, then happens once even if it doesn’t help', async () => {
  const s = setup({ snap: account.snap, records: account.records });
  const first = await s.ask('how much have I made on KO');
  assert.equal(first.status, 'declined');
  assert.equal(first.detailsNeeded, true);
  assert.deepEqual(s.calls, []);
  const second = await s.ask('how much have I made on KO', { mayReadDetails: true });
  assert.equal(second.status, 'answered');
  assert.deepEqual(s.calls, ['details']);
  assert.ok(second.used.has('returns'));

  let n = 0;
  const useless = setup({ snap: account.snap, records: account.records }, { details: async () => { n++; return null; } });
  const r = await useless.ask('how much have I made on KO', { mayReadDetails: true });
  assert.equal(n, 1);
  assert.equal(r.detailsNeeded, false);
});

test('a chart period is read once; a failed one falls back to saved snapshots', async () => {
  const charts = {};
  const s = setup({ snap: account.snap, records: account.records });
  const r = await s.ask('how much is KO up over the past year', { charts });
  assert.deepEqual(s.calls, ['KO:1Y']);
  assert.match(r.parts[0].headline, /8\.10%/);
  await s.ask('how much is KO up over the past year', { charts });
  assert.deepEqual(s.calls, ['KO:1Y'], 'kept for the next question');

  const failed = {};
  const f = setup({ snap: account.snap, records: account.records }, { chart: async () => null });
  const m = await f.ask('how much did KO go up in the last month', { charts: failed });
  assert.equal(failed['KO:1M'], null);
  assert.equal(m.status, 'answered', 'snapshots go back 40 days');
  assert.match(m.problems[0], /chart for KO couldn’t be read/);
});

test('a read saved by an older version has no History items: asks for a new read, never a partial total', async () => {
  const { activity, ...old } = account.details;
  const s = setup({ snap: account.snap, records: account.records, details: old });
  for (const q of ['how much did i get in dividends this year', 'what was my last buy', 'how much did i deposit this year']) {
    const r = await s.ask(q);
    assert.equal(r.status, 'declined', q);
    assert.equal(r.detailsNeeded, true, q);
  }
  assert.equal(activity.length > 0, true);
});

test('a holding traded or sold since the read has no known cost; the rest still do', () => {
  const day = 86400e3;
  const details = { ...account.details, readAt: now - 2 * day };
  const snap = { ...account.snap, positions: account.snap.positions.filter((p) => p.symbol !== 'DIS').map((p) => (p.symbol === 'KO' ? { ...p, quantity: 50 } : p)) };
  const c = currentDetails(details, snap);
  assert.equal(c.holdings.KO.position, null);
  assert.equal(c.holdings.DIS.position, null, 'sold: must not count in totals');
  assert.equal(c.holdings.DIS.name, 'Walt Disney', 'its name still ties History items to it');
  assert.ok(c.holdings.NVDA.position);
  assert.ok(details.holdings.KO.position, 'the saved read is untouched');
});

test('pages that didn’t look right are named with the answer, only where they matter', async () => {
  const s = setup({ snap: { ...account.snap, coverage: 0.72 }, records: account.records, details: { ...account.details, warnings: ['KO: odd page', 'VOO: odd page', 'History: odd list'] } });
  const balance = await s.ask('whats my balance');
  assert.equal(balance.doubts.length, 1);
  assert.match(balance.doubts[0], /72\.0% of Robinhood’s account value/);
  assert.deepEqual((await s.ask('how much have I made on KO')).doubts.slice(1), ['KO: odd page']);
  assert.deepEqual((await s.ask('what was my last buy')).doubts.slice(1), ['History: odd list']);
});

test('stopping a read ends the question', async () => {
  const s = setup({}, { home: async () => { throw new DOMException('Aborted', 'AbortError'); } });
  await assert.rejects(s.ask('whats my balance'), { name: 'AbortError' });
});

test('only questions that need explaining go to a model', async () => {
  const book = makeBook(account);
  const s = setup({ snap: account.snap, records: account.records, details: account.details });
  const forModel = async (q) => (await s.ask(q)).parts.map((p) => isForModel(p, book));
  assert.deepEqual(await forModel('Why did NVDA drop today?'), [true]);
  assert.deepEqual(await forModel('Should I sell KO?'), [true]);
  assert.deepEqual(await forModel('whats my balance'), [false]);
  assert.deepEqual(await forModel('how much tax do I owe'), [false]);
  const noTargets = await s.ask('How far off my targets am I?');
  assert.equal(noTargets.need.targets, true);
  assert.equal(isForModel(noTargets.parts[0], book), false, 'missing numbers are never the model’s to guess');
});

test('"it" follows the last holding asked about, answered or not', async () => {
  const s = setup({ snap: account.snap, records: account.records, details: account.details });
  const book = makeBook(account);
  const after = async (q, memory = null) => nextMemory(await s.ask(q, { memory }), book, memory);
  const ko = await after('how much KO do I have');
  assert.deepEqual(ko, { sym: 'KO' });
  assert.match((await s.ask('how much is it up today', { memory: ko })).parts[0].headline, /^KO /);
  assert.deepEqual(await after('Should I sell Disney?', ko), { sym: 'DIS' }, 'not still KO');
  assert.deepEqual(await after('why?', ko), ko);
  assert.equal(await after('whats my balance', ko), null);
});
