// Ask and Snapshot never disagree: a change counted back 24 hours, 7 days or 30
// days starts from the snapshot the digest and portfolio_history compare with,
// however it is asked, and the day shown is the day of that snapshot.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { WINDOWS, compare, pickBaseline, toRecord } from '../../extension/data/history.js';
import { weeklyDigest } from '../../extension/data/digest.js';
import { makeAccount } from '../fixtures/ask-account.mjs';
import { V } from '../fixtures/ask-variants.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const HOUR = 3600e3;
const edit = (now, f) => { const a = makeAccount(now); f?.(a); return a; };
/** Saved at another hour of the day: before the time of the question, the calendar day and 24 hours back differ the other way. */
const savedAt = (h) => edit(NOW, (a) => { a.records.forEach((r, i) => { if (i < a.records.length - 1) r.readAt = new Date(r.readAt).setHours(h, 0, 0, 0); }); });
const ACCOUNTS = {
  default: edit(NOW), 'one holding': V['one-holding'](), 'a split': V.split(),
  'saved at 8 am': savedAt(8), 'saved at 11 pm': savedAt(23),
  'read at noon': edit(new Date(2026, 11, 16, 12).getTime()), 'read at 11 pm': edit(new Date(2026, 11, 16, 23).getTime()),
  'over new year': edit(new Date(2027, 0, 5, 9, 30).getTime()),
  'two a day': edit(NOW, (a) => { a.records = a.records.flatMap((r, i) => (i && i < a.records.length - 1 ? [{ ...a.records[i - 1], readAt: r.readAt - 7 * HOUR }, r] : [r])); }),
  'days missing': edit(NOW, (a) => { const gone = [new Date(2026, 11, 8), new Date(2026, 10, 15)].map((d) => d.toDateString()); a.records = a.records.filter((r) => !gone.includes(new Date(r.readAt).toDateString())); }),
};
const ASKED = {
  '24h': ['in the last day', 'since 1 day ago', 'in the past 1 day'],
  '7d': ['in the last 7 days', 'over the past week', 'since a week ago', 'since 7 days ago', 'in the last week'],
  '30d': ['in the last 30 days', 'since 30 days ago', 'over the past 30 days'],
};
const VERSUS = { '7d': ['7 days ago', 'a week ago'], '30d': ['30 days ago'] };
const value = (r, unit, ...labels) => r.parts[0].values.find((v) => v.unit === unit && labels.includes(v.label))?.v;
const same = (got, want, why) => assert.ok(got != null && Math.abs(got - want) < 0.006, `${why}: ${got}, Snapshot ${want}`);

for (const [name, acc] of Object.entries(ACCOUNTS)) {
  test(`the same change in Ask as on Snapshot: ${name}`, () => {
    const book = makeBook(acc);
    const records = [...acc.records];
    const latest = acc.snap ? toRecord(acc.snap) : records.at(-1);
    for (const [w, phrases] of Object.entries(ASKED)) {
      const base = pickBaseline(records, latest.readAt, WINDOWS[w].ms);
      assert.ok(base, `${w} is in the saved history`);
      const c = compare(base.record, latest, records);
      const label = new Date(base.record.readAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      if (w === '7d') { const d = weeklyDigest(records); same(d.change, c.change, 'the digest itself'); }
      const check = (q) => {
        const r = calculate(q, book);
        assert.equal(r.status, 'answered', `${q}: ${r.parts[0].reason}`);
        assert.equal(r.parts.length, 1, q);
        const text = r.parts[0].headline;
        same(value(r, 'usd', 'Change', 'Account change', 'In total'), c.change, `${q} (${text})`);
        assert.match(text, new RegExp(`\\b${label}\\b`), `${q}: the day it starts from`);
      };
      for (const t of phrases) check(`how much did my account change ${t}`);
      for (const t of VERSUS[w] ?? []) { check(`how much is my account worth compared to ${t}`); check(`my account now vs ${t}`); }
      for (const t of phrases) {
        same(value(calculate(`how much did I make ${t}`, book), 'usd', 'From price moves'), c.priceEffect, `made ${t}`);
        for (const h of c.holdings.filter((x) => x.priceChangePct != null).slice(0, 4)) {
          const r = calculate(`how much did ${h.symbol} change ${t}`, book);
          assert.equal(r.status, 'answered', `${h.symbol} ${t}`);
          assert.ok(r.parts[0].values.some((v) => v.unit === 'pct' && Math.abs(v.v - h.priceChangePct) < 0.006), `${h.symbol} ${t}: ${r.parts[0].headline}, Snapshot ${h.priceChangePct}`);
        }
      }
      // Then and now side by side is that change too.
      if (VERSUS[w] && base.gapMs < 24 * HOUR) for (const h of c.holdings.filter((x) => x.sharesBefore && x.sharesAfter && !x.split).slice(0, 3)) {
        const vals = calculate(`How much was each holding worth ${VERSUS[w][0]} and now?`, book).parts[0].values;
        const of = (k) => vals.find((v) => v.label === `${h.symbol} ${k}`).v;
        same(of('now') - of('then'), h.valueChange, `${h.symbol} then and now, ${w}`);
      }
    }
  });
}

test('one day looked up is that calendar day, and says which', () => {
  const book = makeBook(makeAccount(NOW));
  const says = (q) => calculate(q, book).parts[0].headline;
  assert.match(says('how much was NVDA worth 30 days ago'), /on Nov 16, 2026/);
  assert.match(says('how much did NVDA change since 30 days ago'), /\(since Nov 15\)/);
  assert.ok(calculate('how much did my account change in the last 7 days', book).parts[0].notes.some((n) => /value saved on Dec 8, 2026 at 4:00 PM.*as on Snapshot/.test(n)));
});
