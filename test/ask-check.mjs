// End-to-end test of the private check (scripts/ask-check.mjs): builds it with
// 12 questions, loads it in Chromium, reads the made-up Robinhood pages and
// marks every question. Every host is mapped to the test's own server, which
// notes who was asked for: only robinhood.com may be.
//
//   node test/ask-check.mjs [folder for screenshots]

import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { build } from '../scripts/ask-check.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, 'test/fixtures', f), 'utf8');
const pages = { '/': read('home.html'), '/stocks/KO': read('position.html'), '/account/history': read('history.html') };
const stock = read('stock.html');
const shots = process.argv[2] ?? join(root, 'test/output');
mkdirSync(shots, { recursive: true });

let failed = 0;
async function step(name, fn) {
  try { await fn(); console.log(`PASS  ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.stack.split('\n').slice(0, 6).join('\n      ')}`); }
}

const tmp = mkdtempSync(join(tmpdir(), 'folioglass-check-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=robinhood.com', '-keyout', join(tmp, 'key.pem'), '-out', join(tmp, 'cert.pem')], { stdio: 'ignore' });
const hosts = new Set();
let signedOut = true;
const server = createServer({ key: readFileSync(join(tmp, 'key.pem')), cert: readFileSync(join(tmp, 'cert.pem')) }, (req, res) => {
  hosts.add(req.headers.host);
  const path = new URL(req.url, 'https://x').pathname;
  if (signedOut && path !== '/login') { res.writeHead(302, { location: '/login' }); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(path === '/login' ? '<!doctype html><title>Log in</title><h1>Log in to Robinhood</h1>' : pages[path] ?? stock);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const copy = build(join(root, 'test/fixtures/ask-check/questions.json'), join(tmp, 'check')).out;
const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, `--host-resolver-rules=MAP * 127.0.0.1:${port}`, '--no-proxy-server', '--ignore-certificate-errors'],
  viewport: { width: 420, height: 860 },
  deviceScaleFactor: 2,
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const base = `chrome-extension://${new URL(sw.url()).host}`;
const errors = [];
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (name) => { await p.bringToFront(); await p.screenshot({ path: join(shots, `check-${name}.png`) }); };
const text = (sel) => p.locator(sel).innerText();
const stored = () => p.evaluate(async () => Object.entries(await chrome.storage.local.get()).find(([k]) => k.startsWith('askCheck:'))[1]);
/** What's on the clipboard, by pasting it into a box. */
async function pasted() {
  await p.evaluate(() => { const t = document.createElement('textarea'); t.id = 'paste'; document.body.append(t); t.focus(); });
  await p.keyboard.press('Control+V');
  const out = await p.inputValue('#paste');
  await p.evaluate(() => document.getElementById('paste').remove());
  return out;
}
const report = (part) => p.locator('#report li', { has: p.locator('.part', { hasText: part }) }).first().innerText();

await step('the side panel is the check, and it opens clean', async () => {
  assert.equal(await sw.evaluate(async () => (await chrome.sidePanel.getOptions({})).path), 'check/check.html');
  await p.goto(`${base}/check/check.html`);
  await p.waitForSelector('#rh-launch');
  assert.match(await text('#intro'), /makes no network requests/);
  assert.equal(await p.locator('#read-card').isVisible(), false, 'nothing to read before Robinhood is open');
  await shot('1-open');
});

await step('signed out: the owner signs in themselves, then the page goes on', async () => {
  await p.click('#rh-launch');
  await p.waitForFunction(() => /Your turn: sign in/.test(document.querySelector('#rh-card').innerText), null, { timeout: 20000 });
  await shot('2-sign-in');
  signedOut = false;
  await ctx.pages().find((x) => x.url().includes('/login')).goto('https://robinhood.com/?classic=1');
  await p.waitForSelector('#read-card:not([hidden])', { timeout: 20000 });
  await shot('3-ready');
});

await step('Stop ends the read and leaves the page usable', async () => {
  await p.click('#read-go');
  await p.waitForFunction(() => /\(2 of 6\)/.test(document.querySelector('#read-now').textContent), null, { timeout: 40000 });
  await shot('4-reading');
  await p.click('#read-stop');
  await p.waitForSelector('#read-go:not([hidden])', { timeout: 30000 });
  assert.equal(await p.locator('#read-error').isVisible(), false);
});

await step('Read everything: home, each holding, History, and the chart a question needs', async () => {
  await p.click('#read-go');
  await p.waitForSelector('#read-stop:not([hidden])');
  await p.waitForSelector('#start:visible', { timeout: 120000 });
  assert.match(await report('Account value'), /Found/);
  assert.match(await report('What you paid'), /On 1 of 5/); // only KO's fixture page has a position
  assert.match(await report('Chart periods'), /On all 1/);
  assert.match(await report('History'), /Back to December 2025/);
  assert.match(await report('Saved snapshots'), /can’t be answered yet/);
  assert.match(await text('#start'), /^Start, \d+ questions to look at$/);
  await shot('5-read');
  await p.locator('#content').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await shot('6-read-more');

  await p.click('#report-copy');
  await p.waitForFunction(() => document.querySelector('#report-copy').textContent === 'Copied');
  const copied = await pasted();
  assert.match(copied, /what could be read/);
  assert.doesNotMatch(copied, /\$|\b(KO|VTI|AAPL|ZZZ|BTC)\b|Coca|\d[.,]\d/);
});

const seen = [];
await step('one question at a time: a key marks it, undo brings it back, notes stay here', async () => {
  await p.click('#start');
  await p.waitForSelector('#view-ask:not([hidden])');
  const first = await text('#q');
  await shot('7-question');
  await p.keyboard.press('1');
  await p.waitForFunction((q) => document.querySelector('#q').textContent !== q, first);
  await p.keyboard.press('u');
  await p.waitForFunction((q) => document.querySelector('#q').textContent === q, first);
  assert.deepEqual((await stored()).marks, {});
  await p.keyboard.press('n');
  await p.keyboard.type('12 my secret note'); // digits in a note aren't marks
  await p.keyboard.press('Enter');
  assert.equal(await text('#q'), first);
  assert.deepEqual(Object.values((await stored()).notes), ['12 my secret note']);
});

const marks = { 'if-1': '2', 'time-2': '2', 'act-1': '3' }; // wrong, should have answered, skip
await step('all 12: sums that agree are mostly not asked, a different one stands out, progress survives a reload', async () => {
  const ids = Object.fromEntries(JSON.parse(readFileSync(join(root, 'test/fixtures/ask-check/questions.json'))).map((x) => [x.q, x.id]));
  const total = Number((await text('#left')).match(/\d+/)[0]);
  assert.ok(total < 12, `${total} asked`);
  for (let i = 0; i < total; i++) {
    const q = await text('#q');
    const id = ids[q];
    seen.push([id, await text('#place'), await text('#answer'), await p.locator('#sum').isVisible() ? await text('#sum') : '']);
    if (id === 'if-1') {
      await shot('8-differs');
      assert.match(await text('#sum'), /The independent sum differs/);
      assert.match(await text('#sum'), /−?\$150\.00\s*✕ not in the answer/);
    }
    if (id === 'time-1') {
      assert.match(await text('#answer'), /KO’s price is up 14\.94%/);
      assert.match(await text('#look'), /1Y selected/);
      assert.match(await text('#sum'), /didn’t work/);
      await p.keyboard.press('o');
      await p.waitForTimeout(1500);
      assert.ok(ctx.pages().some((x) => /\/stocks\/KO/.test(x.url())));
      await p.bringToFront();
    }
    if (id === 'time-2') { assert.match(await text('#choices'), /Right to decline/); await shot('9-declined'); }
    if (id === 'mix-1') { assert.match(await text('#choices'), /Should have answered the rest/); await shot('10-partial'); }
    if (i === 3) {
      await p.reload();
      await p.waitForSelector('#start:visible');
      assert.match(await text('#start'), new RegExp(`^Carry on, ${total - 3} questions left$`));
      await p.click('#start');
      assert.equal(await text('#q'), q, 'carries on with the same question');
    }
    if (i === 4) {
      await p.click('#again');
      await p.waitForFunction(() => !document.querySelector('#again').disabled, null, { timeout: 30000 });
      assert.equal(await text('#q'), q);
      assert.equal(await p.locator('#again-text').isVisible(), false);
    }
    await p.keyboard.press(marks[id] ?? '1');
    if (i < total - 1) await p.waitForFunction((x) => document.querySelector('#q').textContent !== x, q);
  }
  await p.waitForSelector('#view-end:not([hidden])');
  const places = seen.map(([, x]) => x.split(',')[0]);
  assert.equal(places.filter((x, i) => x !== places[i - 1]).length, new Set(places).size, `one screen after the other: ${places.join(' | ')}`);
});

await step('the end: counts in plain words, and only counts get copied', async () => {
  assert.match(await text('#end-title'), /All done/);
  await shot('11-counts');
  assert.match(await text('#totals'), /Wrong/);
  assert.match(await text('#meaning'), /Ask got \d+ right \(\d+%\) and 1 wrong/);
  await p.click('#counts-copy');
  await p.waitForFunction(() => document.querySelector('#counts-copy').textContent === 'Copied');
  await p.locator('#counts-copy').scrollIntoViewIfNeeded();
  const copied = await pasted();
  assert.equal(copied, await p.locator('#counts').textContent(), 'what’s shown is what’s copied');
  assert.match(copied, /Questions: 12\nCounted: 11 \(skipped 1, not marked 0\)/);
  assert.match(copied, /Wrong: 1 /);
  assert.match(copied, /Should have answered: 1\n/);
  assert.doesNotMatch(copied, /\$|secret|\b(KO|VTI|AAPL|ZZZ|BTC)\b|coke|\?|\d[.,]\d/);
  await p.locator('#groups').scrollIntoViewIfNeeded();
  await p.locator('#content').evaluate((e) => { e.scrollTop = document.querySelector('#groups').offsetTop - 80; });
  await shot('12-groups');
  await p.click('#wording-show');
  const wording = await p.inputValue('#wording-text');
  assert.match(wording, /what if \[holding\] drops \[number\]% tomorrow/);
  assert.doesNotMatch(wording, /\d(?!\))|VTI|KO|secret/);
  await p.locator('#content').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await shot('13-wording');
  await p.click('#wording-copy');
  await p.waitForFunction(() => document.querySelector('#wording-copy').textContent === 'Copied');
  assert.equal(await pasted(), wording);
});

await step('the ones nobody looked at can be looked at after all', async () => {
  const n = Number((await text('#look-rest')).match(/\d+/)[0]);
  await p.click('#look-rest');
  await p.waitForSelector('#view-ask:not([hidden])');
  assert.equal(await text('#left'), `${n} left`);
  assert.match(await text('#sum'), /The independent sum agrees/);
  await shot('14-agrees');
});

await step('nothing in the copy can reach a site, and only Robinhood was asked for', async () => {
  const before = errors.length;
  const tries = () => Promise.all(['https://example.com/', 'https://robinhood.com/', 'http://127.0.0.1:8765/'].map((u) => fetch(u).then(() => 'sent', () => 'blocked')));
  assert.deepEqual(await p.evaluate(tries), ['blocked', 'blocked', 'blocked']);
  assert.deepEqual(await sw.evaluate(tries), ['blocked', 'blocked', 'blocked'], 'the background worker too');
  assert.equal(await p.evaluate(() => new Promise((r) => { const i = new Image(); i.onload = () => r('sent'); i.onerror = () => r('blocked'); i.src = 'https://example.com/x.png'; })), 'blocked');
  assert.equal(await p.evaluate(() => new Promise((r) => { try { const w = new WebSocket('wss://example.com'); w.onopen = () => r('sent'); w.onerror = () => r('blocked'); } catch { r('blocked'); } })), 'blocked');
  errors.length = before; // those refusals were the point
  assert.deepEqual([...hosts].filter((h) => !/(^|\.)google(apis)?\.com$|gvt1\.com$/.test(h)), ['robinhood.com']);
  console.log(`      hosts asked for: ${[...hosts].join(', ')}`);
  assert.deepEqual(errors, []);
});

await ctx.close();
server.close();
if (process.env.E2E_VERBOSE) for (const s of seen) console.log(s.join('\n   '), '\n');
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
