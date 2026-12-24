// Service worker: wires the tool dispatcher to the side panel and the bridge.

import { runTool, stopReading } from './lib/tools.js';
import { TOOL_DEFS } from './lib/tool-defs.js';
import * as guard from './lib/guard.js';
import * as bridge from './lib/bridge.js';
import { SITES, describeSite } from './sites/index.js';

// Clicking the toolbar icon opens the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Activity log shown in the side panel (last 100 tool calls).
const activity = [];
const panelPorts = new Set();

function broadcast(msg) {
  for (const p of panelPorts) p.postMessage(msg);
}

async function runLogged(name, input, source) {
  const entry = { id: crypto.randomUUID(), name, input, source, ts: Date.now(), status: 'running' };
  activity.push(entry);
  if (activity.length > 100) activity.shift();
  broadcast({ type: 'activity', entry });
  try {
    const result = await runTool(name, input);
    entry.status = 'ok';
    if (name === 'portfolio_snapshot') broadcast({ type: 'snapshot-saved' });
    broadcast({ type: 'activity', entry, result });
    return result;
  } catch (e) {
    entry.status = 'error';
    entry.error = String(e?.message || e);
    broadcast({ type: 'activity', entry });
    throw e;
  }
}

// Handy from the service worker DevTools console and used by the e2e test:
//   await folioglass.run('tab_open', { site: 'robinhood', page: 'home' })
self.folioglass = { run: (name, input) => runLogged(name, input, 'console'), saveBridgeSettings: (s) => bridge.saveSettings(s) };

// Bridge calls also go through the activity log.
bridge.init((name, input) => runLogged(name, input, 'bridge'));
bridge.onStatus((status) => broadcast({ type: 'bridge-status', status }));

// ---- Hourly snapshot (opt-in) ---------------------------------------------------
// Off unless the user turns it on in Settings. It never opens Robinhood by
// itself: it only refreshes a Folioglass Robinhood tab that is already open, and
// skips the hour if the user is looking at that tab.

const HOURLY = 'snapshot-hourly';
// Create once: re-creating on every service-worker start would reset the timer.
chrome.alarms.get(HOURLY).then((a) => a || chrome.alarms.create(HOURLY, { periodInMinutes: 60 }));

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== HOURLY) return;
  const { autoSnapshot } = await chrome.storage.local.get('autoSnapshot');
  if (!autoSnapshot?.enabled) return;
  let skip = null;
  try {
    const { tabs } = await runTool('tabs_list', {});
    const rh = tabs.find((t) => { try { return /(^|\.)robinhood\.com$/.test(new URL(t.url).hostname); } catch { return false; } });
    if (!rh) skip = 'no Folioglass Robinhood tab open';
    else {
      const tab = await chrome.tabs.get(rh.tabId);
      const win = await chrome.windows.get(tab.windowId);
      if (tab.active && win.focused) skip = 'you were looking at the Robinhood tab';
    }
    if (!skip) {
      await runLogged('portfolio_snapshot', {}, 'hourly');
    }
  } catch (e) {
    skip = String(e?.message || e);
  }
  await chrome.storage.local.set({ autoSnapshotLast: { at: Date.now(), skipped: skip } });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  panelPorts.add(port);
  guard.registerPanelPort(port);
  port.onDisconnect.addListener(() => panelPorts.delete(port));

  port.onMessage.addListener(async (msg) => {
    const reply = (payload) => port.postMessage({ replyTo: msg.reqId, ...payload });
    try {
      switch (msg.type) {
        case 'init': {
          const modes = {};
          for (const s of SITES) modes[s.id] = await guard.getMode(s.id, s.guard?.defaultMode);
          return reply({
            ok: true,
            tools: TOOL_DEFS,
            sites: SITES.map(describeSite),
            guardModes: modes,
            bridge: { ...(await bridge.getSettings()), status: bridge.getStatus() },
            activity,
            approvals: guard.pendingApprovals(),
          });
        }
        case 'run':
          return reply({ ok: true, result: await runLogged(msg.name, msg.input, 'panel') });
        case 'stop-reading':
          stopReading();
          return reply({ ok: true });
        case 'approve':
          guard.answerApproval(msg.id, msg.approved);
          return reply({ ok: true });
        case 'set-guard-mode':
          await guard.setMode(msg.site, msg.mode);
          return reply({ ok: true });
        case 'bridge-settings':
          return reply({ ok: true, bridge: await bridge.saveSettings(msg.settings) });
        default:
          return reply({ ok: false, error: `Unknown message ${msg.type}` });
      }
    } catch (e) {
      reply({ ok: false, error: String(e?.message || e) });
    }
  });
});
