// Builds the trial page for Ask's calculator: the extension's own files, a
// made-up account and the current test score, copied into one folder.
//   node scripts/ask-page.mjs <output folder>

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { score } from './ask-score.mjs';
import { QUESTIONS, NOW } from '../test/fixtures/ask-60.mjs';
import { makeAccount } from '../test/fixtures/ask-account.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2];
if (!out) throw new Error('Give an output folder.');
rmSync(join(out, 'data'), { recursive: true, force: true });
mkdirSync(join(out, 'data'), { recursive: true });

// Every module the calculator reaches, following its imports.
const seen = new Set();
const take = (file) => {
  if (seen.has(file)) return;
  seen.add(file);
  const src = readFileSync(join(root, 'extension/data', file), 'utf8');
  for (const m of src.matchAll(/from '\.\/([\w-]+\.js)'/g)) take(m[1]);
  cpSync(join(root, 'extension/data', file), join(out, 'data', file));
};
take('calculator.js');
take('reader.js');
for (const f of ['reader.bin', 'reader-LICENSE.txt']) cpSync(join(root, 'extension/data', f), join(out, 'data', f));
cpSync(join(root, 'test/fixtures/ask-account.mjs'), join(out, 'ask-account.js'));
cpSync(join(root, 'scripts/ask-page/index.html'), join(out, 'index.html'));

const status = JSON.parse(readFileSync(join(root, 'scripts/ask-page/status.json'), 'utf8'));
const rows = score(QUESTIONS, makeAccount(NOW));
const n = (m) => rows.filter((r) => r.mark === m).length;
status.tests = [
  ...(status.tests ?? []),
  { name: 'Our own 60 questions, made-up account', right: n('right'), wrong: n('wrong'), declined: n('declined'), of: rows.length,
    note: 'Seven of these can’t be answered from the data, and declining them counts as right. The calculator was adjusted while looking at these questions, so this only shows that it works, not how well it handles real people.' },
];
writeFileSync(join(out, 'status.json'), `${JSON.stringify(status, null, 1)}\n`);
console.log([...seen].map((f) => `data/${f}`).concat(['data/reader.bin', 'data/reader-LICENSE.txt', 'ask-account.js', 'index.html', 'status.json']).join('\n'));
