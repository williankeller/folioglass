// End-to-end test of `ask-check.mjs --into`: a Chrome profile whose Folioglass
// has five weeks of history gets the check, answers from that history, and is
// put back. Nothing saved may change on the way. The loaded Folioglass is the
// first public release when git has it, or else this one.
//
//   node test/ask-check-into.mjs [folder for screenshots]

import { createRequire } from 'node:module';
import { cpSync, readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { into, remove } from '../scripts/ask-check.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIRST_RELEASE = 'a0c0509';
const tmp = mkdtempSync(join(tmpdir(), 'folioglass-into-'));
const loaded = join(tmp, 'mine');
mkdirSync(loaded);
let version = 'the first public release';
try {
  execFileSync('tar', ['-x', '-C', loaded], { input: execFileSync('git', ['-C', root, 'archive', FIRST_RELEASE, 'extension'], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }) });
} catch {
  version = 'this version (git has no older one here)';
  cpSync(join(root, 'extension'), join(loaded, 'extension'), { recursive: true });
}
const ext = join(loaded, 'extension');
cpSync(join(root, 'extension/vendor'), join(ext, 'vendor'), { recursive: true });
console.log(`Loaded in Chrome: ${version}`);

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=robinhood.com', '-keyout', join(tmp, 'key.pem'), '-out', join(tmp, 'cert.pem')], { stdio: 'ignore' });
const read = (f) => readFileSync(join(root, 'test/fixtures', f), 'utf8');
const pages = { '/': read('home.html'), '/stocks/KO': read('position.html'), '/account/history': read('history.html') };
const stock = read('stock.html');
const server = createServer({ key: readFileSync(join(tmp, 'key.pem')), cert: readFileSync(join(tmp, 'cert.pem')) }, (req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(pages[new URL(req.url, 'https://x').pathname] ?? stock);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

/** Which version's worker runs: full History came after the first release. */
async function workerOf(ctx, id) {
  const x = await ctx.newPage();
  await x.goto(`chrome-extension://${id}/sidepanel/panel.html`);
  const r = await x.evaluate(() => new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'panel' });
    port.onMessage.addListener((m) => { if (m.replyTo === 'w') (m.ok ? resolve(m.result) : reject(new Error(m.error))); });
    port.onDisconnect.addListener(() => reject(new Error('the worker went away')));
    setTimeout(() => reject(new Error('no answer from the worker')), 40000);
    port.postMessage({ type: 'run', reqId: 'w', name: 'account_activity', input: { full_history: true, scrolls: 1 } });
  }));
  await x.close();
  for (const t of ctx.pages()) if (t.url().startsWith('https://robinhood.com')) await t.close();
  return 'full_history' in r ? 'new' : 'old';
}
/** Chrome started with the folder as it is now. */
async function open(id = null) {
  const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
    channel: 'chromium', headless: true, viewport: { width: 420, height: 860 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, '--no-proxy-server', '--ignore-certificate-errors'],
  });
  id ??= new URL((ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))).url()).host;
  const errors = [];
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return { ctx, p, errors, id };
}
/** The reload arrow in chrome://extensions, with Chrome open. Resolves to the worker that runs then. */
async function reloadArrow({ ctx, id }) {
  const x = await ctx.newPage();
  await x.goto('chrome://extensions');
  await x.evaluate(() => { chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }); });
  await x.locator('#dev-reload-button').click();
  await x.waitForTimeout(3000);
  await x.close();
  return workerOf(ctx, id);
}
/** Everything saved, read without the extension's own code. */
const saved = (p) => p.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('folioglass'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const all = (name) => new Promise((resolve) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); });
  const out = { version: db.version, snapshots: await all('snapshots'), details: await all('details'), storage: await chrome.storage.local.get() };
  db.close();
  return out;
});
const kept = (before, after, name) => { const now = new Map(after[name].map((x) => [x.readAt, x])); for (const x of before[name]) assert.deepEqual(now.get(x.readAt), x, `${name} of ${new Date(x.readAt)}`); };

let ok = true;
let c = null;
try {
  // Five weeks of daily reads, saved by the version that's loaded.
  c = await open();
  await c.p.goto(`chrome-extension://${c.id}/sidepanel/panel.html`);
  await c.p.evaluate(async () => {
    const s = await import('../data/store.js');
    const day = (n) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime(); };
    for (let n = 35; n >= 1; n--) {
      await s.saveSnapshot({
        readAt: day(n), accountValue: 1945, today: null, buyingPower: 45, coverage: 1,
        positions: [['VTI', 'etf', 2.5, 290], ['AAPL', 'stock', 3, 190], ['KO', 'stock', 4, 70], ['ZZZ', 'stock', 10, 12.5], ['BTC', 'crypto', 0.004, 50000]].map(([symbol, kind, quantity, price]) => ({ symbol, kind, quantity, price, changePct: 0 })),
      });
    }
    await s.saveDetails({ readAt: day(3), holdings: { KO: { position: { marketValue: 280, shares: 4, averageCost: 60, totalReturn: { amount: 40, pct: 16.67 } }, dividends: [] } }, income: { dividendsThisYear: 1, pending: [], coversSince: day(300) }, warnings: [] });
    await chrome.storage.local.set({ folioglassTargets: { ETFs: 40, Stocks: 50, Crypto: 8, Cash: 2 }, bridge: { enabled: true, url: 'ws://127.0.0.1:8765', mode: 'research' } });
  });
  const before = await saved(c.p);
  assert.equal(before.snapshots.length, 35);
  assert.equal(before.details.length, 1);
  const { id } = c;
  const worker = await workerOf(c.ctx, id);

  // The way the steps say it: with Chrome open, then the reload arrow. In, and out again.
  const questions = join(root, 'test/fixtures/ask-check/questions.json');
  into(questions, ext);
  assert.equal(await reloadArrow(c), 'new', 'after the arrow, Chrome runs the new files');
  remove(ext);
  assert.equal(await reloadArrow(c), worker, 'and after taking it out, the old ones');
  await c.ctx.close();

  // And with Chrome closed in between.
  into(questions, ext);
  c = await open();
  assert.equal(c.id, id, 'the same extension to Chrome');
  assert.equal(await workerOf(c.ctx, id), 'new', 'the new worker takes over by itself');
  await c.p.goto(`chrome-extension://${c.id}/check/check.html`);
  await c.p.waitForSelector('#rh-launch:visible');
  kept(before, await saved(c.p), 'snapshots');
  assert.equal(await c.p.locator('#start').isVisible(), false, 'old numbers aren’t offered: it reads first');
  await c.p.click('#rh-launch');
  await c.p.waitForSelector('#read-go:visible', { timeout: 30000 });
  await c.p.click('#read-go');
  await c.p.waitForSelector('#start:visible', { timeout: 120000 });
  assert.match(await c.p.locator('#report').innerText(), /History\s+Back to December 2025/);
  assert.match(await c.p.locator('#report').innerText(), /Saved snapshots\s+37, going back 3[45] days/);
  await c.p.bringToFront();
  await c.p.locator('#report li', { hasText: 'Saved snapshots' }).scrollIntoViewIfNeeded();
  if (process.argv[2]) await c.p.screenshot({ path: join(process.argv[2], 'check-15-saved-history.png') });
  await c.p.click('#start');
  for (let i = 0; i < 12 && !/changed over the past month/.test(await c.p.locator('#q').innerText()); i++) await c.p.keyboard.press('1');
  assert.match(await c.p.locator('#answer').innerText(), /Your account is up \$25\.36/); // 1970.36 now, 1945.00 then
  if (process.argv[2]) await c.p.screenshot({ path: join(process.argv[2], 'check-16-past-month.png') });
  const during = await saved(c.p);
  kept(before, during, 'snapshots');
  kept(before, during, 'details');
  assert.equal(during.version, before.version);
  for (const [k, v] of Object.entries(before.storage)) if (k !== 'autoSnapshotLast') assert.deepEqual(during.storage[k], v, k);
  assert.deepEqual(c.errors, []);
  // Deleting the marks leaves nothing of the check's own behind.
  await c.p.click('#finish');
  c.p.once('dialog', (d) => d.accept());
  await c.p.click('#restart');
  await c.p.waitForSelector('#view-read:not([hidden])');
  assert.deepEqual(Object.keys((await saved(c.p)).storage).filter((k) => k.startsWith('askCheck')), []);
  await c.ctx.close();

  remove(ext);
  c = await open(id); // no worker runs until the arrow is clicked, which is why the steps say to
  assert.equal(await reloadArrow(c), worker, 'the arrow brings back the worker that was there');
  await c.p.goto(`chrome-extension://${c.id}/sidepanel/panel.html`);
  await c.p.waitForFunction(() => /1,970\.36/.test(document.querySelector('#stat-value').textContent), null, { timeout: 20000 });
  const after = await saved(c.p);
  kept(during, after, 'snapshots');
  kept(during, after, 'details');
  assert.deepEqual(c.errors, [], 'the version that was there opens the history again');
  console.log('PASS  --into keeps the id and every saved read, answers from them, and --remove puts the old version back');
} catch (e) {
  ok = false;
  console.log(`FAIL  ${e.stack}`);
}
await c?.ctx.close().catch(() => {});
server.close();
process.exit(ok ? 0 : 1);
