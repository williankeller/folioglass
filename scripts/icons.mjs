// Renders the toolbar icons (extension/icons/icon{16,48,128}.png) from one SVG:
// a sand rising graph on Folioglass's umber. npm run icons
// The side panel's logo uses the same graph (sidepanel/panel.html).

import { chromium } from 'playwright';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const UMBER = '#6f5433';
const SAND = '#f4ecdf';

// 24-unit grid, like the panel's icons. Small sizes get a heavier line so it stays readable.
const svg = (size) => {
  const stroke = size <= 16 ? 3 : size <= 48 ? 2.4 : 2.1;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">
  <rect width="24" height="24" rx="${size <= 16 ? 5 : 5.5}" fill="${UMBER}"/>
  <g fill="none" stroke="${SAND}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="5 16.5 9.5 12 12.5 14.5 18.5 8"/>
    <polyline points="14 8 18.5 8 18.5 12.5"/>
  </g>
</svg>`;
};

const browser = await chromium.launch({ channel: 'chromium', headless: true });
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const size of [16, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`);
  await page.locator('svg').screenshot({ path: join(root, 'extension', 'icons', `icon${size}.png`), omitBackground: true });
}
await browser.close();
console.log('icons -> extension/icons/icon{16,48,128}.png');
