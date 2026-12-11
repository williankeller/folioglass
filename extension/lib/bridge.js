// Connects the extension to the local bridge (bridge/server.js), which exposes
// the tools to an MCP client such as Claude Code. Off by default.
//
// Protocol (JSON over WebSocket):
//   ext -> bridge  {type:'hello', version, tools}
//   bridge -> ext  {type:'call', id, name, input}
//   ext -> bridge  {type:'result', id, ok, result | error}
//   both           {type:'ping'} / {type:'pong'}

import { TOOL_DEFS, RESEARCH_TOOLS } from './tool-defs.js';

const SETTINGS_KEY = 'bridge';
// mode 'research' (default): Claude Code may only read and navigate Robinhood.
// mode 'full': every tool, including click/type (the Robinhood guard still applies).
const DEFAULTS = { enabled: false, url: 'ws://127.0.0.1:8765', mode: 'research' };


const isRobinhood = (url) => {
  try { return /(^|\.)robinhood\.com$/.test(new URL(url).hostname); } catch { return false; }
};

/** Why a call isn't allowed in research mode, or null if it is. */
export function researchBlock(name, input = {}) {
  if (!RESEARCH_TOOLS.has(name)) {
    return `"${name}" isn't available: Claude Code is in read-only research mode in Folioglass. The user can allow clicking and typing under Folioglass Settings > AI > Claude Code.`;
  }
  const url = input?.url;
  if ((name === 'tab_open' || name === 'navigate') && url && !['back', 'forward', 'reload'].includes(url) && !isRobinhood(url)) {
    return 'In read-only research mode Folioglass only opens robinhood.com pages.';
  }
  return null;
}

const toolsFor = (mode) => (mode === 'full' ? TOOL_DEFS : TOOL_DEFS.filter((t) => RESEARCH_TOOLS.has(t.name)));

let ws = null;
let status = 'disconnected';
let keepAlive = null;
let runTool = null;
const listeners = new Set();

export async function getSettings() {
  const { [SETTINGS_KEY]: s } = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULTS, ...s };
}

export async function saveSettings(patch) {
  const s = { ...(await getSettings()), ...patch };
  const u = new URL(s.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) throw new Error('Bridge must be on localhost.');
  await chrome.storage.local.set({ [SETTINGS_KEY]: s });
  await reconnect({ reset: true }); // Save retries right away, quickly
  return s;
}

export function getStatus() {
  return status;
}

export function onStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setStatus(s) {
  status = s;
  for (const fn of listeners) fn(s);
}

// Retry pacing. While no Claude Code session runs a bridge, every attempt is
// refused and Chrome logs it as an error (an extension can't silence that), so
// after a few quick tries it slows down. Kept in session storage because the
// service worker may be shut down between alarms.
const RETRY_KEY = 'bridgeRetry';
const FAST_TRIES = 3;
const SLOW_MS = 2 * 60 * 1000;

async function retryState() {
  const { [RETRY_KEY]: r } = await chrome.storage.session.get(RETRY_KEY);
  return r ?? { fails: 0, last: 0 };
}
const setRetry = (r) => chrome.storage.session.set({ [RETRY_KEY]: r });

export function init(toolRunner) {
  runTool = toolRunner;
  reconnect();
  // Alarms wake the service worker so a dropped bridge gets retried.
  chrome.alarms.create('bridge-reconnect', { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener(async (a) => {
    if (a.name !== 'bridge-reconnect' || (ws && ws.readyState <= 1)) return;
    const r = await retryState();
    // Alarms fire every 30 s at best; allow a little slack so 2 minutes means 2 minutes.
    if (r.fails < FAST_TRIES || Date.now() - r.last >= SLOW_MS - 5000) reconnect();
  });
}

async function reconnect({ reset = false } = {}) {
  const s = await getSettings();
  if (ws) { try { ws.close(); } catch {} ws = null; }
  clearInterval(keepAlive);
  if (reset) await setRetry({ fails: 0, last: 0 });
  if (!s.enabled) return setStatus('disabled');

  const before = await retryState();
  setStatus(before.fails >= FAST_TRIES ? 'waiting' : 'connecting');
  const sock = new WebSocket(s.url);
  ws = sock;
  let opened = false;
  sock.onopen = () => {
    opened = true;
    setRetry({ fails: 0, last: 0 });
    setStatus('connected');
    sock.send(JSON.stringify({ type: 'hello', version: chrome.runtime.getManifest().version, mode: s.mode, tools: toolsFor(s.mode) }));
    // Regular traffic keeps the MV3 service worker alive (Chrome 116+).
    keepAlive = setInterval(() => sock.readyState === 1 && sock.send('{"type":"ping"}'), 20000);
  };
  sock.onclose = async () => {
    if (ws !== sock) return;
    ws = null;
    clearInterval(keepAlive);
    if (opened) {
      // A bridge that was up went away (Claude Code closed): retry quickly again.
      await setRetry({ fails: 0, last: Date.now() });
      return setStatus('disconnected');
    }
    const r = await retryState();
    await setRetry({ fails: r.fails + 1, last: Date.now() });
    setStatus(r.fails + 1 >= FAST_TRIES ? 'waiting' : 'disconnected');
  };
  sock.onerror = () => { /* onclose follows */ };
  sock.onmessage = async (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'ping') return sock.send('{"type":"pong"}');
    if (msg.type !== 'call') return;
    try {
      // Enforced here, not only by hiding tools: the mode is read fresh for every call.
      const { mode } = await getSettings();
      const blocked = mode === 'full' ? null : researchBlock(msg.name, msg.input);
      if (blocked) throw new Error(blocked);
      const result = await runTool(msg.name, msg.input);
      sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: true, result }));
    } catch (e) {
      sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: false, error: String(e?.message || e) }));
    }
  };
}
