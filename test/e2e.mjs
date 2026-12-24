// End-to-end test: loads the unpacked extension in Chromium, serves a fixture
// page in place of robinhood.com (no real network traffic to the site), and
// drives every core tool, including the safety guard and the MCP bridge.
//
//   node test/e2e.mjs            (from the project root)

import { gzipSync } from 'node:zlib';
import { sample } from './unit/funds.sample.mjs';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }
const { chromium } = playwright;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extPath = join(root, 'extension');
const fixture = readFileSync(join(root, 'test/fixtures/stock.html'), 'utf8');
const homeFixture = readFileSync(join(root, 'test/fixtures/home.html'), 'utf8');
const positionFixture = readFileSync(join(root, 'test/fixtures/position.html'), 'utf8');
const historyFixture = readFileSync(join(root, 'test/fixtures/history.html'), 'utf8');
const outDir = join(root, 'test/output');
mkdirSync(outDir, { recursive: true });

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push(['FAIL', name]);
    console.log(`FAIL  ${name}\n      ${e.stack?.split('\n').slice(0, process.env.E2E_VERBOSE ? 40 : 3).join('\n      ')}`);
  }
}

// Local HTTPS server that answers every path with the fixture. Inside the
// test browser only, robinhood.com is mapped to it, so nothing reaches the
// real site.
const tmp = mkdtempSync(join(tmpdir(), 'folioglass-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=robinhood.com',
  '-keyout', join(tmp, 'key.pem'), '-out', join(tmp, 'cert.pem')], { stdio: 'ignore' });
const server = createServer({ key: readFileSync(join(tmp, 'key.pem')), cert: readFileSync(join(tmp, 'cert.pem')) },
  (req, res) => {
    const path = new URL(req.url, 'https://x').pathname;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end({ '/': homeFixture, '/stocks/KO': positionFixture, '/account/history': historyFixture }[path] ?? fixture);
  });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  args: [
    `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`,
    `--host-resolver-rules=MAP robinhood.com 127.0.0.1:${port}`,
    '--no-proxy-server', '--ignore-certificate-errors',
  ],
  viewport: { width: 1280, height: 800 },
});

let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const run = (name, input = {}) => sw.evaluate(([n, i]) => self.folioglass.run(n, i), [name, input]);
const runErr = (name, input) => run(name, input).then(() => null, (e) => e.message);

let tabId;
let refs = {};

await step('site_info lists the Robinhood profile', async () => {
  const r = await run('site_info', { site: 'robinhood' });
  assert.equal(r.id, 'robinhood');
  assert.ok(r.pages.stock);
});

await step('tab_open opens a named Robinhood page', async () => {
  const r = await run('tab_open', { site: 'robinhood', page: 'stock', params: { symbol: 'AAPL' } });
  tabId = r.tabId;
  assert.equal(r.url, 'https://robinhood.com/stocks/AAPL?classic=1');
  assert.match(r.title, /AAPL/);
});

await step('Folioglass tab group, and the "reading" overlay that reads never see', async () => {
  const group = await sw.evaluate(async (id) => {
    const t = await chrome.tabs.get(id);
    const g = await chrome.tabGroups.get(t.groupId);
    return { title: g.title, color: g.color };
  }, tabId);
  assert.deepEqual(group, { title: 'Folioglass', color: 'yellow' });
  const text = await run('get_text', { tabId });
  const pg = ctx.pages().find((x) => x.url().startsWith('https://robinhood.com/stocks/AAPL'));
  assert.equal(await pg.evaluate(() => !!document.querySelector('folioglass-overlay')), true, 'overlay shown while reading');
  assert.ok(!/Folioglass is reading/.test(text.text), 'get_text excludes the overlay');
  const outline = await run('read_page', { tabId });
  assert.ok(!/Folioglass is reading/.test(JSON.stringify(outline)), 'read_page excludes the overlay');
  await pg.screenshot({ path: join(outDir, 'overlay.png') });
  await pg.waitForFunction(() => !document.querySelector('folioglass-overlay'), null, { timeout: 8000 });
});

await step('tabs_list shows the agent tab', async () => {
  const r = await run('tabs_list');
  assert.ok(r.tabs.some((t) => t.tabId === tabId && t.active));
});

await step('tools refuse tabs the agent does not own', async () => {
  const other = await ctx.newPage();
  await other.goto('about:blank');
  const ids = await sw.evaluate(() => chrome.tabs.query({}).then((t) => t.map((x) => x.id)));
  const foreign = ids.find((id) => id !== tabId);
  const err = await runErr('read_page', { tabId: foreign });
  assert.match(err, /not an agent tab/);
  await other.close();
});

await step('read_page returns an outline with refs', async () => {
  const r = await run('read_page', {});
  writeFileSync(join(outDir, 'outline.txt'), r.outline);
  assert.match(r.outline, /heading\(1\) "Apple"/);
  for (const [key, re] of [['shares', /\[(e\d+)\] textbox "Shares"/], ['review', /\[(e\d+)\] button "Review Order"/],
    ['news', /\[(e\d+)\] button "Show news"/], ['msft', /\[(e\d+)\] link "MSFT" -> \/stocks\/MSFT/]]) {
    const m = r.outline.match(re);
    assert.ok(m, `missing ${key} in outline`);
    refs[key] = m[1];
  }
});

await step('find locates elements by text', async () => {
  const r = await run('find', { text: 'show news' });
  assert.equal(r.matches[0].ref, refs.news);
});

await step('click (safe button) works with trusted events', async () => {
  await run('click', { ref: refs.news });
  await run('wait_for', { text: 'nothing happened today', ms: 3000 });
});

await step('type fills an input', async () => {
  await run('type', { ref: refs.shares, text: '5', clear: true });
  const r = await run('find', { selector: '#shares' });
  assert.equal(r.matches[0].value, '5');
});

await step('guard read-only mode blocks "Review Order"', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ guardModes: { robinhood: 'read-only' } }));
  const err = await runErr('click', { ref: refs.review });
  assert.match(err, /Blocked by Robinhood guard/);
  const t = await run('get_text', {});
  assert.ok(!t.text.includes('Order reviewed'));
});

await step('guard confirm mode: deny keeps it from happening', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ guardModes: { robinhood: 'confirm' } }));
  const popupP = ctx.waitForEvent('page', (p) => p.url().includes('approval='));
  const clickP = runErr('click', { ref: refs.review });
  const popup = await popupP;
  await popup.getByRole('button', { name: 'Deny' }).click();
  assert.match(await clickP, /did not approve/);
});

await step('guard confirm mode: allow lets it through', async () => {
  const popupP = ctx.waitForEvent('page', (p) => p.url().includes('approval='));
  const clickP = run('click', { ref: refs.review });
  clickP.catch(() => {});
  const popup = await popupP;
  await popup.screenshot({ path: join(outDir, 'approval.png') });
  await popup.getByRole('button', { name: 'Allow once' }).click();
  await clickP;
  await run('wait_for', { text: 'Order reviewed: 5', ms: 3000 });
});

await step('scroll moves the page', async () => {
  const r = await run('scroll', { deltaY: 900 });
  assert.ok(r.scrollY > 0, `scrollY=${r.scrollY}`);
});

await step('screenshot returns a PNG', async () => {
  const r = await run('screenshot', {});
  const buf = Buffer.from(r.image.data, 'base64');
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  writeFileSync(join(outDir, 'screenshot.png'), buf);
});

await step('click a link navigates', async () => {
  await run('scroll', { ref: refs.msft });
  const r = await run('click', { ref: refs.msft });
  assert.equal(r.url, 'https://robinhood.com/stocks/MSFT');
});

await step('navigate back / forward / url', async () => {
  let r = await run('navigate', { url: 'back' });
  assert.equal(r.url, 'https://robinhood.com/stocks/AAPL?classic=1');
  r = await run('navigate', { url: 'https://robinhood.com/account/history' });
  assert.equal(r.url, 'https://robinhood.com/account/history');
  const err = await runErr('navigate', { url: 'javascript:alert(1)' });
  assert.match(err, /Only http/);
});

await step('chart_period clicks only the chart period and returns the change', async () => {
  const r = await run('chart_period', { symbol: 'KO', period: '1Y' });
  assert.deepEqual(r.change, { label: 'Past year', amount_per_share: 9.1, percent: 14.94 });
  assert.deepEqual(r.position.total_return_since_purchase, { amount: 40, pct: 16.67 });
  assert.equal(r.position.average_cost, 60);
  const ytd = await run('chart_period', { symbol: 'KO', period: 'ytd' });
  assert.equal(ytd.change.label, 'Year to date');
  const pg = ctx.pages().find((x) => x.url().startsWith('https://robinhood.com/stocks/KO'));
  assert.notEqual(await pg.title(), 'ORDER CLICKED', 'never touches anything but the period buttons');
  await assert.rejects(run('chart_period', { symbol: 'KO', period: 'Review order' }), /Unknown period/);
});

await step('extract reads the Robinhood home layout into numbers', async () => {
  const { parseHome, analyze } = await import(pathToFileURL(join(root, 'extension/data/portfolio.js')).href);
  await run('navigate', { url: 'https://robinhood.com/?classic=1' });
  // Right after load only the stocks are there (crypto renders later, like the real page).
  const early = await run('extract', { kind: 'robinhood-home' });
  assert.ok(!early.rows.some((r) => r.href.startsWith('/crypto/')), 'fixture should render crypto late');
  await run('wait_for', { selector: 'a[href="/crypto/BTC"]', ms: 5000 });
  const raw = await run('extract', { kind: 'robinhood-home' });
  const s = parseHome(raw);
  assert.equal(s.accountValue, 1970.36);
  assert.ok(Math.abs(s.coverage - 1) < 1e-9, "the fixture adds up: holdings + cash = account value");
  assert.deepEqual(s.today, { amount: -51.25, pct: -2.05 });
  assert.equal(s.buyingPower, 45);
  assert.deepEqual(s.positions.map((p) => `${p.symbol}:${p.kind}:${p.value}`), ['BTC:crypto:200', 'VTI:etf:750', 'AAPL:stock:570.36', 'KO:stock:280', 'ZZZ:stock:125']);
  assert.equal(analyze(s).largest.symbol, 'VTI');
});

await step('press_key and hover run', async () => {
  await run('press_key', { key: 'Tab' });
  await run('hover', { x: 100, y: 100 });
});

await step('console_logs captures page logs', async () => {
  await run('console_logs', { clear: true });
  await run('navigate', { url: 'reload' });
  await run('wait_for', { ms: 500 });
  const r = await run('console_logs', {});
  assert.ok(r.logs.some((l) => l.text.includes('fixture loaded')), JSON.stringify(r.logs));
});

await step('side panel page loads without errors', async () => {
  const id = new URL(sw.url()).host;
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/panel.html`);
  await p.waitForSelector('#tool option', { state: 'attached' });
  await p.screenshot({ path: join(outDir, 'sidepanel.png'), fullPage: true });
  assert.deepEqual(errors, []);

  // Markdown from the model renders as structure, never as live HTML or links.
  const md = await p.evaluate(async () => {
    const { renderMarkdown } = await import('./markdown.js');
    const box = document.createElement('div');
    box.append(renderMarkdown([
      '## Holdings', 'You hold **VTI** and *AAPL*.', '',
      '- one', '- two', '',
      '| Symbol | Share |', '|---|--:|', '| VTI | 38% |', '',
      '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>',
      '[click me](javascript:window.__pwned=1)',
    ].join('\n')));
    document.body.append(box);
    const count = (sel) => box.querySelectorAll(sel).length;
    return {
      strong: count('strong'), em: count('em'), li: count('li'), td: count('td'), heading: count('[role=heading]'),
      unsafe: count('script, img, a, iframe'), pwned: !!window.__pwned,
      linkTitle: box.querySelector('.md-link')?.title, text: box.textContent,
    };
  });
  assert.deepEqual([md.strong, md.em, md.li, md.td, md.heading], [1, 1, 2, 2, 1]);
  assert.equal(md.unsafe, 0);
  assert.equal(md.pwned, false);
  assert.equal(md.linkTitle, 'javascript:window.__pwned=1');
  assert.match(md.text, /<script>/);
  await p.close();
});

await step('Thinking of adding more: code works it out, web research stays off by default', async () => {
  const id = new URL(sw.url()).host;
  const p = await ctx.newPage();
  const errors = [];
  const webCalls = [];
  p.on('pageerror', (e) => errors.push(e.message));
  ctx.on('request', (r) => { if (/news\.google\.com|treasury\.gov/.test(r.url())) webCalls.push(r.url()); });
  await p.goto(`chrome-extension://${id}/sidepanel/panel.html`);
  await p.click('#rh-launch');
  await p.waitForFunction(() => document.querySelector('#stat-today').textContent.includes('51.25'), null, { timeout: 60000 });
  await p.waitForSelector('#addmore-card:not([hidden])');
  assert.equal(await p.locator('#web-enabled').isChecked(), false);
  await p.selectOption('#addmore-symbol', 'KO');
  await p.fill('#addmore-amount', '100');
  await p.click('#addmore-go');
  await p.waitForSelector('#addmore-body .addmore', { timeout: 60000 });
  const text = await p.locator('#addmore-body').innerText();
  assert.match(text, /KO is 14\.2% of your portfolio now \(\$280\.00\); with \$100\.00 more it would be 18\.8% \(\$380\.00\)\./);
  assert.match(text, /needs a deposit of about \$55\.00 first/);
  assert.match(text, /Turn on Web research in Settings/);
  assert.deepEqual(webCalls, [], 'no web requests while web research is off');
  assert.deepEqual(errors, []);
  await p.close();
});

await step('MCP bridge: list tools and call one end to end', async () => {
  const { Client } = await import(pathToFileURL(join(root, 'bridge/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(join(root, 'bridge/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js')).href);
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(root, 'bridge/server.js')], env: { ...process.env, FOLIOGLASS_PORT: '8799' }, stderr: 'ignore' });
  const client = new Client({ name: 'e2e', version: '0' });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.ok(tools.find((t) => t.name === 'screenshot'));
    // Turn the bridge on in the extension.
    await sw.evaluate(() => chrome.storage.local.set({ bridge: { enabled: true, url: 'ws://127.0.0.1:8799' } }));
    await sw.evaluate(() => chrome.alarms.create('bridge-reconnect', { when: Date.now() }));
    let r;
    for (let i = 0; i < 40; i++) {
      r = await client.callTool({ name: 'tabs_list', arguments: {} });
      if (!r.isError) break;
      await new Promise((res) => setTimeout(res, 250));
    }
    assert.ok(!r.isError, r.content?.[0]?.text);
    const shot = await client.callTool({ name: 'screenshot', arguments: {} });
    assert.equal(shot.content[0].type, 'image');

    // Read-only research mode is the default: no click/type tools, and calling them anyway fails.
    let listed = (await client.listTools()).tools;
    const byName = Object.fromEntries(listed.map((t) => [t.name, t]));
    assert.equal(byName.portfolio_snapshot.annotations.readOnlyHint, true);
    assert.equal(byName.get_text.annotations.readOnlyHint, true);
    for (const t of ['click', 'type', 'press_key', 'hover', 'tab_attach']) assert.ok(!byName[t], `${t} should not be offered in research mode`);
    const clickTry = await client.callTool({ name: 'click', arguments: { x: 10, y: 10 } });
    assert.equal(clickTry.isError, true);
    assert.match(clickTry.content[0].text, /read-only research mode/);
    const offSite = await client.callTool({ name: 'navigate', arguments: { url: 'https://example.com/' } });
    assert.equal(offSite.isError, true);
    assert.match(offSite.content[0].text, /only opens robinhood\.com/);

    // Full control: the tool list grows (Claude Code is told the list changed).
    await sw.evaluate(() => self.folioglass.saveBridgeSettings({ mode: 'full' }));
    for (let i = 0; i < 40 && !listed.some((t) => t.name === 'click'); i++) {
      await new Promise((res) => setTimeout(res, 250));
      listed = (await client.listTools()).tools;
    }
    const click = listed.find((t) => t.name === 'click');
    assert.ok(click, 'click offered in full mode');
    assert.equal(click.annotations.destructiveHint, true);
    await sw.evaluate(() => self.folioglass.saveBridgeSettings({ mode: 'research' }));
    for (let i = 0; i < 40; i++) {
      const r = await client.callTool({ name: 'tabs_list', arguments: {} });
      if (!r.isError) break;
      await new Promise((res) => setTimeout(res, 250));
    }

    // One call returns the calculated portfolio (home fixture, made-up numbers).
    const snapRes = await client.callTool({ name: 'portfolio_snapshot', arguments: {} });
    assert.ok(!snapRes.isError, snapRes.content?.[0]?.text);
    const snap = JSON.parse(snapRes.content[0].text);
    assert.equal(snap.account_value, 1970.36);
    assert.deepEqual(snap.today, { amount: -51.25, percent: -2.05 });
    // BTC renders 1.5 s after the stocks: the snapshot must wait for it.
    assert.deepEqual(snap.holdings.map((h) => h.symbol), ['VTI', 'AAPL', 'KO', 'BTC', 'ZZZ']);
    assert.ok(snap.allocation.some((g) => g.group === 'Crypto'));
    assert.equal(typeof snap.holdings_cover_percent_of_account_value, 'number');
    assert.ok(Array.isArray(snap.layout_warnings));

    // The read was saved; with no older snapshot there's nothing to compare yet.
    let hist = JSON.parse((await client.callTool({ name: 'portfolio_history', arguments: { window: '24h' } })).content[0].text);
    assert.ok(hist.snapshots_saved >= 1);
    assert.equal(hist.comparison, null);

    // Seed a made-up snapshot from 25 h ago: one less VTI share, KO at $60, no BTC.
    await sw.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open('folioglass');
      open.onsuccess = () => {
        const t = open.result.transaction('snapshots', 'readwrite');
        t.objectStore('snapshots').put({
          readAt: Date.now() - 25 * 3600e3, accountValue: 2000, today: null, cash: 45, coverage: 1,
          positions: [
            { symbol: 'VTI', kind: 'etf', quantity: 1.5, price: 300, changePct: 0 },
            { symbol: 'AAPL', kind: 'stock', quantity: 3, price: 190.12, changePct: 0 },
            { symbol: 'KO', kind: 'stock', quantity: 4, price: 60, changePct: 0 },
            { symbol: 'ZZZ', kind: 'stock', quantity: 10, price: 12.5, changePct: 0 },
          ],
        });
        t.oncomplete = resolve;
        t.onerror = () => reject(t.error);
      };
      open.onerror = () => reject(open.error);
    }));
    const hRes = await client.callTool({ name: 'portfolio_history', arguments: { window: '24h', points: true } });
    assert.ok(!hRes.isError, hRes.content?.[0]?.text);
    hist = JSON.parse(hRes.content[0].text);
    const c = hist.comparison;
    assert.ok(c, 'expected a 24h comparison');
    assert.equal(c.from_price_moves, 40); // KO 4 x +$10
    assert.equal(c.from_share_changes, 300 + 200); // +1 VTI at $300, new BTC $200
    assert.equal(c.from_cash_change, 0);
    assert.equal(c.change, 540);
    const by = Object.fromEntries(c.holdings.map((h) => [h.symbol, h]));
    assert.equal(by.BTC.status, 'new');
    assert.equal(by.VTI.status, 'shares changed');
    assert.equal(by.KO.price_change_percent, 16.67);
    assert.ok(hist.points.length >= 2);

    // One holding in depth (stock page with a position block; made-up numbers).
    const kRes = await client.callTool({ name: 'holding_detail', arguments: { symbol: 'ko' } });
    assert.ok(!kRes.isError, kRes.content?.[0]?.text);
    const ko = JSON.parse(kRes.content[0].text);
    assert.equal(ko.held, true);
    assert.deepEqual([ko.position.average_cost, ko.position.shares, ko.position.cost_basis], [60, 4, 240]);
    assert.deepEqual(ko.position.total_return, { amount: 40, pct: 16.67 });
    assert.equal(ko.key_stats.dividendYield, 2.9);
    assert.match(ko.next_earnings.date, /^\d{4}-02-10$/);
    assert.equal(ko.income_received.recent.length, 3);
    assert.equal(ko.news[0].headline, 'Coca-Cola raises its outlook');
    assert.deepEqual(ko.layout_warnings, []);

    // Account history: income, pending dividends, trades.
    const aRes = await client.callTool({ name: 'account_activity', arguments: { scrolls: 1 } });
    assert.ok(!aRes.isError, aRes.content?.[0]?.text);
    const act = JSON.parse(aRes.content[0].text);
    assert.equal(act.items_read, 11);
    assert.equal(act.pending_dividends.length, 2);
    assert.equal(act.recent_trades.length, 2);
    assert.deepEqual(act.layout_warnings, []);

    // Hourly refresh (opt-in) runs on its alarm and records what it did.
    await sw.evaluate(() => chrome.storage.local.set({ autoSnapshot: { enabled: true }, autoSnapshotLast: null }));
    await sw.evaluate(() => chrome.alarms.create('snapshot-hourly', { when: Date.now() }));
    let last = null;
    for (let i = 0; i < 60 && !last; i++) {
      await new Promise((res) => setTimeout(res, 250));
      last = (await sw.evaluate(() => chrome.storage.local.get('autoSnapshotLast'))).autoSnapshotLast;
    }
    assert.ok(last, 'hourly alarm did not record a run');
    assert.ok(last.skipped === null || /looking at the Robinhood tab/.test(last.skipped), `unexpected: ${last.skipped}`);
    assert.equal(snap.concentration.largest.symbol, 'VTI');
    assert.ok(snap.flags.some((f) => /ZZZ down 6\.5% today/.test(f.title)));

    // A second bridge on the same port explains itself instead of "not connected".
    const t2 = new StdioClientTransport({ command: process.execPath, args: [join(root, 'bridge/server.js')], env: { ...process.env, FOLIOGLASS_PORT: '8799' }, stderr: 'ignore' });
    const c2 = new Client({ name: 'e2e-2', version: '0' });
    await c2.connect(t2);
    try {
      await new Promise((res) => setTimeout(res, 300));
      const busy = await c2.callTool({ name: 'tabs_list', arguments: {} });
      assert.equal(busy.isError, true);
      assert.match(busy.content[0].text, /already used, most likely by the Folioglass bridge of another Claude Code session/);
    } finally {
      await c2.close();
    }
  } finally {
    await client.close();
  }
});

await step('a holdings file opens in Settings, shows inside your funds, and a broken one is refused', async () => {
  const raw = sample();
  raw.funds[0].t = 'VTI'; // the home fixture holds VTI and AAPL
  raw.sec.t[0] = 'AAPL';
  const p = await ctx.newPage();
  await p.goto(`chrome-extension://${new URL(sw.url()).host}/sidepanel/panel.html`);
  const file = (name, data) => ({ name, mimeType: 'application/gzip', buffer: gzipSync(JSON.stringify(data)) });
  await p.setInputFiles('#funds-input', file('funds.json.gz', raw));
  await p.waitForFunction(() => /3 funds, file built 2026-12-20/.test(document.getElementById('funds-msg').textContent));
  await p.setInputFiles('#funds-input', file('bad.json.gz', { ...raw, v: 9 }));
  await p.waitForFunction(() => /wasn't used: The file is version 9/.test(document.getElementById('funds-msg').textContent));

  // The service worker reads the same saved file, and it survives a reload.
  const snap = await run('portfolio_snapshot');
  assert.deepEqual(snap.look_through.funds, ['VTI']);
  const aapl = snap.look_through.companies.find((c) => c.symbol === 'AAPL');
  const vti = snap.holdings.find((h) => h.symbol === 'VTI').value;
  assert.ok(Math.abs(aapl.via_funds - vti * 0.7) < 0.02, `${aapl.via_funds} of ${vti}`);
  await p.reload();
  await p.waitForFunction(() => !document.getElementById('inside-card').hidden);
  assert.match(await p.textContent('#inside-body'), /AAPL.*Taiwan.*fee 0\.10%/s);

  await p.evaluate(() => document.getElementById('funds-remove').click());
  await p.waitForFunction(() => /No holdings file/.test(document.getElementById('funds-msg').textContent));
  assert.equal(await p.evaluate(() => document.getElementById('inside-card').hidden), true);
  await p.close();
});

await step('tab_close closes the agent tab', async () => {
  await run('tab_close', { tabId });
  const r = await run('tabs_list');
  assert.equal(r.tabs.length, 0);
});

await ctx.close();
server.close();
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
