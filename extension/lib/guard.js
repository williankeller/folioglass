// Safety guard for money-moving / account-changing actions.
// Each site profile declares risky text patterns and sensitive paths. Before
// a click, typing or key press, the dispatcher asks the guard; depending on
// the mode the action is allowed, blocked, or held until the user approves.

import { siteForUrl } from '../sites/index.js';

const MODE_KEY = 'guardModes';
const APPROVAL_TIMEOUT_MS = 120_000;
const pending = new Map(); // id -> { resolve, request }
const panelPorts = new Set();
let nextId = 1;

export async function getMode(siteId, fallback = 'off') {
  const { [MODE_KEY]: modes = {} } = await chrome.storage.local.get(MODE_KEY);
  return modes[siteId] ?? fallback;
}

export async function setMode(siteId, mode) {
  if (!['read-only', 'confirm', 'off'].includes(mode)) throw new Error(`Bad guard mode "${mode}"`);
  const { [MODE_KEY]: modes = {} } = await chrome.storage.local.get(MODE_KEY);
  modes[siteId] = mode;
  await chrome.storage.local.set({ [MODE_KEY]: modes });
}

export function assess(site, info) {
  if (!site?.guard || !info) return { risky: false };
  const hay = `${info.text} ${info.element?.name ?? ''}`;
  const hit = site.guard.riskyPatterns.find((re) => re.test(hay));
  if (hit) return { risky: true, reason: `"${info.text || info.element?.name}" matches ${hit}` };
  const pathHit = site.guard.sensitivePaths.find((re) => re.test(info.path || ''));
  if (pathHit) return { risky: true, reason: `page ${info.path} is a sensitive area (${pathHit})` };
  return { risky: false };
}

// Returns normally if allowed; throws if blocked or denied.
// `getInfo` lazily fetches element info from the page.
export async function check(tab, action, getInfo) {
  const site = siteForUrl(tab.url);
  if (!site?.guard) return;
  const mode = await getMode(site.id, site.guard.defaultMode);
  if (mode === 'off') return;

  let info = null;
  try { info = await getInfo(); } catch { /* element not resolvable: assess path only */ }
  if (!info) info = { text: '', path: new URL(tab.url).pathname };
  const { risky, reason } = assess(site, info);
  if (!risky) return;

  if (mode === 'read-only') {
    throw new Error(`Blocked by ${site.name} guard (read-only mode): ${action} on ${reason}. The user can change the guard mode in the side panel.`);
  }
  const approved = await requestApproval({ site: site.name, action, reason, url: tab.url, element: info.element ?? null });
  if (!approved) throw new Error(`User did not approve ${action} (${reason}).`);
}

function requestApproval(request) {
  const id = String(nextId++);
  const msg = { type: 'approval-request', id, ...request };
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), APPROVAL_TIMEOUT_MS);
    function finish(ok) {
      clearTimeout(timer);
      pending.delete(id);
      for (const p of panelPorts) p.postMessage({ type: 'approval-closed', id });
      resolve(ok);
    }
    pending.set(id, { finish, request: msg });
    if (panelPorts.size) {
      for (const p of panelPorts) p.postMessage(msg);
    } else {
      // No side panel open: pop up a small approval window.
      chrome.windows.create({
        url: chrome.runtime.getURL(`sidepanel/panel.html?approval=${id}`),
        type: 'popup', width: 420, height: 520, focused: true,
      });
    }
  });
}

export function answerApproval(id, approved) {
  pending.get(String(id))?.finish(!!approved);
}

export function pendingApprovals() {
  return [...pending.values()].map((p) => p.request);
}

export function registerPanelPort(port) {
  panelPorts.add(port);
  port.onDisconnect.addListener(() => panelPorts.delete(port));
  for (const p of pending.values()) port.postMessage(p.request);
}
