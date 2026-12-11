// Screenshots for the docs and the website, rendered from made-up fixture data
// (never a real account): npm run screenshots [-- <out dir>]  (default docs/screenshots)
// Needs: npm install && npx playwright install chromium. Code-only mode (no model).

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root, launchPanel, seedHistory, readSnapshot } from './fixture-panel.mjs';

const out = process.argv[2] ? resolve(process.argv[2]) : join(root, 'docs', 'screenshots');
mkdirSync(out, { recursive: true });

const { ctx, panelUrl, close } = await launchPanel({
  storage: { folioglassAsked: [{ q: 'Is KO a good dividend stock?', at: Date.now() - 2 * 86400e3, symbols: ['KO'] }] },
});
const p = await ctx.newPage();
await p.goto(panelUrl);
await seedHistory(p);
await p.reload();
await readSnapshot(p);
await p.click('#returns-load');
await p.waitForSelector('#returns-body .as-of', { timeout: 120000 });
await p.bringToFront();

await p.locator('#digest-card').evaluate((e) => { e.hidden = true; }); // keep the first shot about Snapshot itself
await p.locator('#content').evaluate((e) => { e.scrollTop = 0; });
await p.screenshot({ path: join(out, 'snapshot.png') });
// Card shots in a tall viewport, so a long card never scrolls under the panel's sticky tabs.
await p.setViewportSize({ width: 400, height: 2400 });
await p.locator('#digest-card').evaluate((e) => { e.hidden = false; });
await p.locator('#digest-card').screenshot({ path: join(out, 'weekly-digest.png') });
await p.locator('#returns-card').screenshot({ path: join(out, 'returns.png') });
await p.locator('#dividends-card').screenshot({ path: join(out, 'dividends.png') });

// Thinking of adding more? (web research off: numbers only)
await p.selectOption('#addmore-symbol', 'KO');
await p.fill('#addmore-amount', '100');
await p.click('#addmore-go');
await p.waitForSelector('#addmore-body .addmore', { timeout: 60000 });
await p.locator('#addmore-card').screenshot({ path: join(out, 'add-more.png') });
await p.setViewportSize({ width: 400, height: 860 });

await p.click('#tab-flags');
const flag = p.locator('.card.flag', { hasText: 'ZZZ down 6.5% today' });
await flag.getByRole('button', { name: 'Look into it' }).click();
await flag.locator('.look-text').waitFor({ timeout: 60000 });
await flag.evaluate((e) => e.scrollIntoView({ block: 'start' }));
await p.screenshot({ path: join(out, 'flags.png') });

await p.click('#tab-ask');
await p.waitForTimeout(800);
await p.screenshot({ path: join(out, 'ask.png') });

await p.click('#settings-btn');
await p.waitForTimeout(500);
await p.locator('#gpu-info').evaluate((e) => { e.hidden = true; }); // the machine's GPU isn't for the docs
await p.screenshot({ path: join(out, 'settings.png') });
await close();
console.log(`screenshots -> ${out}`);
