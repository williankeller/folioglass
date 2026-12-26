// Builds the private check of Ask on a real account: a copy of the extension
// whose side panel asks the questions one at a time. The copy can't reach any
// site but Robinhood in the user's own tab. extension/ itself isn't touched.
//   node scripts/ask-check.mjs <questions.json> <output folder> [oracle.mjs]
// Or, for someone who already uses Folioglass and has history saved in it: puts
// the check into the folder Chrome has loaded, and takes it out again. Chrome
// names an unpacked extension after its folder, so the history stays with it.
//   node scripts/ask-check.mjs <questions.json> --into <folder> [oracle.mjs]
//   node scripts/ask-check.mjs --remove <folder>
// questions.json: [{ id, q, reading?, kind?, stratum?, compute? }]. An
// oracle.mjs next to it is used too. Steps for the owner: scripts/ask-check.md

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/** keepPermissions: leave the optional ones, so what the owner allowed in their own Folioglass isn't taken back. */
export function build(questionsFile, output, oracleFile = null, { keepPermissions = false } = {}) {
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
  // Chrome stores the background worker, and can keep running the stored one after the
  // files changed. It looks again when the version differs, and a new file name is
  // never the stored one. Both are new each time; --remove brings the old ones back.
  const stamp = Date.now();
  const worker = `check-worker-${stamp.toString(36)}.js`;
  writeFileSync(join(out, worker), `import './${manifest.background.service_worker}';\n// Take over from the stored worker now, not when Chrome is done with it.\nself.addEventListener('install', () => self.skipWaiting());\n`);
  manifest.background.service_worker = worker;
  manifest.version = `${manifest.version.split('.').slice(0, 3).join('.')}.${(Math.floor(stamp / 1000) % 65000) + 1}`;
  manifest.description = 'A private test copy of Folioglass. It only talks to Robinhood in your own tab. Remove it when you’re done.';
  manifest.action.default_title = NAME;
  manifest.side_panel.default_path = 'check/check.html';
  if (!keepPermissions) delete manifest.optional_host_permissions;
  manifest.content_security_policy.extension_pages = CSP;
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { out, questions: questions.length, oracle, fonts: existsSync(join(out, 'vendor/fonts')) };
}

// ---- Into the folder Chrome already has loaded ------------------------------------------

const hashOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const manifestOf = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); } catch { return null; } };
const exists = (file) => { try { return lstatSync(file); } catch { return null; } };
/** Every file under a folder, as relative paths with forward slashes. */
const filesIn = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));
/** Never half a file, even if this is interrupted. */
const put = (from, to) => { copyFileSync(from, `${to}.new`); renameSync(`${to}.new`, to); };
/** The saved history's format. 0: a version from before there was any. */
const formatOf = (dir) => { try { return Number(readFileSync(join(dir, 'data/store.js'), 'utf8').match(/const VERSION = (\d+)/)[1]); } catch { return 0; } };

/** The extension folder meant: the one with manifest.json, or a Folioglass project's extension/. */
function loadedFolder(folder) {
  const dir = resolve(folder);
  for (const d of [dir, join(dir, 'extension')]) if ([NAME, 'Folioglass'].includes(manifestOf(d)?.name)) return realpathSync(d);
  throw new Error(`${dir} isn’t a Folioglass folder. Give the one shown for Folioglass in chrome://extensions, under Details, “Loaded from”.`);
}
const backupOf = (target) => `${target}-before-check`;

/** Files with changes git hasn't saved, relative to the folder; [] outside git. */
function uncommitted(target) {
  let inGit = false;
  for (let d = target; ; d = dirname(d)) { if (existsSync(join(d, '.git'))) { inGit = true; break; } if (d === dirname(d)) break; }
  if (!inGit) return [];
  try {
    const git = (...args) => execFileSync('git', ['-C', target, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });
    const prefix = git('rev-parse', '--show-prefix').trim();
    return git('status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', '.').split('\0').filter(Boolean).map((l) => l.slice(3)).filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
  } catch (e) {
    throw new Error(`Git couldn’t say whether this folder has unsaved changes, so nothing was changed. ${String(e.stderr || e.message).trim()}`);
  }
}

/** Adds the check to a loaded folder. Everything it replaces is kept next to it first. */
export function into(questionsFile, folder, oracleFile = null) {
  const target = loadedFolder(folder);
  const backup = backupOf(target);
  if (existsSync(backup)) throw new Error(`The check is already in this folder. Take it out first: node scripts/ask-check.mjs --remove "${target}"`);
  if (manifestOf(target).name === NAME) throw new Error('This folder is a separate copy made for the check. Choose your own Folioglass folder.');
  const [mine, theirs] = [formatOf(extension), formatOf(target)];
  // Chrome won't open saved data again with a version that knows only an older format.
  if (theirs && theirs < mine) throw new Error('This Folioglass is too old: its saved history would be converted, and it couldn’t open it afterwards. Update that Folioglass first (your history is kept), then try again.');
  if (theirs > mine) throw new Error('This Folioglass is newer than the check. Get the latest check and try again.');

  const tmp = mkdtempSync(join(tmpdir(), 'folioglass-check-'));
  try {
    const made = build(questionsFile, join(tmp, 'copy'), oracleFile, { keepPermissions: true });
    const added = {};
    const replaced = {};
    for (const f of filesIn(made.out)) {
      const now = exists(join(target, f));
      if (now && !now.isFile()) throw new Error(`${join(target, f)} isn’t an ordinary file, so nothing was changed.`);
      for (let d = dirname(f); d !== '.'; d = dirname(d)) { const x = exists(join(target, d)); if (x && !x.isDirectory()) throw new Error(`${join(target, d)} isn’t an ordinary folder, so nothing was changed.`); }
      const after = hashOf(join(made.out, f));
      if (!now) added[f] = after;
      else { const before = hashOf(join(target, f)); if (before !== after) replaced[f] = { before, after }; }
    }
    const lost = uncommitted(target).filter((f) => f in replaced);
    if (lost.length) throw new Error(`These files have changes that aren’t saved in git, so nothing was changed. Commit them or put them back first:\n${lost.join('\n')}`);
    const folders = [...new Set(Object.keys(added).flatMap((f) => { const out = []; for (let d = dirname(f); d !== '.'; d = dirname(d)) out.push(d); return out; }))].filter((d) => !exists(join(target, d)));

    // The whole backup is there, under its final name, before anything changes.
    const draft = mkdtempSync(`${backup}-`);
    try {
      for (const f of Object.keys(replaced)) { mkdirSync(dirname(join(draft, 'files', f)), { recursive: true }); copyFileSync(join(target, f), join(draft, 'files', f)); }
      writeFileSync(join(draft, 'record.json'), `${JSON.stringify({ note: 'Kept by scripts/ask-check.mjs. Its --remove needs this folder and deletes it.', target, added, replaced, folders }, null, 1)}\n`);
      renameSync(draft, backup);
    } catch (e) { rmSync(draft, { recursive: true, force: true }); throw e; }
    // The manifest goes last: until then Chrome still sees the version that was there.
    const order = [...Object.keys(added), ...Object.keys(replaced)].sort((a, b) => (a === 'manifest.json') - (b === 'manifest.json'));
    for (const f of order) { mkdirSync(dirname(join(target, f)), { recursive: true }); put(join(made.out, f), join(target, f)); }
    return { ...made, out: target, backup, added: Object.keys(added).length, replaced: Object.keys(replaced).length, fonts: existsSync(join(target, 'vendor/fonts')) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Takes the check out again: deletes what it added and puts back what it replaced, or changes nothing. */
export function remove(folder) {
  const dir = resolve(folder);
  const target = [dir, join(dir, 'extension')].filter((d) => existsSync(d)).map((d) => realpathSync(d)).find((d) => existsSync(join(backupOf(d), 'record.json')));
  if (!target) throw new Error(`The check isn’t in ${dir}, so there’s nothing to take out.`);
  const backup = backupOf(target);
  const { added, replaced, folders } = JSON.parse(readFileSync(join(backup, 'record.json'), 'utf8'));
  const state = (f) => { const x = exists(join(target, f)); return !x ? null : x.isFile() ? hashOf(join(target, f)) : 'other'; };
  const changed = [
    ...Object.entries(added).filter(([f, after]) => ![null, after].includes(state(f))).map(([f]) => f),
    // Already as before: an earlier run was interrupted.
    ...Object.entries(replaced).filter(([f, x]) => ![x.before, x.after].includes(state(f))).map(([f]) => f),
  ];
  if (changed.length) throw new Error(`These files were changed after the check was added, so nothing was touched:\n${changed.join('\n')}\nThe originals are in ${join(backup, 'files')}.`);
  const broken = Object.entries(replaced).filter(([f, x]) => !existsSync(join(backup, 'files', f)) || hashOf(join(backup, 'files', f)) !== x.before).map(([f]) => f);
  if (broken.length) throw new Error(`The kept originals in ${backup} are damaged or missing, so nothing was touched:\n${broken.join('\n')}`);
  for (const [f, x] of Object.entries(replaced)) if (state(f) !== x.before) put(join(backup, 'files', f), join(target, f));
  for (const f of Object.keys(added)) rmSync(join(target, f), { force: true });
  for (const d of folders.sort((a, b) => b.length - a.length)) { try { rmdirSync(join(target, d)); } catch { /* someone else's file is in it: it stays */ } }
  rmSync(backup, { recursive: true });
  return { target, added: Object.keys(added).length, replaced: Object.keys(replaced).length };
}

const USAGE = `Usage:
  node scripts/ask-check.mjs <questions.json> <output folder> [oracle.mjs]     a separate copy
  node scripts/ask-check.mjs <questions.json> --into <folder> [oracle.mjs]     into the Folioglass you already use
  node scripts/ask-check.mjs --remove <folder>                                 take it out again`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const [first, second, third, fourth] = args;
  const say = (r) => `${r.questions} questions, ${r.oracle ? `independent sums from ${r.oracle}` : 'no independent sums (no oracle.mjs)'}.${r.fonts ? '' : '\nThe fonts aren’t there (run npm install first for the real look); everything still works.'}`;
  try {
    if (first === '--remove' && second && args.length === 2) {
      const r = remove(second);
      console.log(`${r.target} is as it was before: ${r.replaced} files put back, ${r.added} removed.\nNext: click the reload arrow on Folioglass in chrome://extensions.`);
    } else if (second === '--into' && third) {
      const r = into(first, third, fourth);
      console.log(`The check is in ${r.out}\n${say(r)}\nWhat was there is kept in ${r.backup}. Leave that folder alone.\nNext: click the reload arrow on Folioglass in chrome://extensions.\nAfterwards: node scripts/ask-check.mjs --remove "${r.out}"`);
    } else if (first && second && !args.some((x) => x.startsWith('--'))) {
      const r = build(first, second, third);
      console.log(`Ready: ${r.out}\n${say(r)}\nNext: load this folder in chrome://extensions. The steps are in scripts/ask-check.md.`);
    } else throw new Error(USAGE);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
