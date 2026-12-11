// Unit tests for the Markdown parser (the DOM side is checked in the browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, parseInline } from '../../extension/sidepanel/markdown.js';

const types = (nodes) => nodes.map((n) => n.type);
const text = (nodes) => nodes.map((n) => n.text ?? (n.children ? text(n.children) : '')).join('');

test('inline: bold, italic, strike, code, links, escapes', () => {
  const n = parseInline(String.raw`You hold **VTI** and *some* ${'`'}AAPL${'`'}, ~~not~~ [see page](https://robinhood.com/x) \*literal\*`);
  assert.deepEqual(types(n), ['text', 'strong', 'text', 'em', 'text', 'code', 'text', 'del', 'text', 'link', 'text']);
  assert.equal(n.find((x) => x.type === 'link').href, 'https://robinhood.com/x');
  assert.equal(n.at(-1).text, ' *literal*');
  assert.equal(text(parseInline('**bold *and italic***')), 'bold and italic');
});

test('inline: lone or spaced markers stay text (math, mid-stream)', () => {
  assert.deepEqual(types(parseInline('P/E < 20 * 3 and 5 * 4')), ['text']);
  assert.deepEqual(types(parseInline('still **streaming')), ['text']);
  assert.deepEqual(types(parseInline('snake_case_name stays')), ['text']);
});

test('inline: HTML is just text', () => {
  const n = parseInline('<img src=x onerror=alert(1)><script>x</script>');
  assert.deepEqual(types(n), ['text']);
  assert.match(n[0].text, /<script>/);
});

test('blocks: headings, paragraphs with line breaks, rules, quotes, code', () => {
  const b = parseBlocks('# Title\nline one\nline two\n\n---\n> quoted **x**\n\n```js\nconst a = 1;\n```');
  assert.deepEqual(types(b), ['heading', 'paragraph', 'hr', 'quote', 'code']);
  assert.equal(b[0].level, 1);
  assert.deepEqual(types(b[1].children), ['text', 'br', 'text']);
  assert.equal(b[4].text, 'const a = 1;');
  // Unclosed fence while streaming: code runs to the end.
  assert.equal(parseBlocks('```\npartial')[0].text, 'partial');
});

test('blocks: bullet and numbered lists, nested, with continuation lines', () => {
  const b = parseBlocks('- **VTI** 38%\n  broad market\n- AAPL\n  - sub one\n  - sub two\n\n3. third\n4. fourth');
  assert.deepEqual(types(b), ['list', 'list']);
  const [ul, ol] = b;
  assert.equal(ul.ordered, false);
  assert.equal(ul.items.length, 2);
  assert.deepEqual(types(ul.items[0][0].children), ['strong', 'text', 'br', 'text']);
  assert.deepEqual(types(ul.items[1]), ['paragraph', 'list']);
  assert.equal(ul.items[1][1].items.length, 2);
  assert.equal(ol.ordered, true);
  assert.equal(ol.start, 3);
  assert.equal(ol.items.length, 2);
});

test('blocks: tables with alignment', () => {
  const b = parseBlocks('| Symbol | Share |\n|:--|--:|\n| VTI | 38.1% |\n| AAPL | **28.9%** |\nAfter');
  assert.deepEqual(types(b), ['table', 'paragraph']);
  assert.deepEqual(b[0].align, ['left', 'right']);
  assert.equal(b[0].rows.length, 2);
  assert.equal(text(b[0].rows[1][1]), '28.9%');
  assert.equal(b[0].rows[1][1][0].type, 'strong');
});

test('blocks: a "- - -" rule is not a list, a "-1.2%" line is not a list', () => {
  assert.deepEqual(types(parseBlocks('- - -')), ['hr']);
  assert.deepEqual(types(parseBlocks('-1.2% today')), ['paragraph']);
});
