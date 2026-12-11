#!/usr/bin/env node
// Local bridge between an MCP client (e.g. Claude Code) and the extension.
//
//   MCP client <--stdio--> this process <--WebSocket 127.0.0.1--> extension
//
// Only connections whose Origin is a chrome-extension:// URL are accepted, so
// ordinary web pages cannot talk to the bridge. Pin a specific extension id
// with FOLIOGLASS_EXTENSION_ID for extra safety.
//
// Env:
//   FOLIOGLASS_PORT          default 8765
//   FOLIOGLASS_EXTENSION_ID  optional, only accept this extension
//   FOLIOGLASS_CALL_TIMEOUT  ms per tool call, default 180000 (approvals can take time)

import { WebSocketServer } from 'ws';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { TOOL_DEFS, RESEARCH_TOOLS } from '../extension/lib/tool-defs.js';

const PORT = Number(process.env.FOLIOGLASS_PORT || 8765);
const PINNED_ID = process.env.FOLIOGLASS_EXTENSION_ID || '';
const CALL_TIMEOUT = Number(process.env.FOLIOGLASS_CALL_TIMEOUT || 180000);
const log = (...a) => console.error('[folioglass-bridge]', ...a); // stdout is reserved for MCP

let ext = null; // current extension socket
// Until the extension says otherwise, offer only the read-only research tools.
let extTools = TOOL_DEFS.filter((t) => RESEARCH_TOOLS.has(t.name));
let seq = 0;
const inflight = new Map();

// ---- WebSocket side (extension) ----------------------------------------------

const wss = new WebSocketServer({
  host: '127.0.0.1',
  port: PORT,
  verifyClient: ({ origin }) => {
    const ok = typeof origin === 'string' && origin.startsWith('chrome-extension://') &&
      (!PINNED_ID || origin === `chrome-extension://${PINNED_ID}`);
    if (!ok) log(`rejected connection from origin ${origin}`);
    return ok;
  },
});

let listenError = null; // e.g. another bridge (another Claude Code session) holds the port
wss.on('listening', () => log(`waiting for the extension on ws://127.0.0.1:${PORT}`));
wss.on('error', (e) => {
  listenError = e;
  log(`WebSocket server error: ${e.message}`);
});

wss.on('connection', (sock, req) => {
  log(`extension connected (${req.headers.origin})`);
  if (ext) ext.close(1000, 'replaced by a newer connection');
  ext = sock;
  sock.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'hello' && Array.isArray(msg.tools)) {
      const changed = JSON.stringify(msg.tools.map((t) => t.name)) !== JSON.stringify(extTools.map((t) => t.name));
      extTools = msg.tools;
      log(`extension mode: ${msg.mode ?? 'full'} (${extTools.length} tools)`);
      // Tell the client (Claude Code) to fetch the new list, e.g. after a mode switch.
      if (changed) mcp.sendToolListChanged().catch(() => {});
    }
    else if (msg.type === 'ping') sock.send('{"type":"pong"}');
    else if (msg.type === 'result') {
      const p = inflight.get(msg.id);
      if (!p) return;
      inflight.delete(msg.id);
      clearTimeout(p.timer);
      msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    }
  });
  sock.on('close', () => {
    if (ext === sock) ext = null;
    log('extension disconnected');
    for (const [id, p] of inflight) { clearTimeout(p.timer); p.reject(new Error('Extension disconnected.')); inflight.delete(id); }
  });
});

function callExtension(name, input) {
  if (listenError?.code === 'EADDRINUSE') {
    return Promise.reject(new Error(
      `Port ${PORT} is already used, most likely by the Folioglass bridge of another Claude Code session; the extension talks to that one. Use Folioglass from that session, or close it and restart this one.`));
  }
  if (!ext || ext.readyState !== 1) {
    return Promise.reject(new Error(
      'The browser extension is not connected. In Chrome, open the Folioglass side panel, tick "Connect to" under Bridge, and click Save.'));
  }
  const id = String(++seq);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { inflight.delete(id); reject(new Error(`Tool ${name} timed out.`)); }, CALL_TIMEOUT);
    inflight.set(id, { resolve, reject, timer });
    ext.send(JSON.stringify({ type: 'call', id, name, input }));
  });
}

// ---- MCP side --------------------------------------------------------------------

const mcp = new Server({ name: 'folioglass', version: '0.1.0' }, { capabilities: { tools: { listChanged: true } } });

// Hints for the MCP client: which tools only read, and which act on the page.
const READ_ONLY = new Set(['tabs_list', 'read_page', 'find', 'get_text', 'screenshot', 'console_logs', 'site_info', 'extract', 'portfolio_snapshot', 'portfolio_history', 'holding_detail', 'account_activity', 'dividend_calendar', 'chart_period', 'wait_for']);
const ACTS = new Set(['click', 'type', 'press_key']); // guarded on Robinhood (order/transfer buttons need approval)
function annotate(tool) {
  const annotations = { title: tool.name.replace(/_/g, ' ') };
  if (READ_ONLY.has(tool.name)) Object.assign(annotations, { readOnlyHint: true, openWorldHint: false });
  else if (ACTS.has(tool.name)) Object.assign(annotations, { readOnlyHint: false, destructiveHint: true, openWorldHint: true });
  else Object.assign(annotations, { readOnlyHint: false, destructiveHint: false, openWorldHint: true });
  return { ...tool, annotations };
}

mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: extTools.map(annotate) }));

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  try {
    const result = await callExtension(name, args);
    const content = [];
    if (result?.image) {
      const { image, ...rest } = result;
      content.push({ type: 'image', data: image.data, mimeType: image.mimeType });
      content.push({ type: 'text', text: JSON.stringify(rest) });
    } else if (typeof result?.outline === 'string') {
      const { outline, ...meta } = result;
      content.push({ type: 'text', text: `${JSON.stringify(meta)}\n\n${outline}` });
    } else {
      content.push({ type: 'text', text: JSON.stringify(result, null, 2) });
    }
    return { content };
  } catch (e) {
    return { content: [{ type: 'text', text: String(e.message || e) }], isError: true };
  }
});

await mcp.connect(new StdioServerTransport());
log('MCP server ready on stdio');
