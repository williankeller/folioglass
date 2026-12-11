// The website's demo video: Folioglass's side panel on made-up fixture data, driven
// by a script (no real account, AI off). npm run demo -- <out dir>
// Writes demo.mp4 (H.264, via ffmpeg) and demo-poster.png.

import { mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { root, launchPanel, seedHistory, readSnapshot } from './fixture-panel.mjs';

const out = process.argv[2] ? resolve(process.argv[2]) : join(root, 'test', 'output', 'demo');
const raw = join(out, 'raw');
mkdirSync(raw, { recursive: true });

const W = 400, H = 860;
const { ctx, panelUrl, close } = await launchPanel({
  // Recorded at twice the panel's size: a 2x viewport with the panel zoomed 2x (the
  // recorder captures CSS pixels, so a 2x device scale alone leaves the panel in a corner).
  viewport: { width: W * 2, height: H * 2 }, deviceScaleFactor: 1,
  recordVideo: { dir: raw, size: { width: W * 2, height: H * 2 } },
  storage: { folioglassAsked: [{ q: 'Is KO a good dividend stock?', at: Date.now() - 2 * 86400e3, symbols: ['KO'] }] },
});
// Prepare history in a throwaway page, then record one clean page.
const prep = await ctx.newPage();
await prep.goto(panelUrl);
await seedHistory(prep);
await prep.close();

const p = await ctx.newPage();
const t0 = Date.now(); // the recording starts with the page
const pause = (ms) => p.waitForTimeout(ms);
const glide = async (to, steps = 24) => { // smooth scroll of the panel's content
  const from = await p.locator('#content').evaluate((e) => e.scrollTop);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await p.locator('#content').evaluate((e, y) => { e.scrollTop = y; }, from + (to - from) * (t * t * (3 - 2 * t)));
    await pause(28);
  }
};
const scrollTo = async (sel) => glide(await p.locator(sel).evaluate((e) => {
  const c = document.querySelector('#content');
  return c.scrollTop + e.getBoundingClientRect().top - c.getBoundingClientRect().top - 12;
}));

await p.goto(panelUrl);
await p.evaluate(() => { document.documentElement.style.zoom = '2'; });
await pause(1200);
await readSnapshot(p);
const start = Math.max(0, (Date.now() - t0) / 1000 - 0.6); // trim the wait for the first read
await p.locator('#digest-card').evaluate((e) => { e.hidden = true; });
await pause(2200);
await scrollTo('#alloc-bar'); await pause(1800);
await scrollTo('#conc-rows'); await pause(1500);
// Returns & income: reads each holding's page
await scrollTo('#returns-card');
await p.click('#returns-load');
await p.waitForSelector('#returns-body .as-of', { timeout: 120000 });
await pause(1500);
await scrollTo('#dividends-card'); await pause(2200);
// Thinking of adding more?
await scrollTo('#addmore-card');
await p.selectOption('#addmore-symbol', 'KO'); await pause(500);
await p.fill('#addmore-amount', '100'); await pause(500);
await p.click('#addmore-go');
await p.waitForSelector('#addmore-body .addmore', { timeout: 60000 });
await pause(900);
await scrollTo('#addmore-body'); await pause(3200);
// Flags: Look into it
await p.click('#tab-flags'); await pause(1500);
const flag = p.locator('.card.flag', { hasText: 'ZZZ down 6.5% today' });
await flag.evaluate((e) => e.scrollIntoView({ block: 'center' })); await pause(800);
await flag.getByRole('button', { name: 'Look into it' }).click();
await flag.locator('.look-text').waitFor({ timeout: 60000 });
await flag.evaluate((e) => e.scrollIntoView({ block: 'start' })); await pause(3500);
// Ask: suggestions from your numbers
await p.click('#tab-ask'); await pause(3500);
const video = p.video();
await p.close();
const webm = await video.path();
await close();

// H.264 MP4 for every browser, plus a poster frame.
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', start.toFixed(2), '-i', webm, '-vf', 'scale=800:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(out, 'demo.mp4')]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1.5', '-i', join(out, 'demo.mp4'), '-frames:v', '1', join(out, 'demo-poster.png')]);
rmSync(raw, { recursive: true, force: true });
console.log(`demo -> ${out}/demo.mp4 (${readdirSync(out).join(', ')})`);
