// Made-up independent sums for test/ask-check.mjs. if-1 is wrong on purpose, so
// the page has a disagreement to show, and time-1 breaks on purpose.
import { sum, usd } from './sums.mjs';
import { KNOWN_ETFS } from '../../../extension/data/portfolio.js';

const at = (a, sym) => a.snap.positions.find((p) => p.symbol === sym);
const value = (p) => p.quantity * p.price;

export const ORACLE = {
  'bal-1': (a) => ({ values: [usd(sum(a.snap.positions.map(value)) + a.snap.buyingPower)] }),
  'bal-2': (a) => a.snap.buyingPower,
  'bal-3': (a) => ({ values: [{ v: a.snap.today.amount, unit: '$' }] }),
  'hold-1': (a) => ({ values: [at(a, 'KO').quantity, usd(value(at(a, 'KO')))], text: ['KO'] }),
  'cost-1': (a) => { const p = a.details.holdings.KO.position; return [usd(value(at(a, 'KO')) - p.averageCost * p.shares)]; },
  'if-1': (a) => (KNOWN_ETFS.has('VTI') ? { values: [usd(-0.2 * value(at(a, 'VTI')))] } : null),
  'time-1': () => { throw new Error('no chart here'); },
  'adv-1': () => ({ missing: true }),
};
export function div_1(a) {
  const from = new Date(new Date(a.now).getFullYear(), 0, 1).getTime();
  return usd(sum(a.details.activity.filter((x) => x.kind === 'dividend' && x.status === 'done' && x.date >= from).map((x) => x.amount)));
}
