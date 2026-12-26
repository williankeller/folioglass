// The private check's page (scripts/ask-check.mjs puts it in a copy of the
// extension, as its side panel). It reads the account the way the app does,
// works every question out with Ask's calculator, and asks the owner to mark
// what needs a person. No network requests: Robinhood is read through the
// user's own tab, and everything is kept in this Chrome profile.

import QUESTIONS from './questions.js';
import * as oracle from './oracle.js';
import { screenFor, sumFor, normal, compareSum, plan, nextItem, choices, tally, meaning, countLine, countsText, wordingText, readReport, readText, hash } from './core.js';
import { initSession } from '../sidepanel/session.js';
import { createBrowser } from '../sidepanel/browse.js';
import { readEveryHolding } from '../sidepanel/details.js';
import { renderAnswer } from '../sidepanel/answer.js';
import { workOut } from '../data/asking.js';
import { makeBook } from '../data/calculator.js';
import { parseHome, homeWarnings, fmtMoney } from '../data/portfolio.js';
import { asOf, fromRecord } from '../data/history.js';
import { saveSnapshot, allSnapshots, saveDetails, latestDetails } from '../data/store.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const SIGNED_OUT = 'You’re signed out of Robinhood. Sign in yourself on Robinhood’s page, then try again.';

// ---- The extension's tools ---------------------------------------------------------

let port = null;
let seq = 0;
const waiting = new Map();
function connect() {
  port = chrome.runtime.connect({ name: 'panel' });
  port.onMessage.addListener((m) => {
    const w = m.replyTo && waiting.get(m.replyTo);
    if (!w) return;
    waiting.delete(m.replyTo);
    if (m.ok) w.resolve(m); else w.reject(new Error(m.error));
  });
  // Chrome puts the service worker to sleep now and then: connect again when it's next needed.
  port.onDisconnect.addListener(() => {
    port = null;
    for (const w of waiting.values()) w.reject(new Error('Folioglass was restarted during this. Try again.'));
    waiting.clear();
  });
}
function request(type, payload = {}) {
  if (!port) connect();
  const reqId = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(reqId, { resolve, reject });
    port.postMessage({ type, reqId, ...payload });
  });
}
const run = async (name, input) => (await request('run', { name, input })).result;
const browser = createBrowser(run, () => request('stop-reading'));

// ---- State ---------------------------------------------------------------------------

const KEY = `askCheck:${hash(JSON.stringify(QUESTIONS))}`; // other questions start their own check
const fresh = () => ({ seed: String(crypto.getRandomValues(new Uint32Array(1))[0]), marks: {}, notes: {}, done: [], lookAll: false, read: false, charts: {}, homeWarnings: [] });
let saved = fresh(); // what chrome.storage keeps
let account = null; // { now, snap, records, details, targets, charts }: what Ask and the sums work from
let items = []; // the questions with their answers, in the order they're asked
let current = null; // the item on screen
let view = 'read';
let busy = null; // AbortController of a read in progress
let session = null;
const save = () => chrome.storage.local.set({ [KEY]: saved });

/** The account as saved, or null before the first read. */
async function loadAccount() {
  const [records, details, { folioglassTargets }] = await Promise.all([allSnapshots(), latestDetails(), chrome.storage.local.get('folioglassTargets')]);
  if (!records.length) return null;
  const snap = fromRecord(records.at(-1));
  return { now: Math.max(snap.readAt, details?.readAt ?? 0), snap, records, details: details ?? null, targets: folioglassTargets ?? null, charts: saved.charts };
}

/** Works every question out from the same numbers. readChart: reads a chart period that isn't there yet. */
async function workOutAll({ readChart = null } = {}) {
  const out = [];
  const given = structuredClone(account); // the sums get their own copy
  for (const q of QUESTIONS) {
    const r = await workOut(q.q, {
      numbers: () => ({ snap: account.snap, records: account.records, details: account.details, targets: account.targets, homeWarnings: saved.homeWarnings }),
      charts: saved.charts,
      now: () => account.now, // everything as of the read, the same for Ask and the independent sum
      reads: {
        home: async () => null, // read already
        details: async () => null,
        chart: async (symbol, period) => (readChart ? readChart(symbol, period) : null),
      },
    });
    let sum;
    const compute = sumFor(q, oracle);
    try { sum = compareSum(r, compute && normal(await compute({ ...given, charts: { ...saved.charts } }))); } catch (e) { console.warn(q.id, e); sum = compareSum(r, null, true); }
    out.push({ q, r, sum, screen: screenFor(r) });
  }
  items = plan(out, saved);
}

// ---- Views ---------------------------------------------------------------------------------

function show(name) {
  view = name;
  for (const v of ['read', 'ask', 'end']) { $(`view-${v}`).hidden = v !== name; $(`foot-${v}`).hidden = v !== name; }
  $('to-read').hidden = name === 'read';
  if (name === 'read') renderRead();
  $('content').scrollTop = 0;
}

const toMark = () => items.filter((x) => x.look && !saved.marks[x.q.id]).length;

function renderRead() {
  const connected = session?.state === 'connected';
  $('rh-card').hidden = connected || (!!busy && session?.state === 'idle');
  $('read-card').hidden = !connected && !busy;
  const read = saved.read && !!account; // numbers from before this check don't count: they may be weeks old
  $('report-card').hidden = !read || !!busy;
  $('foot-read').hidden = view !== 'read' || !read || !items.length || !!busy;
  $('read-stop').hidden = !busy;
  $('read-go').hidden = !!busy;
  $('read-bar').hidden = $('read-now').hidden = !busy;
  $('read-go').className = `btn${read ? '' : ' primary'}`;
  $('read-go').textContent = read ? 'Read everything again' : 'Read everything';
  $('read-title').textContent = busy ? 'Reading your account' : read ? 'Your account is read' : 'Read your account';
  $('read-text').textContent = busy ? 'Keep the Robinhood tab in front until this is done.'
    : read ? `Home page read ${asOf(account.snap.readAt)}.${account.details ? ` Returns and History read ${asOf(account.details.readAt)}.` : ''}`
      : 'This opens your home page, each holding’s page and your History, one after the other. It takes about 3 seconds a holding, and a little longer for History.';
  if (!read) return;

  const rows = report();
  $('report').replaceChildren(...rows.map((r) => {
    const li = el('li', r.state);
    const mark = el('span', 'mark', { yes: '✓', partly: '~', no: '✕' }[r.state]);
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', { yes: 'Read', partly: 'Partly read', no: 'Not read' }[r.state]);
    li.append(mark, el('span', 'part', r.part), el('span', 'text', `${r.text[0].toUpperCase()}${r.text.slice(1)}`));
    return li;
  }));
  const raw = [...saved.homeWarnings, ...(account.details?.warnings ?? [])];
  $('report-raw').hidden = !raw.length;
  $('report-warnings').replaceChildren(...raw.map((w) => el('li', null, w)));
  $('report-targets').hidden = !!account.targets;
  const left = toMark();
  const count = `${left} question${left === 1 ? '' : 's'}`;
  $('start').textContent = !left ? 'See the counts' : Object.keys(saved.marks).length ? `Carry on, ${count} left` : `Start, ${count} to look at`;
}
const report = () => readReport({ ...account, homeWarnings: saved.homeWarnings, now: Date.now() });

// ---- Reading ---------------------------------------------------------------------------------

const abortIfStopped = (signal) => { if (signal.aborted) throw new DOMException('Aborted', 'AbortError'); };

/** The home page, saved as a snapshot like the app does. */
async function readHome(signal) {
  const raw = await browser.readHome(signal, { active: true });
  if (raw?.signedOut) { session.noteSignedOut(); throw new Error(SIGNED_OUT); }
  const snap = parseHome(raw);
  if (!snap) throw new Error('Your holdings weren’t found on the Robinhood home page. Its layout may have changed.');
  saved.homeWarnings = homeWarnings(raw, snap);
  await saveSnapshot(snap);
  await save();
  account = await loadAccount();
  return snap;
}

async function readEverything() {
  busy = new AbortController();
  const { signal } = busy;
  signal.addEventListener('abort', () => browser.stopReading().catch(() => {}), { once: true });
  $('read-error').hidden = true;
  const say = (text, done = null, total = null) => {
    $('read-now').textContent = text;
    if (total) { $('read-bar').max = total; $('read-bar').value = done; } else $('read-bar').removeAttribute('value');
  };
  show('read');
  const me = await chrome.tabs.getCurrent().catch(() => null); // only when this page is open as a tab
  try {
    // History only loads on a tab that's in front.
    const tab = await browser.agentTab();
    if (tab) await run('tab_activate', { tabId: tab.tabId });
    say('Reading your home page…');
    const snap = await readHome(signal);
    abortIfStopped(signal);
    const { stopped, signedOut, record } = await readEveryHolding(browser, snap.positions.map((p) => p.symbol), {
      signal,
      onProgress: ({ done, total, current: at }) => say(`Reading ${at === 'History' ? 'your History' : `${at}’s page`} (${done + 1} of ${total})…`, done, total),
    });
    if (stopped) abortIfStopped(signal);
    if (signedOut) { session.noteSignedOut(); throw new Error(SIGNED_OUT); }
    if (record) await saveDetails(record);
    saved.read = true;
    account = await loadAccount();
    saved.charts = account.charts = {};
    say('Working out the answers…');
    await workOutAll({
      readChart: async (symbol, period) => {
        abortIfStopped(signal);
        say(`Reading ${symbol}’s ${period} chart…`);
        try {
          const r = await browser.run('chart_period', { symbol, period });
          return r.change && { amount: r.change.amount_per_share, pct: r.change.percent, label: r.change.label };
        } catch { return null; }
      },
    });
    abortIfStopped(signal);
    // Prices moved while the holdings were read: start from the latest.
    say('Reading your home page once more, for the latest prices…');
    await readHome(signal);
    await workOutAll();
  } catch (e) {
    if (e.name !== 'AbortError') {
      $('read-error').textContent = e.message;
      $('read-error').hidden = false;
    }
    account = await loadAccount().catch(() => account);
    if (account) await workOutAll();
  } finally {
    await save();
    busy = null;
    if (me) await chrome.tabs.update(me.id, { active: true }).catch(() => {});
    renderRead();
  }
}

/** During the questions: today's prices again, and every answer with them. */
async function readHomeAgain() {
  if (busy) return;
  busy = new AbortController();
  renderButtons();
  const line = $('again-text');
  line.hidden = false;
  line.textContent = 'Reading the home page…';
  try {
    await readHome(busy.signal);
    await workOutAll();
    const again = items.find((x) => x.q.id === current?.q.id);
    if (again) { again.look = true; showItem(again, { keepNote: true }); }
    line.hidden = true;
  } catch (e) {
    line.hidden = false;
    line.textContent = e.message;
  } finally {
    busy = null;
    renderButtons();
  }
}

// ---- One question at a time ---------------------------------------------------------------------

const count = (v, unit) => (unit === 'usd' ? fmtMoney(v) : unit === 'pct' ? `${v}%` : unit === 'date' ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : v.toLocaleString('en-US', { maximumFractionDigits: 6 }));

function renderSum(x) {
  const box = $('sum');
  const { state, rows, note } = x.sum;
  box.hidden = state === 'none' && !note;
  if (state === 'disagree') $('answer').before(box); else $('answer').after(box); // a difference is seen first
  box.className = `card sum${state === 'disagree' ? ' differs' : ''}`;
  box.replaceChildren(el('h4', null, state === 'disagree' ? 'The independent sum differs' : state === 'agree' ? 'The independent sum agrees' : 'Independent sum'));
  if (rows.length) {
    const ul = el('ul');
    ul.append(...rows.map((r) => {
      const li = el('li', r.same ? null : 'differs');
      li.append(el('span', null, r.text ?? count(r.v, r.unit)), el('span', 'is', r.same ? '✓ in the answer' : '✕ not in the answer'));
      return li;
    }));
    box.append(ul);
  }
  const why = note ?? (state === 'disagree' ? 'At least one of them is wrong. Go by the amounts on Robinhood, not by either.' : state === 'agree' ? 'You’re shown 1 in 5 of these, in case both are wrong the same way.' : null);
  if (why) box.append(el('p', null, why));
}

function showItem(x, { keepNote = false } = {}) {
  if (view !== 'ask') show('ask');
  current = x;
  const group = items.filter((y) => y.look && y.screen.key === x.screen.key);
  const look = items.filter((y) => y.look);
  const done = look.filter((y) => saved.marks[y.q.id]).length;
  $('place').textContent = `${x.screen.title}, ${group.indexOf(x) + 1} of ${group.length}`;
  $('left').textContent = `${look.length - done} left`;
  $('bar').max = look.length;
  $('bar').value = done;
  $('q').textContent = x.q.q;
  $('reading').hidden = !x.q.reading;
  $('reading').textContent = x.q.reading ? `Meant as: ${x.q.reading}` : '';

  // The answer as Ask shows it: the same warnings, working and as-of line.
  const { r } = x;
  const answered = r.parts.filter((p) => p.status === 'answered');
  const usedDetails = answered.length && ['details', 'returns', 'activity'].some((k) => r.used.has(k)) && r.details?.readAt;
  renderAnswer($('answer'), r, {
    warnings: [
      ...(answered.length ? r.problems : []),
      ...(answered.length && r.doubts.length ? [`These numbers may be incomplete. ${r.doubts.join(' ')}`] : []),
    ],
    reasons: { home: null, details: r.details ? 'I just read those pages, and it wasn’t there.' : null },
    asOf: answered.length ? `Home page read ${asOf(r.snap.readAt)}${usedDetails ? `. Returns and History read ${asOf(r.details.readAt)}` : ''}.` : null,
  });
  renderSum(x);
  $('look').textContent = x.screen.look + (r.status === 'partial' ? ' It answered only part of the question. “Right” means that part is right and leaving out the rest was fair.' : '');
  $('open').hidden = !x.screen.open;
  if (!keepNote) { $('note').value = saved.notes[x.q.id] ?? ''; $('again-text').hidden = true; }
  $('choices').replaceChildren(...choices(r).filter((c) => c.mark !== 'skip').map((c) => {
    const b = el('button', `btn${c.good ? ' primary' : ''}${c.key === '4' ? ' wide' : ''}`, c.label);
    b.type = 'button';
    b.append(el('kbd', null, c.key));
    b.onclick = () => mark(c.mark);
    return b;
  }));
  renderButtons();
  $('content').scrollTop = 0;
  if (!keepNote) $('q').focus({ preventScroll: true });
}

function renderButtons() {
  for (const b of [...$('choices').children, $('open'), $('again'), $('undo'), $('skip'), $('finish')]) b.disabled = !!busy;
  if (!busy) $('undo').disabled = !saved.done.length;
  $('end-undo').disabled = !saved.done.length;
}

function next(after = null) {
  const x = nextItem(items, saved.marks, after);
  if (x) showItem(x); else showEnd();
}

function mark(value) {
  if (busy || view !== 'ask' || !current) return;
  const { id } = current.q;
  saved.marks[id] = { mark: value, at: Date.now() };
  saved.done = [...saved.done.filter((x) => x !== id), id];
  save();
  next(id);
}

function undo() {
  if (busy) return;
  const id = saved.done.pop();
  if (!id) return;
  delete saved.marks[id];
  save();
  const x = items.find((y) => y.q.id === id);
  if (!x) return;
  x.look = true;
  showItem(x);
}

async function openScreen() {
  const to = current?.screen.open;
  if (!to || busy) return;
  try {
    const tab = await browser.openPage(to.page, to.symbol ? { symbol: to.symbol } : {});
    await run('tab_activate', { tabId: tab.tabId });
  } catch (e) {
    $('again-text').hidden = false;
    $('again-text').textContent = `The page didn’t open (${e.message.replace(/\.$/, '')}). Open it yourself in the Robinhood tab.`;
  }
}

// ---- The end -----------------------------------------------------------------------------------------

function showEnd() {
  current = null;
  const t = tally(items, saved.marks);
  const left = toMark();
  $('end-title').textContent = left ? 'The counts so far' : 'All done. The counts';
  const share = (n) => (t.judged ? ` ${Math.round((n / t.judged) * 100)}%` : '');
  $('totals').replaceChildren(...[
    ['Right', t.right, share(t.right)], ['Wrong', t.wrong, share(t.wrong), t.wrong ? 'bad' : null],
    ['Declined, fairly', t.fair], ['Should have answered', t.unfair], ['Skipped', t.skip], ...(t.left ? [['Not marked yet', t.left]] : []),
  ].map(([label, n, pct, cls]) => {
    const d = el('div', cls);
    const dd = el('dd', null, String(n));
    if (pct) dd.append(el('small', null, pct));
    d.append(el('dt', null, label), dd);
    return d;
  }));
  $('meaning').replaceChildren(...meaning(t).map((m) => el('p', null, m)));
  $('rest-row').hidden = !t.unseen;
  $('look-rest').textContent = `Look at the other ${t.unseen} too`;
  const groups = ['stratum', 'kind'].filter((k) => Object.keys(t[k]).length);
  $('groups').hidden = !groups.length;
  $('groups').replaceChildren(...groups.flatMap((k) => {
    const ul = el('ul');
    ul.append(...Object.entries(t[k]).map(([name, c]) => { const li = el('li'); li.append(el('strong', null, name), el('span', null, countLine(c))); return li; }));
    return [el('h3', null, k === 'kind' ? 'By kind of question' : 'By group of questions'), ul];
  }));
  $('counts').textContent = countsText(t);
  $('wording-card').hidden = !(t.wrong + t.unfair);
  $('wording').hidden = true;
  $('wording-show').hidden = false;
  $('carry-on').hidden = !left;
  $('carry-on').textContent = `Carry on, ${left} left`;
  show('end');
  renderButtons();
  $('end-title').focus({ preventScroll: true });
}

async function copy(button, text) {
  const label = button.textContent;
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch { ok = false; }
  button.textContent = ok ? 'Copied' : 'Couldn’t copy. Select the text and copy it yourself';
  setTimeout(() => { button.textContent = label; }, 2500);
}

// ---- Wiring --------------------------------------------------------------------------------------------

$('read-go').onclick = readEverything;
$('read-stop').onclick = () => busy?.abort();
$('report-copy').onclick = () => copy($('report-copy'), readText(report()));
$('set-targets').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/panel.html') });
$('start').onclick = () => next();
$('to-read').onclick = () => { if (!busy) show('read'); };
$('open').onclick = openScreen;
$('again').onclick = readHomeAgain;
$('undo').onclick = $('end-undo').onclick = undo;
$('skip').onclick = () => mark('skip');
$('finish').onclick = showEnd;
$('carry-on').onclick = () => next();
$('look-rest').onclick = () => { saved.lookAll = true; save(); items = plan(items.sort((a, b) => a.i - b.i), saved); next(); };
$('counts-copy').onclick = () => copy($('counts-copy'), countsText(tally(items, saved.marks)));
$('wording-show').onclick = () => {
  $('wording-text').value = wordingText(items, saved.marks, makeBook(account));
  $('wording').hidden = false;
  $('wording-show').hidden = true;
  $('wording-text').focus();
};
$('wording-copy').onclick = () => copy($('wording-copy'), $('wording-text').value);
$('restart').onclick = async () => {
  if (!confirm('Delete every mark and note of this check?')) return;
  // Gone from Chrome too, not only emptied: --remove leaves what's stored.
  saved = { ...fresh(), read: saved.read, charts: saved.charts, homeWarnings: saved.homeWarnings };
  await chrome.storage.local.remove(KEY);
  await workOutAll();
  show('read');
};
$('note').oninput = () => {
  if (!current) return;
  const text = $('note').value.trim();
  if (text) saved.notes[current.q.id] = text; else delete saved.notes[current.q.id];
  save();
};
$('note').onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); $('note').blur(); } };

document.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if (key === 'u' && view !== 'read') return undo();
  if (view !== 'ask' || !current) return;
  const c = choices(current.r).find((x) => x.key === key);
  if (c) { e.preventDefault(); mark(c.mark); } else if (key === 'o') openScreen();
  else if (key === 'n') { e.preventDefault(); $('note').focus(); }
});

// Targets set in Folioglass itself while this page is open.
chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.folioglassTargets || busy || !account) return;
  account = await loadAccount();
  await workOutAll();
  if (view === 'read') renderRead();
});

saved = { ...saved, ...(await chrome.storage.local.get(KEY))[KEY] };
session = initSession({ run, onTabsChanged: () => {}, onChange: () => { if (view === 'read') renderRead(); } });
account = await loadAccount();
if (account) await workOutAll();
renderRead();
