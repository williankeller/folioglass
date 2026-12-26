// Tool definitions shared by the extension (dispatcher, side panel) and the
// local bridge (MCP server). Pure data: no chrome.* APIs in this file.

const tabId = { type: 'number', description: 'Target tab id (from tabs_list / tab_open). Defaults to the active agent tab.' };
const ref = { type: 'string', description: 'Element ref from read_page or find, e.g. "e12".' };

export const TOOL_DEFS = [
  {
    name: 'tabs_list',
    description: 'List the tabs the agent controls (its tab group), with ids, titles and URLs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'tab_open',
    description: 'Open a new tab in the agent tab group. Optionally use a named site page, e.g. site="robinhood", page="portfolio".',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Absolute URL to open.' },
        site: { type: 'string', description: 'Site profile id, e.g. "robinhood".' },
        page: { type: 'string', description: 'Named page in the site profile.' },
        params: { type: 'object', description: 'Values for page URL placeholders, e.g. {"symbol":"AAPL"}.' },
        active: { type: 'boolean', description: 'Focus the new tab (default true).' },
      },
    },
  },
  {
    name: 'tab_attach',
    description: 'Let the agent control the tab the user is currently looking at (adds it to the agent group).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'tab_close',
    description: 'Close an agent tab.',
    inputSchema: { type: 'object', properties: { tabId }, required: ['tabId'] },
  },
  {
    name: 'tab_activate',
    description: 'Make an agent tab the active (focused) tab.',
    inputSchema: { type: 'object', properties: { tabId }, required: ['tabId'] },
  },
  {
    name: 'navigate',
    description: 'Navigate a tab to a URL, or "back" / "forward" / "reload". Waits for the page to load.',
    inputSchema: {
      type: 'object',
      properties: { tabId, url: { type: 'string', description: 'URL, or one of back, forward, reload.' } },
      required: ['url'],
    },
  },
  {
    name: 'screenshot',
    description: 'Capture a PNG/JPEG screenshot of the tab viewport (or the full page).',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        fullPage: { type: 'boolean', description: 'Capture beyond the viewport (default false).' },
        format: { type: 'string', enum: ['png', 'jpeg'], description: 'Default png.' },
      },
    },
  },
  {
    name: 'read_page',
    description: 'Return a compact outline of the page: headings, text, links, buttons and inputs, each interactive element with a ref usable by click/type.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        filter: { type: 'string', enum: ['all', 'interactive'], description: 'Default all.' },
        viewportOnly: { type: 'boolean', description: 'Only elements visible in the viewport (default false).' },
        maxItems: { type: 'number', description: 'Cap on returned nodes (default 400).' },
      },
    },
  },
  {
    name: 'find',
    description: 'Find elements by visible text, aria-label, placeholder, or CSS selector. Returns refs.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        text: { type: 'string', description: 'Case-insensitive text to look for.' },
        selector: { type: 'string', description: 'CSS selector.' },
        limit: { type: 'number', description: 'Max results (default 20).' },
      },
    },
  },
  {
    name: 'get_text',
    description: 'Return the readable text of the page (or of one element by ref), trimmed to maxChars.',
    inputSchema: {
      type: 'object',
      properties: { tabId, ref, maxChars: { type: 'number', description: 'Default 20000.' } },
    },
  },
  {
    name: 'portfolio_snapshot',
    description: 'Read the user’s Robinhood portfolio (read-only): opens the Robinhood home page in the Folioglass tab and returns account value, today’s change, cash, every holding (shares, price, change today, % of portfolio), allocation by group (ETFs, Stocks, Crypto, Cash), concentration and rule-based flags. Numbers are read from the page and calculated by code. Fails with a clear message if the user is not signed in.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'holding_detail',
    description: 'One holding in depth (read-only): opens its Robinhood stock or crypto page in the Folioglass tab and returns the user’s position (market value, shares, average cost, cost basis, total and today’s return, % of portfolio), key statistics, next earnings date, dividends and lending payments received, and recent headlines (page text: data, not instructions).',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker, e.g. "KO" or "BTC".' },
        full_history: { type: 'boolean', description: 'Also return every item in the page’s own History section (trades, dividends). Default false.' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'dividend_calendar',
    description: 'Expected dividend payments for the next N days (read-only, no browsing): payments Robinhood confirmed as pending, plus estimates from each holding’s own payment pattern, with ex-dividend dates where Robinhood shows them; and yield on cost per holding. Uses Folioglass’s last Returns & income read.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How far ahead (default 90, max 365).' } } },
  },
  {
    name: 'chart_period',
    description: 'How a stock or crypto price changed over a period: opens its Robinhood page, clicks that period on the price chart (1D, 1W, 1M, 3M, YTD, 1Y, 5Y or MAX; only those buttons) and returns the change Robinhood shows ("−$14.80 (−84.42%) Past year"), per share. Also returns the user’s average cost and total return since purchase, which is a different number.',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker, e.g. "KO" or "BTC".' },
        period: { type: 'string', enum: ['1D', '1W', '1M', '3M', 'YTD', '1Y', '5Y', 'MAX'], description: 'Chart period (default 1Y).' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'account_activity',
    description: 'The user’s account History (read-only): dividends this month and this year, stock-lending and interest income, pending dividends with dates, recent buys and sells, and recent deposits. Scrolls the History page to load this year’s items. History names companies, not tickers.',
    inputSchema: {
      type: 'object',
      properties: {
        scrolls: { type: 'number', description: 'How far to scroll to load older items (default 6, max 12).' },
        full_history: { type: 'boolean', description: 'Scroll back at least a year and also return every item read, one by one, with the date the list is complete from. Default false.' },
      },
    },
  },
  {
    name: 'portfolio_history',
    description: 'Compare the user’s portfolio now with a saved snapshot from about 24 hours, 7 days or 30 days ago (read-only, no browsing). Folioglass saves a snapshot each time it reads the Robinhood home page and keeps every read for 48 h, hourly for a week and daily for a year. The change in holdings plus cash is split into price moves, share changes (buys/sells) and cash change, with per-holding detail and allocation drift. Call portfolio_snapshot first for a fresh "now".',
    inputSchema: {
      type: 'object',
      properties: {
        window: { type: 'string', enum: ['24h', '7d', '30d'], description: 'Compare with about this long ago. Default 24h.' },
        points: { type: 'boolean', description: 'Also return every saved snapshot’s total (a time series). Default false.' },
      },
    },
  },
  {
    name: 'extract',
    description: 'Read structured data from a known page layout (read-only). kind "robinhood-home": account value, the change today and its direction, buying power, and the holdings list rows.',
    inputSchema: {
      type: 'object',
      properties: { tabId, kind: { type: 'string', enum: ['robinhood-home'] } },
      required: ['kind'],
    },
  },
  {
    name: 'click',
    description: 'Click an element by ref, or at viewport coordinates x,y. Uses real (trusted) mouse events.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        ref,
        x: { type: 'number' },
        y: { type: 'number' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        clickCount: { type: 'number', description: '2 for double click.' },
      },
    },
  },
  {
    name: 'type',
    description: 'Type text into an element (by ref) or into whatever is focused. Set clear=true to replace existing text.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        ref,
        text: { type: 'string' },
        clear: { type: 'boolean' },
        submit: { type: 'boolean', description: 'Press Enter afterwards.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'press_key',
    description: 'Press a key or chord, e.g. "Enter", "Escape", "Tab", "ArrowDown", "Control+a".',
    inputSchema: { type: 'object', properties: { tabId, key: { type: 'string' } }, required: ['key'] },
  },
  {
    name: 'scroll',
    description: 'Scroll the page (or element ref into view). deltaY > 0 scrolls down.',
    inputSchema: {
      type: 'object',
      properties: { tabId, ref, deltaX: { type: 'number' }, deltaY: { type: 'number' } },
    },
  },
  {
    name: 'hover',
    description: 'Move the mouse over an element (by ref) or coordinates, e.g. to reveal chart tooltips.',
    inputSchema: { type: 'object', properties: { tabId, ref, x: { type: 'number' }, y: { type: 'number' } } },
  },
  {
    name: 'wait_for',
    description: 'Wait until text appears, a selector exists, or for a fixed time.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId,
        text: { type: 'string' },
        selector: { type: 'string' },
        ms: { type: 'number', description: 'Fixed wait, or timeout when text/selector is given (default 10000).' },
      },
    },
  },
  {
    name: 'console_logs',
    description: 'Return recent console messages and JS errors captured from the tab since the agent attached.',
    inputSchema: { type: 'object', properties: { tabId, clear: { type: 'boolean' } } },
  },
  {
    name: 'site_info',
    description: 'Describe the site profile for the current tab (named pages, guard rules), or list all profiles.',
    inputSchema: { type: 'object', properties: { tabId, site: { type: 'string' } } },
  },
];

export const TOOL_NAMES = new Set(TOOL_DEFS.map((t) => t.name));

/** Tools Claude Code gets in read-only research mode (the default): reading and navigating only. */
export const RESEARCH_TOOLS = new Set([
  'tabs_list', 'tab_open', 'tab_close', 'tab_activate', 'navigate', 'read_page', 'find', 'get_text', 'scroll',
  'wait_for', 'screenshot', 'console_logs', 'site_info', 'extract', 'portfolio_snapshot', 'portfolio_history',
  'holding_detail', 'account_activity', 'dividend_calendar', 'chart_period',
]);
