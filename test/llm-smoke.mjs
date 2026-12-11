// Real-model smoke test (opt-in, needs a WebGPU-capable GPU and downloads the
// small model, about 1 GB, into a reusable test profile on first run):
//
//   node test/llm-smoke.mjs
//
// Opens the side panel in Chromium with the extension, loads Qwen3 1.7B,
// asks about the fixture stock page (robinhood.com mapped to a local server)
// and checks the model opened the page and quoted its price.

import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extPath = join(root, 'extension');
const fixture = readFileSync(join(root, 'test/fixtures/stock.html'), 'utf8');
const profile = join(root, 'test/output/llm-profile'); // kept so the model downloads once
mkdirSync(profile, { recursive: true });
// Chrome can keep running a cached copy of the extension's old service worker
// in a reused profile. Drop the cached scripts (and the worker registration
// that points at them) but keep CacheStorage, where the model lives.
for (const dir of ['ScriptCache', 'Database']) rmSync(join(profile, 'Default', 'Service Worker', dir), { recursive: true, force: true });

const tmp = mkdtempSync(join(tmpdir(), 'folioglass-llm-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=robinhood.com',
  '-keyout', join(tmp, 'key.pem'), '-out', join(tmp, 'cert.pem')], { stdio: 'ignore' });
const server = createServer({ key: readFileSync(join(tmp, 'key.pem')), cert: readFileSync(join(tmp, 'cert.pem')) },
  (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(fixture); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: false,
  args: [
    `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`,
    `--host-resolver-rules=MAP robinhood.com 127.0.0.1:${server.address().port}`,
    '--ignore-certificate-errors', '--enable-unsafe-webgpu',
  ],
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const id = new URL(sw.url()).host;
await sw.evaluate(() => chrome.storage.local.set({ llmModel: 'Qwen3-1.7B-q4f16_1-MLC', guardModes: { robinhood: 'read-only' } }));

const panel = await ctx.newPage();
const errors = [];
panel.on('pageerror', (e) => errors.push(e.message));
panel.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await panel.goto(`chrome-extension://${id}/sidepanel/panel.html`);

const status = () => panel.locator('#model-status').textContent();
let fail = null;
try {
  console.log('WebGPU:', await panel.evaluate(async () => !!(await navigator.gpu?.requestAdapter())));
  await panel.waitForFunction(() => !['', 'Looking for the model…'].includes(document.querySelector('#model-status').textContent), null, { timeout: 60000 });
  console.log('status:', await status());
  await panel.click('#settings-btn'); // model setup lives in Settings
  if (await panel.locator('#model-download').isVisible()) {
    console.log('downloading model…');
    await panel.click('#model-download');
  }
  let last = '';
  const t0 = Date.now();
  while (!(await panel.evaluate(() => (() => { const c = document.querySelector('#model-chip'); return c && !c.hidden && !c.classList.contains('loading') && !c.classList.contains('off'); })()))) {
    const s = await status();
    if (/Couldn't|interrupted|memory|space|WebGPU/.test(s) || Date.now() - t0 > 20 * 60000) throw new Error(`model did not load: ${s}`);
    if (s !== last) process.stdout.write(`\r${(last = s)}        `);
    await panel.waitForTimeout(1000);
  }
  console.log(`\nready after ${Math.round((Date.now() - t0) / 1000)}s`);

  await panel.fill('#question', 'What is the current price of AAPL? Check its stock page.');
  const t1 = Date.now();
  await panel.click('#ask-send');
  await panel.waitForSelector('.msg.assistant:not(.pending)', { timeout: 5 * 60000 });
  const answer = await panel.locator('.msg.assistant').last().innerText();
  console.log(`answer after ${Math.round((Date.now() - t1) / 1000)}s:\n---\n${answer}\n---`);
  console.log('raw model output per step:', JSON.stringify(await panel.evaluate(() => globalThis.__folioglassRaw), null, 1));
  await panel.screenshot({ path: join(root, 'test/output/llm-panel.png'), fullPage: true });
  const raw = await panel.evaluate(() => globalThis.__folioglassRaw ?? []);
  if (!raw.some((t) => t.startsWith('[tool result]') && t.includes('/stocks/AAPL'))) throw new Error('model did not open the AAPL stock page');
  if (await panel.locator('.msg.assistant .step').count()) throw new Error('progress steps should be gone once the answer is in');
  if (!/190\.12/.test(answer)) throw new Error('answer does not quote the page price $190.12');
  // Ask remembers the question (this browser only) and offers it again.
  const asked = await sw.evaluate(() => chrome.storage.local.get('folioglassAsked').then((r) => r.folioglassAsked ?? []));
  if (asked[0]?.q !== 'What is the current price of AAPL? Check its stock page.') throw new Error('question was not remembered');
  if (!(await panel.locator('#ask-recent-list').textContent()).includes('current price of AAPL')) throw new Error('recent questions list is missing it');
  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`);
} catch (e) {
  fail = e;
  console.log(`\nstatus: ${await status().catch(() => '?')}\nerrors: ${errors.join(' | ')}`);
}
await ctx.close();
server.close();
console.log(fail ? `FAIL  ${fail.message}` : 'PASS  local model answered from the page');
process.exit(fail ? 1 : 0);
