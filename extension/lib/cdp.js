// Thin wrapper around chrome.debugger (Chrome DevTools Protocol).
// Used for trusted input events, screenshots and console capture.

const PROTOCOL = '1.3';
const attached = new Set();
const consoleBuffers = new Map(); // tabId -> [{level, text, ts}]
const MAX_LOGS = 200;

export async function attach(tabId) {
  if (attached.has(tabId)) return;
  try {
    await chrome.debugger.attach({ tabId }, PROTOCOL);
  } catch (e) {
    if (!/already attached/i.test(String(e?.message))) throw e;
  }
  attached.add(tabId);
  await send(tabId, 'Runtime.enable').catch(() => {});
  await send(tabId, 'Log.enable').catch(() => {});
  await send(tabId, 'Page.enable').catch(() => {});
}

export async function detach(tabId) {
  if (!attached.has(tabId)) return;
  attached.delete(tabId);
  try { await chrome.debugger.detach({ tabId }); } catch { /* tab closed */ }
}

export function send(tabId, method, params = {}) {
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

export async function cmd(tabId, method, params) {
  await attach(tabId);
  return send(tabId, method, params);
}

function pushLog(tabId, level, text) {
  const buf = consoleBuffers.get(tabId) || [];
  buf.push({ level, text: String(text).slice(0, 2000), ts: Date.now() });
  if (buf.length > MAX_LOGS) buf.splice(0, buf.length - MAX_LOGS);
  consoleBuffers.set(tabId, buf);
}

export function getLogs(tabId, clear = false) {
  const logs = consoleBuffers.get(tabId) || [];
  if (clear) consoleBuffers.delete(tabId);
  return logs;
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  const tabId = source.tabId;
  if (method === 'Runtime.consoleAPICalled') {
    const text = (params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
    pushLog(tabId, params.type, text);
  } else if (method === 'Runtime.exceptionThrown') {
    const d = params.exceptionDetails;
    pushLog(tabId, 'exception', d?.exception?.description || d?.text);
  } else if (method === 'Log.entryAdded') {
    pushLog(tabId, params.entry.level, `${params.entry.text}${params.entry.url ? ` (${params.entry.url})` : ''}`);
  }
});

chrome.debugger.onDetach.addListener((source) => {
  attached.delete(source.tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  attached.delete(tabId);
  consoleBuffers.delete(tabId);
});

// ---- Input -----------------------------------------------------------------

export async function mouseMove(tabId, x, y) {
  await cmd(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
}

export async function mouseClick(tabId, x, y, { button = 'left', clickCount = 1 } = {}) {
  await cmd(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (let i = 1; i <= clickCount; i++) {
    await send(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: i });
    await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: i });
  }
}

export async function wheel(tabId, x, y, deltaX, deltaY) {
  await cmd(tabId, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY });
}

export async function insertText(tabId, text) {
  await cmd(tabId, 'Input.insertText', { text });
}

const KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
  Space: { code: 'Space', keyCode: 32, key: ' ', text: ' ' },
};
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

// key: "Enter", "a", "Control+a", "Shift+Tab"
export async function pressKey(tabId, combo) {
  const parts = combo.split('+');
  const keyName = parts.pop();
  let modifiers = 0;
  for (const m of parts) {
    const bit = MODIFIERS[m === 'Ctrl' ? 'Control' : m === 'Cmd' ? 'Meta' : m];
    if (!bit) throw new Error(`Unknown modifier "${m}"`);
    modifiers |= bit;
  }
  const def = KEYS[keyName];
  let ev;
  if (def) {
    ev = { key: def.key ?? keyName, code: def.code, windowsVirtualKeyCode: def.keyCode, text: modifiers ? undefined : def.text };
  } else if (keyName.length === 1) {
    const upper = keyName.toUpperCase();
    ev = {
      key: keyName,
      code: /[a-z]/i.test(keyName) ? `Key${upper}` : /\d/.test(keyName) ? `Digit${keyName}` : undefined,
      windowsVirtualKeyCode: upper.charCodeAt(0),
      text: modifiers & ~MODIFIERS.Shift ? undefined : keyName,
    };
  } else {
    throw new Error(`Unknown key "${keyName}"`);
  }
  await cmd(tabId, 'Input.dispatchKeyEvent', { type: ev.text ? 'keyDown' : 'rawKeyDown', modifiers, ...ev });
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...ev, text: undefined });
}

// ---- Screenshots -----------------------------------------------------------

export async function screenshot(tabId, { fullPage = false, format = 'png' } = {}) {
  await attach(tabId);
  const params = { format, captureBeyondViewport: fullPage };
  if (format === 'jpeg') params.quality = 80;
  if (fullPage) {
    const m = await send(tabId, 'Page.getLayoutMetrics');
    const size = m.cssContentSize || m.contentSize;
    params.clip = { x: 0, y: 0, width: size.width, height: Math.min(size.height, 16000), scale: 1 };
  }
  const { data } = await send(tabId, 'Page.captureScreenshot', params);
  return { data, mimeType: `image/${format}` };
}
