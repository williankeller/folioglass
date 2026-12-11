// Chart periods and the stock facts block (made-up numbers in Robinhood's text layout).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChartChange, periodInQuestion, stockFactsBlock, parseStockPage } from '../../extension/data/positions.js';

test('the change line under the price, for each period label', () => {
  assert.deepEqual(parseChartChange('Example Co\n$2.73\n-$14.80 (-84.42%)\nPast year\n1D\n1W'), { period: '1Y', label: 'Past year', amount: -14.8, pct: -84.42 });
  assert.deepEqual(parseChartChange('x\n+$0.08 (+3.02%)\nToday'), { period: '1D', label: 'Today', amount: 0.08, pct: 3.02 });
  assert.equal(parseChartChange('x\n+$69.10 (+7,677.78%)\nMax time').period, 'MAX');
  assert.equal(parseChartChange('Total return\n-$47.50 (-79.17%)\nShares'), null, 'a position line is not a chart change');
});

test('which period a question means', () => {
  assert.equal(periodInQuestion('How did EXM do this year?'), 'YTD');
  assert.equal(periodInQuestion('EXM over the past year?'), '1Y');
  assert.equal(periodInQuestion('and over 5 years?'), '5Y');
  assert.equal(periodInQuestion('last month for KO'), '1M');
  assert.equal(periodInQuestion('How has EXM done since I bought it?'), null);
  assert.equal(periodInQuestion('However, is KO ok?'), null);
});

test('facts block: total return is labeled as since purchase, never as a period', () => {
  // Made up: 5 shares bought at $12.00, now $2.50.
  const text = ['Example Co', '$2.50', 'Your market value', '$12.50', "Today's return", '+$0.30 (+2.46%)', 'Total return', '-$47.50 (-79.17%)',
    'Your average cost', '$12.00', 'Shares\t\t5', 'Portfolio diversity\t\t0.90%', 'Key statistics', '52 Week high', '$19.00', '52 Week low', '$2.10'].join('\n');
  const block = stockFactsBlock('EXM', parseStockPage(text));
  assert.match(block, /Your average cost is \$12\.00 per share, \$60\.00 in total/);
  assert.match(block, /Total return since you bought: −\$47\.50 \(−79\.17%\)\. This is since purchase, not over any calendar period\./);
  assert.match(block, /52-week range: \$2\.10 to \$19\.00/);
  assert.equal(stockFactsBlock('X', parseStockPage('nothing here', { owned: false })), '');
});
