import { initAsk } from './ask.js';
import { initSession } from './session.js';
import { initViews } from './views.js';
import { createBrowser } from './browse.js';

const $ = (id) => document.getElementById(id);
const port = chrome.runtime.connect({ name: 'panel' });
const pendingReplies = new Map();
let reqSeq = 0;
let tools = [];
let sites = [];

// When opened as a popup for one approval (no side panel was open).
const approvalOnly = new URLSearchParams(location.search).get('approval');
if (approvalOnly) {
  $('app').hidden = true;
  $('settings-btn').hidden = true;
}

// ---- Views: five tabs, plus Settings behind the gear ----------------------------

const tabButtons = [...document.querySelectorAll('[role="tab"]')];
let currentView = 'snapshot';
let onViewShown = () => {};
let onSnapshotSaved = () => {};

function showView(name) {
  currentView = name;
  for (const b of tabButtons) {
    const on = b.dataset.view === name;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on || (name === 'settings' && b.dataset.view === 'snapshot') ? 0 : -1;
  }
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${name}`;
  $('settings-btn').setAttribute('aria-pressed', String(name === 'settings'));
  $('content').scrollTop = 0;
  onViewShown(name);
}

for (const b of tabButtons) {
  b.onclick = () => showView(b.dataset.view);
  b.onkeydown = (e) => {
    const i = tabButtons.indexOf(b);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabButtons.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const t = tabButtons[(next + tabButtons.length) % tabButtons.length];
    showView(t.dataset.view);
    t.focus();
  };
}
let lastTab = 'snapshot';
$('settings-btn').onclick = () => {
  if (currentView === 'settings') return showView(lastTab);
  lastTab = currentView;
  showView('settings');
};
$('model-chip').onclick = () => {
  if (currentView !== 'settings') lastTab = currentView;
  showView('settings');
};
$('status-pill').onclick = () => {
  if (currentView !== 'settings') lastTab = currentView;
  showView('settings');
};

function request(type, payload = {}) {
  const reqId = ++reqSeq;
  return new Promise((resolve, reject) => {
    pendingReplies.set(reqId, { resolve, reject });
    port.postMessage({ type, reqId, ...payload });
  });
}

port.onMessage.addListener((msg) => {
  if (msg.replyTo) {
    const p = pendingReplies.get(msg.replyTo);
    pendingReplies.delete(msg.replyTo);
    if (!p) return;
    return msg.ok ? p.resolve(msg) : p.reject(new Error(msg.error));
  }
  if (msg.type === 'approval-request') showApproval(msg);
  if (msg.type === 'approval-closed') removeApproval(msg.id);
  if (msg.type === 'activity') logActivity(msg.entry);
  if (msg.type === 'bridge-status') setBridgeStatus(msg.status);
  if (msg.type === 'snapshot-saved') onSnapshotSaved();
});

// ---- Approvals ---------------------------------------------------------------

function showApproval(a) {
  if (approvalOnly && a.id !== approvalOnly) return;
  if (document.querySelector(`[data-approval="${a.id}"]`)) return;
  const el = document.createElement('div');
  el.className = 'approval';
  el.dataset.approval = a.id;
  const what = document.createElement('div');
  what.className = 'what';
  what.textContent = `${a.site}: the agent wants to ${a.action}`;
  const why = document.createElement('div');
  why.textContent = `Because ${a.reason}`;
  const where = document.createElement('div');
  where.className = 'where';
  where.textContent = a.url;
  const row = document.createElement('div');
  row.className = 'row';
  const yes = Object.assign(document.createElement('button'), { className: 'btn primary', textContent: 'Allow once' });
  const no = Object.assign(document.createElement('button'), { className: 'btn danger', textContent: 'Deny' });
  yes.onclick = () => answer(a.id, true);
  no.onclick = () => answer(a.id, false);
  row.append(yes, no);
  el.append(what, why, where, row);
  $('approval-list').append(el);
  $('approvals').hidden = false;
}

function removeApproval(id) {
  document.querySelector(`[data-approval="${id}"]`)?.remove();
  if (!$('approval-list').children.length) {
    $('approvals').hidden = true;
    if (approvalOnly) window.close();
  }
}

async function answer(id, approved) {
  await request('approve', { id, approved });
  removeApproval(id);
}

// ---- Tool console ----------------------------------------------------------------

const EXAMPLES = {
  tab_open: { site: 'robinhood', page: 'stock', params: { symbol: 'AAPL' } },
  navigate: { url: 'https://robinhood.com/' },
  read_page: { filter: 'interactive', viewportOnly: true },
  find: { text: 'Buying power' },
  click: { ref: 'e1' },
  type: { ref: 'e1', text: 'hello', clear: true },
  press_key: { key: 'Escape' },
  scroll: { deltaY: 600 },
  wait_for: { text: 'Portfolio', ms: 10000 },
  get_text: { maxChars: 5000 },
  screenshot: { fullPage: false },
};

function selectTool(name) {
  const t = tools.find((x) => x.name === name);
  $('tool').value = name;
  $('tool-desc').textContent = t?.description ?? '';
  $('input').value = JSON.stringify(EXAMPLES[name] ?? {}, null, 2);
}

async function run(name, input) {
  $('result').textContent = 'Running…';
  $('result').className = '';
  $('result-image').replaceChildren();
  try {
    const { result } = await request('run', { name, input });
    showResult(result);
    if (['tab_open', 'tab_close', 'tab_attach', 'navigate', 'click'].includes(name)) refreshTabs();
    return result;
  } catch (e) {
    $('result').textContent = e.message;
    $('result').className = 'error';
  }
}

function showResult(result) {
  if (result?.image) {
    const img = document.createElement('img');
    img.src = `data:${result.image.mimeType};base64,${result.image.data}`;
    $('result-image').append(img);
    const { image, ...rest } = result;
    result = rest;
  }
  $('result').textContent = typeof result?.outline === 'string'
    ? `${result.title}\n${result.url}\n\n${result.outline}`
    : JSON.stringify(result, null, 2);
}

// ---- Tabs ----------------------------------------------------------------------------

async function refreshTabs() {
  try {
    const { result } = await request('run', { name: 'tabs_list', input: {} });
    const ul = $('tab-list');
    ul.replaceChildren();
    for (const t of result.tabs) {
      const li = document.createElement('li');
      li.textContent = `${t.active ? '● ' : ''}[${t.tabId}] ${t.title || t.url}`;
      li.title = t.url;
      ul.append(li);
    }
    if (!result.tabs.length) ul.innerHTML = '<li class="muted">No Folioglass tabs yet.</li>';
  } catch (e) {
    $('tab-list').textContent = e.message;
  }
}

// ---- Activity / bridge -------------------------------------------------------------

function logActivity(entry) {
  let li = document.querySelector(`[data-activity="${entry.id}"]`);
  if (!li) {
    li = document.createElement('li');
    li.dataset.activity = entry.id;
    $('activity').prepend(li);
    while ($('activity').children.length > 50) $('activity').lastChild.remove();
  }
  const time = new Date(entry.ts).toLocaleTimeString();
  li.className = entry.status === 'error' ? 'error' : entry.status === 'ok' ? 'ok' : '';
  li.textContent = `${time} ${entry.source} ${entry.name} ${entry.status}${entry.error ? `: ${entry.error}` : ''}`;
}

function setBridgeStatus(status) {
  $('bridge-status').textContent = { waiting: 'waiting for Claude Code', disabled: 'off' }[status] ?? status;
  $('bridge-status').className = `badge ${status}`;
  document.body.dataset.bridge = status;
  $('cc-chip').hidden = status !== 'connected';
  window.dispatchEvent(new Event('folioglass-bridge')); // the status pill mentions Claude Code when connected
  $('bridge-status').title = status === 'waiting'
    ? 'No Claude Code session with the folioglass server is running. Folioglass checks every 2 minutes, and right away when you click Save.'
    : '';
}

// ---- Init -------------------------------------------------------------------------------

async function init() {
  const state = await request('init');
  tools = state.tools;
  sites = state.sites;
  state.approvals.forEach(showApproval);
  if (approvalOnly) return;

  for (const t of tools) $('tool').append(new Option(t.name, t.name));
  selectTool('read_page');
  $('tool').onchange = () => selectTool($('tool').value);
  $('run').onclick = () => {
    let input;
    try { input = JSON.parse($('input').value || '{}'); } catch (e) {
      $('result').textContent = `Input is not valid JSON: ${e.message}`;
      $('result').className = 'error';
      return;
    }
    run($('tool').value, input);
  };

  $('rh-guard').value = state.guardModes.robinhood;
  $('rh-guard').onchange = () => request('set-guard-mode', { site: 'robinhood', mode: $('rh-guard').value });

  $('attach').onclick = () => run('tab_attach', {});
  $('refresh-tabs').onclick = refreshTabs;

  $('bridge-enabled').checked = state.bridge.enabled;
  $('bridge-url').value = state.bridge.url;
  $('bridge-full').checked = state.bridge.mode === 'full';
  setBridgeStatus(state.bridge.status);
  $('bridge-enabled').onchange = () => $('bridge-save').click(); // the switches apply at once
  $('bridge-full').onchange = () => $('bridge-save').click();
  $('bridge-save').onclick = async () => {
    try {
      await request('bridge-settings', { settings: { enabled: $('bridge-enabled').checked, url: $('bridge-url').value.trim(), mode: $('bridge-full').checked ? 'full' : 'research' } });
    } catch (e) {
      $('result').textContent = e.message;
      $('result').className = 'error';
    }
  };

  state.activity.forEach(logActivity);
  refreshTabs();
  const runTool = async (name, input) => (await request('run', { name, input })).result;
  const browser = createBrowser(runTool, () => request('stop-reading'));
  let session = null;
  const getSession = () => session;
  let askApi = null;
  const views = initViews({ browser, getSession, showView, onTabsChanged: refreshTabs, askAbout: (q, o) => askApi?.askAbout(q, o) });
  session = initSession({ run: runTool, onTabsChanged: refreshTabs, onChange: (s) => views.onSession(s) });
  views.onSession(session.state);
  onViewShown = (name) => views.onShow(name);
  onSnapshotSaved = () => views.onSnapshotSaved();
  askApi = initAsk({ browser, views, getSession, onTabsChanged: refreshTabs, showView });
}

init();
