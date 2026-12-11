// Materiality: which flags earn a card on a small account (made-up numbers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMateriality, muteRecord, updateMutes, isPreference } from '../../extension/data/materiality.js';
import { parseHome, analyze, flagsFor } from '../../extension/data/portfolio.js';
import { extraFlags } from '../../extension/data/extras.js';

const now = new Date(2026, 11, 10, 15, 0).getTime();
// A small, fully invested account; a tiny holding fell 6% (a few cents), a big one fell 5.5%.
const analysis = analyze(parseHome({
  url: 'x', value: '$2,600.00', today: null, todayDirection: null, buyingPower: '$0.00',
  rows: [
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$70.00\n+0.30%' },
    { href: '/stocks/O?source=lists_section_position', text: 'O\n12 shares\n$18.00\n-0.10%' },
    { href: '/stocks/LGE?source=lists_section_position', text: 'LGE\n0.8 shares\n$650.00\n-5.50%' },
    { href: '/stocks/XYZ?source=lists_section_position', text: 'XYZ\n0.07 shares\n$120.00\n-9.30%' },
    { href: '/stocks/PEP?source=lists_section_position', text: 'PEP\n0.002 shares\n$700.00\n-4.90%' },
    { href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n0.1 shares\n$50.00\n0.00%' },
    { href: '/stocks/BBB?source=lists_section_position', text: 'BBB\n0.1 shares\n$40.00\n0.00%' },
  ],
}));
const income = { pending: [{ name: 'Procter & Gamble', amount: 0.02, date: now + 3 * 86400e3 }, { name: 'Realty Income', amount: 0.04, date: now + 5 * 86400e3 }] };
const flags = [...flagsFor(analysis), ...extraFlags(analysis, {}, income, now)];

test('pending dividends become one grouped flag, and a few cents is not a card', () => {
  const div = flags.filter((f) => f.id === 'dividends-pending');
  assert.equal(div.length, 1);
  assert.equal(div[0].title, '2 dividends pending, $0.06 total');
  const { shown, small } = applyMateriality(flags, analysis);
  assert.ok(!shown.some((f) => f.id === 'dividends-pending'));
  assert.ok(small.some((f) => f.id === 'dividends-pending'));
});

test('a big drop on a real position is a card; the same % on a few cents is not', () => {
  const { shown, small } = applyMateriality(flags, analysis);
  assert.ok(shown.some((f) => f.id === 'drop:LGE'), 'LGE: -5.5% on $520 is ~$29');
  assert.ok(small.some((f) => f.id === 'drop:XYZ'), 'XYZ: -9.3% on $8.40 is under a dollar');
  assert.equal(shown[0].level, 'warn', 'warnings first');
});

test('"Don’t flag this" mutes a preference flag until the situation changes', () => {
  const cash = flags.find((f) => f.id === 'low-cash');
  assert.ok(cash && isPreference(cash));
  let muted = { 'low-cash': muteRecord(cash, analysis, now) };
  assert.ok(applyMateriality(flags, analysis, { muted }).muted.some((f) => f.id === 'low-cash'));
  // Later the user keeps 5% cash: the mute is released, so running out again would flag.
  const withCash = { ...analysis, cash: 70, total: analysis.total + 70 };
  muted = updateMutes(muted, withCash);
  assert.equal(muted['low-cash'].changed, true);
  assert.ok(!applyMateriality(flags, analysis, { muted }).muted.some((f) => f.id === 'low-cash'));
  assert.equal(isPreference(flags.find((f) => f.id.startsWith('drop:'))), false, 'drops are snoozed, not muted');
});
