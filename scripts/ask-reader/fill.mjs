// Puts real-looking holdings, amounts and periods into the {places} of a training
// wording, so that it goes through the same reading as a typed question does.
import { misspell } from './noise.mjs';

export const PLACE = /\{([A-Z]+)(\d?)\}/g;
const NAMES = { VOO: ['VOO', 'voo'], NVDA: ['NVDA', 'nvda', 'nvidia', 'Nvidia'], AAPL: ['AAPL', 'aapl', 'apple', 'Apple'], MSFT: ['MSFT', 'msft', 'microsoft', 'Microsoft'], QQQM: ['QQQM', 'qqqm'], BTC: ['BTC', 'btc', 'bitcoin', 'Bitcoin'], KO: ['KO', 'coca cola', 'Coca-Cola', 'coke'], SCHD: ['SCHD', 'schd'], TSLA: ['TSLA', 'tsla', 'tesla', 'Tesla'], O: ['realty income', 'Realty Income'], DIS: ['DIS', 'disney', 'Disney'], PLTR: ['PLTR', 'pltr', 'palantir', 'Palantir'] };
const DAYS = ['on monday', 'on friday', 'last tuesday', 'on nov 20', 'on Nov 3', 'on december 1st', 'two weeks ago', 'a month ago', '3 days ago', 'on the 5th of december', 'yesterday', 'a week ago', 'on 11/20', 'today'];
const SPANS = ['this month', 'last month', 'this week', 'last week', 'this year', 'in october', 'in november', 'in december', 'the last 3 months', 'the past 30 days', 'over the last 90 days', 'since nov 1', 'since october', 'last quarter', 'in the last two weeks', 'ytd', 'today', 'yesterday', 'last year', 'between nov 1 and nov 20'];
/** What fits after a word: "on {TIME}" is a day, "in {TIME}" a month. */
const AFTER = {
  on: ['monday', 'friday', 'tuesday', 'nov 20', 'Nov 3', 'december 1st', 'the 5th of december', '11/20'],
  in: ['october', 'november', 'december', 'september', 'the last 3 months', 'the past week', '2026', 'the last 30 days'],
  over: ['the last 3 months', 'the past year', 'the last 30 days', 'the last week'],
  during: ['october', 'november', 'last week', 'the last month'], for: ['october', 'november', 'this month', 'last month', 'this year', 'last week', 'today', 'december'],
  since: ['october', 'monday', 'nov 1', 'last week', 'last month', 'november', 'the start of the year', 'yesterday'],
  from: ['october', 'last month', 'last week', 'november'], by: ['friday', 'december 31', 'next month'],
  before: ['october', 'nov 20', 'last month', 'december'], after: ['october', 'nov 1', 'november 15'], until: ['december 31', 'friday'], than: ['last month', 'last week', 'yesterday', 'last year', 'in october', 'a month ago'],
  the: ['last month', 'last week', 'past 30 days', 'last 3 months'], this: ['month', 'week', 'year'], last: ['month', 'week', 'year'],
};
/** Whole phrases for each kind of period in intents.json. */
const KINDS = {
  day: DAYS.filter((x) => x !== 'today').concat(['on october 31', 'last friday', '10 days ago', 'on the 1st of november', 'at the end of october', 'nov 12', 'monday']),
  length: ['in 5 years', 'in 10 years', '10 years', 'in 20 years', 'for 15 years', 'after 30 years', 'over 10 years', 'in 18 months', '3 years', 'in 25 years'],
  ahead: null,
};
const NEXT = ['this month', 'next month', 'next week', 'this week', 'in the next 30 days', 'this year', 'next quarter', 'in january'];
const USD = [50, 100, 200, 250, 300, 500, 750, 1000, 1200, 1500, 2000, 2500, 3000, 5000, 7500, 10000, 20000, 65000, 100000];
const PRICES = [50, 80, 95, 120, 150, 180, 200, 220, 250, 300, 350, 400, 450, 500, 600, 700, 1000];

/** Values for the places of a wording: { SYM: { say, value }, ... }. */
export function valuesFor(text, d, { time = null } = {}) {
  const out = {};
  const used = new Set();
  for (const m of text.matchAll(PLACE)) {
    const [whole, type, n] = m;
    const key = type + n;
    const same = type === 'FUND' ? 'SYM' : type;
    if (out[key]) continue;
    const fresh = (make) => { for (let i = 0; i < 40; i++) { const x = make(); if (!used.has(`${same}:${x.value}`)) { used.add(`${same}:${x.value}`); return x; } } return make(); };
    const lead = text.slice(0, m.index).match(/([a-z]+)\s+$/i)?.[1].toLowerCase();
    const tail = text.slice(m.index + whole.length);
    const sign = /\$$/.test(text.slice(0, m.index));
    out[key] = fresh(() => {
      if (type === 'SYM') { const value = d.pick(Object.keys(NAMES)); const say = d.pick(NAMES[value]); return { value, say: d.chance(0.12) ? misspell(say, d) : say }; }
      if (type === 'FUND') { const value = d.pick(['VOO', 'QQQM', 'SCHD']); return { value, say: d.chance(0.5) ? value : value.toLowerCase() }; }
      if (type === 'GROUP') { const value = d.pick(['ETFs', 'Stocks', 'Crypto']); return { value, say: { ETFs: d.pick(['etfs', 'ETFs', 'funds', 'index funds']), Stocks: d.pick(['stocks', 'individual stocks', 'stocks']), Crypto: 'crypto' }[value] }; }
      if (type === 'TIME') { const say = d.pick(time === 'ahead' ? NEXT : KINDS[time] ?? AFTER[lead] ?? (d.chance(0.25) ? DAYS : SPANS)); return { value: say, say }; }
      if (type === 'USD' || type === 'PRICE') { const value = d.pick(type === 'USD' ? USD : PRICES); const s = d.chance(0.5) ? value.toLocaleString('en-US') : String(value); const k = value >= 1000 && value % 500 === 0 && d.chance(0.35) ? `${value / 1000}k` : s; return { value, say: sign ? k : d.chance(0.72) ? `$${k}` : d.chance(0.4) ? `${k} ${d.pick(['dollars', 'bucks'])}` : k }; }
      if (type === 'PCT') { const value = d.pick([1, 2, 3, 4, 5, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60]); return { value, say: /^\s?(?:%|percent|pct)/.test(tail) ? String(value) : d.chance(0.8) ? `${value}%` : `${value} percent` }; }
      if (type === 'SHARES') { const value = d.pick([1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 50, 100]); return { value, say: /^\s?(?:more )?(?:shares?|units?|coins?)\b/.test(tail) || d.chance(0.5) ? String(value) : `${value} shares` }; }
      const value = d.pick([2, 3, 4, 5, 6, 10, 12, 20]);
      return { value, say: d.chance(0.8) ? String(value) : { 2: 'two', 3: 'three', 4: 'four', 5: 'five' }[value] ?? String(value) };
    });
  }
  return out;
}

export const filled = (text, values) => text.replace(PLACE, (_, type, n) => values[type + n].say);
