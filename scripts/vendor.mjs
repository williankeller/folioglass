// Copies third-party files the extension needs into extension/vendor/: an
// extension can't load code from a CDN or node_modules, and fonts are served
// locally so opening the panel makes no outside requests. Runs on `npm install`.

import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pkg = (name) => dirname(require.resolve(`${name}/package.json`));
const vendor = join(root, 'extension', 'vendor');

const files = [
  [join(pkg('@mlc-ai/web-llm'), 'lib', 'index.js'), 'web-llm.js'],
  // Inter and Space Grotesk, SIL Open Font License 1.1
  [join(pkg('@fontsource-variable/inter'), 'files', 'inter-latin-wght-normal.woff2'), 'fonts/inter.woff2'],
  [join(pkg('@fontsource-variable/inter'), 'LICENSE'), 'fonts/inter-LICENSE.txt'],
  [join(pkg('@fontsource-variable/space-grotesk'), 'files', 'space-grotesk-latin-wght-normal.woff2'), 'fonts/space-grotesk.woff2'],
  [join(pkg('@fontsource-variable/space-grotesk'), 'LICENSE'), 'fonts/space-grotesk-LICENSE.txt'],
  // IBM Plex Mono (Selfprint's mono labels), SIL Open Font License 1.1
  [join(pkg('@fontsource/ibm-plex-mono'), 'files', 'ibm-plex-mono-latin-400-normal.woff2'), 'fonts/ibm-plex-mono-400.woff2'],
  [join(pkg('@fontsource/ibm-plex-mono'), 'files', 'ibm-plex-mono-latin-500-normal.woff2'), 'fonts/ibm-plex-mono-500.woff2'],
  [join(pkg('@fontsource/ibm-plex-mono'), 'LICENSE'), 'fonts/ibm-plex-mono-LICENSE.txt'],
];
for (const [src, dest] of files) {
  mkdirSync(dirname(join(vendor, dest)), { recursive: true });
  copyFileSync(src, join(vendor, dest));
}
console.log(`vendored web-llm ${require('@mlc-ai/web-llm/package.json').version} and fonts -> extension/vendor/`);
