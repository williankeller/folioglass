// Builds the private check of Ask on a real account: a copy of the extension
// whose side panel asks the questions one at a time. The copy can't reach any
// site but Robinhood in the user's own tab. extension/ itself isn't touched.
//   node scripts/ask-check.mjs <questions.json> <output folder> [oracle.mjs]
// questions.json: [{ id, q, reading?, kind?, stratum?, compute? }]. An
// oracle.mjs next to it is used too. Steps for the owner: scripts/ask-check.md

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ABBREVIATIONS } from '../extension/data/tickers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extension = join(root, 'extension');
const page = join(root, 'scripts/ask-check');
const NAME = 'Folioglass private check';
const inside = (file, dir) => file === dir || file.startsWith(dir + sep);

/** Only Robinhood, in the user's own tab: the copy's own pages and its service worker may not connect anywhere. */
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

export function checkQuestions(list) {
  if (!Array.isArray(list) || !list.length) throw new Error('The questions file must be a list: [{ "id": "...", "q": "..." }, ...].');
  const seen = new Set();
  return list.map((x, i) => {
    const id = String(x?.id ?? '').trim();
    const q = String(x?.q ?? '').trim();
    if (!id || !q) throw new Error(`Question ${i + 1} needs an id and a q.`);
    if (seen.has(id)) throw new Error(`Two questions have the id "${id}".`);
    seen.add(id);
    const out = { id, q };
    if (x.reading) out.reading = String(x.reading);
    if (x.compute) out.compute = String(x.compute);
    // These labels are in the text that gets copied, so they may only be labels.
    for (const k of ['kind', 'stratum']) {
      if (x[k] == null || x[k] === '') continue;
      const label = String(x[k]);
      const ticker = label.match(/\b[A-Z]{2,5}\b/g)?.find((w) => !ABBREVIATIONS.has(w));
      if (label.length > 40 || /[?$\n]/.test(label) || ticker) throw new Error(`Question "${id}": the ${k} "${label}" must be a short label without tickers, amounts or a question${ticker ? ` ("${ticker}" looks like a ticker)` : ''}, because the counts are copied with it.`);
      out[k] = label;
    }
    return out;
  });
}

/** Copies oracle.mjs and what it imports. Imports of the extension's own files point at the copy. */
function copyOracle(entry, out) {
  const names = new Map();
  const take = (file) => {
    if (names.has(file)) return names.get(file);
    if (!/\.m?js$/.test(file)) throw new Error(`${entry} imports ${file}; only .js and .mjs files can be used.`);
    const name = names.size ? `oracle-${names.size}-${basename(file).replace(/\.mjs$/, '.js')}` : 'oracle.js';
    names.set(file, name);
    const src = readFileSync(file, 'utf8');
    if (/\bimport\s*\(/.test(src)) throw new Error(`${file} uses import(...); use plain imports at the top.`);
    writeFileSync(join(out, name), src.replace(/^(\s*(?:import|export)\b[^'";]*?(?:\bfrom\s*)?)(['"])([^'"]+)\2/gm, (all, lead, quote, spec) => {
      if (/^\s*export\b/.test(lead) && !/\bfrom\s*$/.test(lead)) return all;
      if (!spec.startsWith('.')) throw new Error(`${file} imports "${spec}", which isn't available in the browser. Only the project's own files can be used.`);
      const target = resolve(dirname(file), spec);
      return `${lead}${quote}${inside(target, extension) ? `../${relative(extension, target).split(sep).join('/')}` : `./${take(target)}`}${quote}`;
    }));
    return name;
  };
  take(resolve(entry));
}

export function build(questionsFile, output, oracleFile = null) {
  const out = resolve(output);
  const questions = checkQuestions(JSON.parse(readFileSync(questionsFile, 'utf8')));
  if (inside(out, extension) || inside(extension, out)) throw new Error('Choose an output folder outside extension/: the check must never be part of the real extension.');
  if (existsSync(out) && readdirSync(out).length) {
    // Only ever replace a folder this script made.
    const made = (() => { try { return JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')).name === NAME; } catch { return false; } })();
    if (!made) throw new Error(`${out} already has other files in it. Choose an empty or new folder.`);
    rmSync(out, { recursive: true });
  }
  mkdirSync(out, { recursive: true });
  cpSync(extension, out, { recursive: true });
  const check = join(out, 'check');
  mkdirSync(check);
  for (const f of ['check.html', 'check.css', 'check.js', 'core.js']) cpSync(join(page, f), join(check, f));
  writeFileSync(join(check, 'questions.js'), `export default ${JSON.stringify(questions, null, 1)};\n`);
  const beside = join(dirname(resolve(questionsFile)), 'oracle.mjs');
  const oracle = oracleFile ?? (existsSync(beside) ? beside : null);
  if (oracle) copyOracle(oracle, check);
  else writeFileSync(join(check, 'oracle.js'), 'export {}; // no independent sums were given\n');

  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  manifest.name = NAME;
  manifest.description = 'A private test copy of Folioglass. It only talks to Robinhood in your own tab. Remove it when you’re done.';
  manifest.action.default_title = NAME;
  manifest.side_panel.default_path = 'check/check.html';
  delete manifest.optional_host_permissions;
  manifest.content_security_policy.extension_pages = CSP;
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { out, questions: questions.length, oracle, fonts: existsSync(join(out, 'vendor/fonts')) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [questionsFile, output, oracleFile] = process.argv.slice(2);
  if (!questionsFile || !output) {
    console.error('Usage: node scripts/ask-check.mjs <questions.json> <output folder> [oracle.mjs]');
    process.exit(1);
  }
  try {
    const r = build(questionsFile, output, oracleFile);
    console.log(`Ready: ${r.out}\n${r.questions} questions, ${r.oracle ? `independent sums from ${r.oracle}` : 'no independent sums (no oracle.mjs)'}.${r.fonts ? '' : '\nThe fonts aren’t there (run npm install first for the real look); everything still works.'}\nNext: load this folder in chrome://extensions. The steps are in scripts/ask-check.md.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
