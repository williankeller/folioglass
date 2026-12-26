import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, checkQuestions, into, remove } from '../../scripts/ask-check.mjs';
import { makeAccount } from '../fixtures/ask-account.mjs';
import { QUESTIONS, NOW } from '../fixtures/ask-60.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = mkdtempSync(join(tmpdir(), 'ask-check-'));
const out = join(tmp, 'copy');
build(join(root, 'test/fixtures/ask-check/questions.json'), out);
writeFileSync(join(out, 'package.json'), '{"type":"module"}'); // so Node reads the copy's .js files as modules
const at = (f) => import(pathToFileURL(join(out, f)).href);
const core = await at('check/core.js');
const { workOut } = await at('data/asking.js');
const { makeBook } = await at('data/calculator.js');

const account = makeAccount(NOW);
const book = makeBook(account);
const ask = (q, a = account, charts = {}) => workOut(q, { numbers: () => ({ ...a, homeWarnings: [] }), charts, now: () => a.now, reads: { home: async () => null, details: async () => null, chart: async () => null } });
const item = async (q, expected = null) => { const r = await ask(q.q); return { q, r, sum: core.compareSum(r, core.normal(expected)), screen: core.screenFor(r) }; };

test('the copy: the page is only in the copy, and only Robinhood is reachable', () => {
  assert.equal(existsSync(join(root, 'extension/check')), false);
  const shipped = readFileSync(join(root, 'extension/manifest.json'), 'utf8');
  assert.doesNotMatch(shipped, /check/);
  const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.equal(m.side_panel.default_path, 'check/check.html');
  assert.deepEqual(m.host_permissions, ['https://robinhood.com/*', 'https://*.robinhood.com/*']);
  assert.equal(m.optional_host_permissions, undefined);
  assert.match(m.content_security_policy.extension_pages, /default-src 'none'.*connect-src 'none'/);
  assert.match(readFileSync(join(out, 'check/check.html'), 'utf8'), /http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'/);
});

test('nothing the page loads can make a request', () => {
  const seen = new Set();
  const take = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|WebTransport|\bimport\s*\(|importScripts/, file);
    for (const m of src.matchAll(/^(?:import\b.*?|export\b.*?\bfrom\s*|\}\s*from\s*)['"]([^'"]+)['"];/gm)) { assert.match(m[1], /^\./, file); take(resolve(dirname(file), m[1])); }
  };
  take(join(out, 'check/check.js'));
  assert.ok(seen.size > 20);
  assert.ok(![...seen].some((f) => /lib\/(web|bridge)\.js$/.test(f)));
  assert.doesNotMatch(readFileSync(join(out, 'check/check.html'), 'utf8') + readFileSync(join(out, 'check/check.css'), 'utf8'), /https?:|url\(/);
});

test('the builder refuses other people’s folders, extension/ and labels that would give something away', () => {
  const file = join(root, 'test/fixtures/ask-check/questions.json');
  const other = join(tmp, 'other');
  mkdirSync(other);
  writeFileSync(join(other, 'mine.txt'), 'x');
  assert.throws(() => build(file, other), /already has other files/);
  assert.deepEqual(readdirSync(other), ['mine.txt']);
  assert.throws(() => build(file, join(root, 'extension/check')), /outside extension/);
  assert.throws(() => build(file, root), /outside extension/);
  assert.throws(() => checkQuestions([{ id: 'a', q: 'x', kind: 'NVDA questions' }]), /looks like a ticker/);
  assert.throws(() => checkQuestions([{ id: 'a', q: 'x', stratum: 'over $500' }]), /short label/);
  assert.throws(() => checkQuestions([{ id: 'a', q: 'x' }, { id: 'a', q: 'y' }]), /Two questions/);
  assert.deepEqual(checkQuestions([{ id: 1, q: ' x ', kind: 'beating the S&P 500', extra: 1 }]), [{ id: '1', q: 'x', kind: 'beating the S&P 500' }]);
  build(file, out); // its own folder is replaced
  writeFileSync(join(out, 'package.json'), '{"type":"module"}');
});

test('the oracle is copied with what it imports, and found by id', async () => {
  const oracle = await at('check/oracle.js');
  const fn = core.sumFor({ id: 'if-1' }, oracle); // uses sums.mjs and extension/data/portfolio.js
  assert.deepEqual(fn({ snap: { positions: [{ symbol: 'VTI', quantity: 2, price: 100 }] } }), { values: [-40] });
  assert.equal(core.sumFor({ id: 'div-1' }, oracle), oracle.div_1);
  assert.equal(core.sumFor({ id: 'x', compute: 'div_1' }, oracle), oracle.div_1);
  assert.equal(core.sumFor({ id: 'nothing' }, oracle), null);
  assert.equal(core.sumFor({ id: 'constructor' }, oracle), null);
  const bad = join(tmp, 'bad.mjs');
  writeFileSync(bad, "import { readFileSync } from 'node:fs';\nexport const a = () => 1;\n");
  assert.throws(() => build(join(root, 'test/fixtures/ask-check/questions.json'), join(tmp, 'copy2'), bad), /isn't available in the browser/);
});

test('independent sums: agree, differ, or nothing to say', async () => {
  const is = async (q, x) => core.compareSum(await ask(q), core.normal(x)).state;
  assert.equal(await is('whats my account worth right now', 58951.9), 'agree');
  assert.equal(await is('whats my account worth right now', 58951.92), 'disagree');
  assert.equal(await is('what percent of my portfolio is microsoft', { values: [{ v: 9, unit: '%' }], text: ['MSFT'] }), 'agree');
  assert.equal(await is('am i up or down today', { values: [{ v: 331.74, unit: '$' }] }), 'disagree', 'the sign counts');
  assert.equal(await is('should I sell NVDA?', { missing: true }), 'agree');
  assert.equal(await is('should I sell NVDA?', 12), 'disagree');
  assert.equal(await is('whats my account worth right now', { missing: true }), 'disagree');
  assert.equal(await is('whats my account worth right now', null), 'none');
  assert.equal(await is('whats my account worth right now', { values: [NaN] }), 'none');
  assert.equal(await is('when does coke pay me next and how much', { values: [22.95], text: ['Dec 23, 2026'] }), 'agree');
});

test('every answer has a screen, and one holding’s questions stay together', async () => {
  const key = async (q, charts) => core.screenFor(await ask(q, account, charts)).key;
  assert.equal(await key('whats my account worth right now'), 'home');
  assert.equal(await key('how much have I made on KO'), 'stock:KO');
  assert.equal(await key('how much have i deposited this year?'), 'history');
  assert.equal(await key('how has my account changed over the past week'), 'saved');
  assert.equal(await key('if NVDA fell 30% what would that do to my whole account'), 'sums');
  assert.equal(await key('if my account grows 7% a year what is it worth in 10 years'), 'sums', 'a kind without a screen of its own');
  assert.equal(await key('Do I own any Amazon?'), 'funds');
  assert.equal(await key('should I sell NVDA?'), 'declined');
  const chart = core.screenFor(await ask('how much is KO up over the past year', account, { 'KO:1Y': { amount: 9.1, pct: 14.94, label: 'Past year' } }));
  assert.equal(chart.key, 'stock:KO');
  assert.match(chart.look, /1Y selected/);
  const bare = { ...account, records: account.records.slice(-1) };
  assert.match(core.screenFor(await ask('how has my account changed over the past month', bare)).look, /needs a snapshot/);
  assert.equal(core.screenFor(await ask('how much bitcoin do i have')).open.page, 'crypto');

  const items = core.plan(await Promise.all(QUESTIONS.map((q) => item({ id: q.id, q: q.q }))));
  const runs = items.map((x) => x.screen.key).filter((k, i, all) => k !== all[i - 1]);
  assert.equal(runs.length, new Set(runs).size, 'each screen comes up once');
  assert.ok(items.every((x) => x.screen.look));
});

test('1 in 5 agreements is looked at, always the same ones, and everything else that needs a person', async () => {
  const make = (i, state) => ({ q: { id: `q${i}` }, r: { status: 'answered', parts: [] }, sum: { state }, screen: { key: 'home' } });
  const all = [...Array.from({ length: 100 }, (_, i) => make(i, 'agree')), make('d', 'disagree'), make('n', 'none')];
  const a = core.plan(all, { seed: '7' });
  assert.equal(a.filter((x) => x.look && x.sum.state === 'agree').length, 20);
  assert.ok(a.filter((x) => x.sum.state !== 'agree').every((x) => x.look));
  assert.deepEqual(core.plan(all, { seed: '7' }).map((x) => x.look), a.map((x) => x.look));
  assert.notDeepEqual(core.plan(all, { seed: '8' }).map((x) => x.look), a.map((x) => x.look));
  assert.ok(core.plan(all, { seed: '7', lookAll: true }).every((x) => x.look));

  const marks = { qd: { mark: 'wrong' }, qn: { mark: 'skip' } };
  const t = core.tally(a, marks);
  assert.deepEqual([t.total, t.right, t.wrong, t.skip, t.left, t.unseen, t.judged], [102, 80, 1, 1, 20, 80, 81]);
  assert.equal(core.nextItem(a, marks).sum.state, 'agree');
});

test('the counts never carry a question, ticker, amount or note', async () => {
  const items = core.plan(await Promise.all(QUESTIONS.map((q, i) => item({ id: q.id, q: q.q, kind: q.kind, stratum: i % 2 ? 'plain' : 'casual' }))));
  const marks = Object.fromEntries(items.map((x, i) => [x.q.id, { mark: ['right', 'wrong', 'skip'][i % 3], note: 'NVDA secret' }]));
  const t = core.tally(items, marks);
  const text = core.countsText(t);
  for (const x of items) {
    assert.ok(!text.includes(x.q.q) && !text.includes(x.q.id));
    for (const p of x.r.parts) if (p.headline) assert.ok(!text.includes(p.headline));
  }
  assert.doesNotMatch(text, /\$|secret|\d[.,]\d/);
  for (const s of account.snap.positions) assert.doesNotMatch(text, new RegExp(`\\b${s.symbol}\\b`));
  assert.match(text, /Wrong: 20 \(50%, likely range 35% to 65%\)/);
  assert.match(core.meaning(t)[0], /^Of the 40 questions counted, Ask got 20 right \(50%\) and 20 wrong \(50%\)\./);
});

test('wording: every number, ticker and company name is replaced', () => {
  const s = (x) => core.scrub(x, book);
  assert.equal(s('if NVDA fell 30% what would that do to my whole account'), 'if [holding] fell [number]% what would that do to my whole account');
  assert.equal(s('how many nividia shares do i have'), 'how many [holding] shares do i have');
  assert.equal(s('I sold Disney at a loss on Nov 27'), 'I sold [holding] at a loss on Nov [number]');
  assert.equal(s('putting another $1,000.50 into SCHD'), 'putting another $[number] into [holding]');
  assert.equal(s('should I buy Berkshire or ZZZQ with five grand'), 'should I buy [holding] or [holding] with [number] [number]');
  const tickers = [...account.snap.positions.map((p) => p.symbol).filter((x) => x.length > 1), 'nvidia', 'apple', 'tesla', 'disney', 'coke', 'microsoft', 'amazon', 'bitcoin', 'palantir'];
  for (const q of QUESTIONS) {
    const text = s(q.q);
    assert.doesNotMatch(text, /\d/, q.q);
    for (const t of tickers) assert.doesNotMatch(text, new RegExp(`\\b${t}\\b`, 'i'), q.q);
  }
});

test('what could be read: says what’s missing, with no amounts, tickers or names', () => {
  const details = structuredClone(account.details);
  details.holdings.KO.position = null;
  details.warnings = ['KO: No "Your market value" section on this page; Robinhood’s layout may have changed.', 'NVDA: Cannot access https://robinhood.com/stocks/NVDA'];
  details.activity.push({ kind: 'other', date: NOW, amount: 5, status: 'done' });
  const rows = core.readReport({ ...account, details, homeWarnings: ['Only 11 of 12 holdings rows could be read; Robinhood’s layout may have changed.'], now: NOW });
  const get = (part) => rows.find((r) => r.part === part);
  assert.equal(get('Holdings list').state, 'partly');
  assert.equal(get('What you paid, and total return').text, 'on 11 of 12');
  assert.equal(get('Earnings dates').state, 'yes');
  assert.match(get('History').text, /^back to /);
  assert.match(get('Kinds of History items').text, /1 item not recognized/);
  assert.match(get('Saved snapshots').text, /^41, going back (39|40) days$/);
  const text = core.readText(rows);
  assert.match(text, /No “Your market value” part on the page/);
  assert.match(text, /Another problem/);
  assert.doesNotMatch(text, /\$|\d[.,]\d|KO|NVDA|robinhood\.com|Coca/);
  assert.equal(core.readReport({ records: [], snap: null, details: null })[0].text, 'not read yet');
});

// ---- Into a folder that's already loaded -------------------------------------------------

const questionsFile = join(root, 'test/fixtures/ask-check/questions.json');
/** Every file with its content, to compare a folder before and after. */
const contents = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true }).map(String).filter((f) => !f.startsWith('.git') && statSync(join(dir, f)).isFile()).sort().map((f) => [f, readFileSync(join(dir, f)).toString('base64')]));
/** A Folioglass project on another version: one file differs, one is missing, one is its own. */
function project(name, { git = false } = {}) {
  const dir = join(tmp, name);
  cpSync(join(root, 'extension'), join(dir, 'extension'), { recursive: true });
  writeFileSync(join(dir, 'extension/data/portfolio.js'), '// an older version\n');
  rmSync(join(dir, 'extension/sidepanel/details.js'));
  writeFileSync(join(dir, 'extension/data/only-here.js'), '// not in the new version\n');
  const run = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  if (git) { execFileSync('git', ['init', '-q', dir]); run('add', '-A'); run('commit', '-qm', 'x'); }
  return { dir, ext: join(dir, 'extension'), git: run };
}

test('--into brings the check and the current files; --remove puts back exactly what was there', () => {
  const { dir, ext, git } = project('used', { git: true });
  const before = contents(dir);
  const r = into(questionsFile, dir); // the project folder is enough
  assert.equal(r.replaced, 2, 'the manifest and the older file');
  assert.equal(readFileSync(join(ext, 'data/portfolio.js'), 'utf8'), readFileSync(join(root, 'extension/data/portfolio.js'), 'utf8'));
  assert.ok(existsSync(join(ext, 'check/check.js')) && existsSync(join(ext, 'sidepanel/details.js')));
  const m = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
  assert.match(m.content_security_policy.extension_pages, /connect-src 'none'/);
  assert.deepEqual(m.optional_host_permissions, ['<all_urls>'], 'what the owner allowed isn’t taken back');
  assert.throws(() => into(questionsFile, dir), /already in this folder/);
  remove(ext);
  assert.deepEqual(contents(dir), before);
  assert.equal(git('status', '--porcelain'), '');
  assert.throws(() => remove(ext), /nothing to take out/);
});

test('--into refuses, changing nothing, when something could be lost', () => {
  const refuses = ({ dir }, re) => { const before = contents(dir); assert.throws(() => into(questionsFile, dir), re); assert.deepEqual(contents(dir), before); };
  const a = project('dirty', { git: true });
  writeFileSync(join(a.ext, 'data/only-here.js'), '// my change to a file the check leaves alone\n');
  into(questionsFile, a.dir);
  remove(a.dir);
  writeFileSync(join(a.ext, 'data/portfolio.js'), '// my change\n');
  refuses(a, /aren’t saved in git[\s\S]*data\/portfolio\.js$/);
  const old = project('old');
  writeFileSync(join(old.ext, 'data/store.js'), 'const VERSION = 1;\n');
  refuses(old, /too old/);
  const newer = project('newer');
  writeFileSync(join(newer.ext, 'data/store.js'), 'const VERSION = 99;\n');
  refuses(newer, /newer than the check/);
  const other = join(tmp, 'other-extension');
  mkdirSync(other);
  writeFileSync(join(other, 'manifest.json'), '{"name":"Something else"}');
  refuses({ dir: other }, /isn’t a Folioglass folder/);
});

test('--remove leaves files it didn’t add, and stops when one was changed since', () => {
  const { dir, ext } = project('changed');
  const before = contents(dir);
  into(questionsFile, dir);
  writeFileSync(join(ext, 'check/mine.txt'), 'mine');
  writeFileSync(join(ext, 'data/portfolio.js'), '// edited since\n');
  const now = contents(dir);
  assert.throws(() => remove(dir), /changed after the check was added[\s\S]*data\/portfolio\.js/);
  assert.deepEqual(contents(dir), now, 'all or nothing');
  cpSync(join(root, 'extension/data/portfolio.js'), join(ext, 'data/portfolio.js'));
  rmSync(join(ext, 'check/core.js')); // as after an interruption: some of it already undone
  remove(dir);
  assert.deepEqual(contents(dir), { ...before, [join('extension', 'check', 'mine.txt')]: Buffer.from('mine').toString('base64') });
});

test('the check only adds to what’s saved: nothing it loads clears the history', () => {
  const src = readFileSync(join(out, 'check/check.js'), 'utf8');
  assert.doesNotMatch(src, /clearSnapshots|clearDetails|deleteDatabase|local\.clear|indexedDB/);
  assert.deepEqual(src.match(/storage\.local\.remove\([^)]*\)/g), ['storage.local.remove(KEY)'], 'only its own marks');
});
