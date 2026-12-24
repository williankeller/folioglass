// Shared by scripts/screenshots.mjs and scripts/site-assets.mjs: a local HTTPS
// server with made-up Robinhood pages (test/fixtures plus generated stock pages)
// and the real extension loaded in Playwright's Chromium, with robinhood.com
// mapped to that server inside the test browser only. Made-up numbers only.

import { chromium } from 'playwright';
import { readFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const day = (n) => new Date(Date.now() + n * 86400e3).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
// Made-up stock pages with a position block, in Robinhood's text layout.
const POS = {
  VTI: ['$750.00', '+$90.00 (+13.64%)', '$264.00', '2.5', null, ['Dec 1', 'Sep 1', 'Jun 1']],
  AAPL: ['$570.36', '+$120.36 (+26.75%)', '$150.00', '3', `Expected ${day(6)}, After-Hours`, ['Nov 13', 'Aug 14', 'May 15']],
  KO: ['$280.00', '+$40.00 (+16.67%)', '$60.00', '4', `Expected ${day(12)}, Pre-Market`, ['Oct 1', 'Jul 1', 'Apr 1']],
  BTC: ['$200.00', '-$40.00 (-16.67%)', '$60,000.00', '0.004', null, []],
  ZZZ: ['$125.00', '-$55.00 (-30.56%)', '$18.00', '10', null, []],
};
// A plausible made-up 52-week range around the made-up average cost.
const range = (cost, f) => '$' + (Number(cost.replace(/[$,]/g, '')) * f).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const stockPage = (sym) => {
  const p = POS[sym];
  const lines = [sym, '$1.00', 'Your market value', p[0], "Today's return", '\t\t-$1.00 (-0.40%)', 'Total return', `\t\t${p[1]}`,
    'Your average cost', p[2], `Shares\t\t${p[3]}`, 'Portfolio diversity\t\t10.00%', 'About', 'A company.',
    'Key statistics', 'Dividend yield', sym === 'BTC' || sym === 'ZZZ' ? '—' : '1.60%', '52 Week high', range(p[2], 1.6), '52 Week low', range(p[2], 0.6),
    'News', 'Show more', 'Example Wire2h', `${sym} moves with the broader market`, sym, '1.00%'];
  if (p[4]) lines.push('Earnings', 'Estimated', '$0.50 per share', 'Actual', p[4]);
  lines.push('History', ...p[5].flatMap((d) => [`Dividends from ${sym} Inc`, `Individual · ${d}`, '+$1.00']), 'People also own');
  return `<!doctype html><title>${sym} | Robinhood (fixture)</title><pre>${lines.join('\n')}</pre>`;
};

/** Starts the fixture server and the browser with Folioglass; returns { ctx, sw, panelUrl, close }. */
export async function launchPanel({ viewport = { width: 400, height: 860 }, deviceScaleFactor = 2, recordVideo = null, storage = {} } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'folioglass-fixture-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=robinhood.com',
    '-keyout', join(tmp, 'k'), '-out', join(tmp, 'c')], { stdio: 'ignore' });
  const home = readFileSync(join(root, 'test/fixtures/home.html'), 'utf8');
  const history = readFileSync(join(root, 'test/fixtures/history.html'), 'utf8');
  const server = createServer({ key: readFileSync(join(tmp, 'k')), cert: readFileSync(join(tmp, 'c')) }, (q, r) => {
    const path = new URL(q.url, 'https://x').pathname;
    const m = path.match(/^\/(?:stocks|crypto)\/([A-Z.]+)/);
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    r.end(path === '/' ? home : path === '/account/history' ? history : m && POS[m[1]] ? stockPage(m[1]) : '<pre>Not found</pre>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ext = join(root, 'extension');
  const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
    channel: 'chromium', headless: true, viewport, deviceScaleFactor, ...(recordVideo ? { recordVideo } : {}),
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
      `--host-resolver-rules=MAP robinhood.com 127.0.0.1:${server.address().port}`, '--no-proxy-server', '--ignore-certificate-errors'],
  });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate((s) => chrome.storage.local.set({ folioglassTargets: { ETFs: 50, Stocks: 35, Crypto: 10, Cash: 5 }, aiOfferDismissed: true, ...s }), storage);
  return {
    ctx, sw,
    panelUrl: `chrome-extension://${new URL(sw.url()).host}/sidepanel/panel.html`,
    close: async () => { await ctx.close(); server.close(); },
  };
}

/** A week of made-up history, so the weekly digest and comparisons have something to show. */
export async function seedHistory(p) {
  await p.evaluate(async () => {
    const { saveSnapshot } = await import('../data/store.js');
    const pos = (vti, aapl, ko, zzz, btc) => [
      { symbol: 'BTC', kind: 'crypto', quantity: 0.004, price: btc, changePct: 0 },
      { symbol: 'VTI', kind: 'etf', quantity: vti, price: 305, changePct: 0 },
      { symbol: 'AAPL', kind: 'stock', quantity: 3, price: aapl, changePct: 0 },
      { symbol: 'KO', kind: 'stock', quantity: 4, price: ko, changePct: 0 },
      { symbol: 'ZZZ', kind: 'stock', quantity: 10, price: zzz, changePct: 0 },
    ];
    await saveSnapshot({ readAt: Date.now() - 8 * 86400e3, accountValue: null, today: null, buyingPower: 95, coverage: 1, positions: pos(2, 182, 68, 15.2, 52500) });
  });
}

/** Launch Robinhood from the panel and wait for the Snapshot. */
export async function readSnapshot(p) {
  await p.click('#rh-launch');
  await p.waitForFunction(() => document.querySelector('#stat-today').textContent.includes('51.25'), null, { timeout: 60000 });
}
