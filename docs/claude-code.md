# Claude Code and MCP

Folioglass can give Claude Code (or any MCP client) read-only tools for your portfolio, calculated
exactly as the side panel calculates them. This is optional and off by default.

```
Claude Code ──stdio── bridge/server.js ──WebSocket (127.0.0.1:8765)── Folioglass extension ── your Robinhood tab
```

The bridge is a small Node process on your computer. It only listens on `127.0.0.1` and only
accepts connections from `chrome-extension://` origins.

## Set up

1. `npm install` in the repo (installs the bridge's dependencies).
2. Register the bridge with Claude Code:
   - **In this repo:** the included `.mcp.json` registers it as the `folioglass` server for Claude
     Code sessions started in this folder. Claude Code asks you to approve it once.
   - **From any folder:**
     ```bash
     claude mcp add folioglass -s user -- node /absolute/path/to/folioglass/bridge/server.js
     ```
3. In the side panel, open **Settings → AI → Claude Code** and turn on **Let Claude Code
   connect**.

A link icon appears in the panel header once a Claude Code session is connected. The extension
retries every 2 minutes while waiting, and right away when you click Save.

## Modes

**Research (read-only), the default.** Claude Code gets only reading and navigating tools, and
Folioglass only opens robinhood.com pages. This is enforced in the extension on every call, not just
by hiding tools.

**Full control.** Also allows click, type and key presses. Order and transfer controls still
follow the Safety setting (**Ask me first** by default). The bridge tells Claude Code its tool
list changed when you switch.

## Portfolio tools

All read-only:

| Tool | Returns |
|---|---|
| `portfolio_snapshot` | Account value, today, cash, holdings with % of portfolio, allocation, concentration, ETF look-through, flags, target allocation and drift, layout warnings |
| `portfolio_history` | Change against about a day, a week and 30 days ago, split into price moves, buys and sells, and cash, with per-holding detail and allocation drift |
| `holding_detail` | One holding: market value, shares, average cost, cost basis, total and today's return, key stats, next earnings, dividend history and dates, headlines. `full_history` (off by default) adds every item of the page's History |
| `account_activity` | Dividends this month and year, lending and interest income, pending dividends, recent trades and deposits (from the History page). `full_history` (off by default) scrolls back about a year and adds every item |
| `chart_period` | A stock or crypto's price change over 1D, 1W, 1M, 3M, YTD, 1Y, 5Y or MAX: clicks that period on its Robinhood chart (only those buttons) and returns Robinhood's figure, plus your average cost and total return since purchase |
| `dividend_calendar` | Expected payments for the next N days (confirmed pending plus estimates from each holding's pattern) and yield on cost; uses the last Returns & income read |

Example prompts:

- "Use folioglass to summarize my portfolio and what changed this week."
- "Which of my holdings pay dividends in the next month, and how much?"
- "How much NVDA do I own including my ETFs?"

## Browsing tools

| Tool | What it does |
|---|---|
| `tabs_list`, `tab_open`, `tab_attach`, `tab_close`, `tab_activate` | Manage agent tabs. `tab_open` accepts a URL or `site` + `page` + `params`. |
| `navigate` | URL, `back`, `forward`, `reload`; waits for load. |
| `read_page` | Outline with refs, e.g. `[e5] button "Review Order"`. |
| `find` | By text, aria-label, placeholder or CSS selector. |
| `get_text` | Readable text of the page or one element. |
| `click`, `type`, `press_key`, `hover`, `scroll` | Trusted input via CDP, by ref or coordinates. **Full control** mode only. |
| `wait_for` | Text, selector, or fixed time. |
| `screenshot` | Viewport or full page, PNG/JPEG. |
| `console_logs` | Console messages and JS errors. |
| `extract` | Structured read of a known layout (`robinhood-home`: value, today, buying power, holdings rows). |
| `site_info` | Site profile and current guard mode. |

Tools carry MCP annotations (`readOnlyHint`, `destructiveHint`).

## Options

| Variable | Default | |
|---|---|---|
| `FOLIOGLASS_PORT` | `8765` | Port for the extension connection. One bridge per port: if a second Claude Code session starts one, its tools explain that another session holds the port. |
| `FOLIOGLASS_EXTENSION_ID` | any | Accept only this extension's ID (see `chrome://extensions`). |

## From the service worker console

For debugging, the same tools run from `chrome://extensions` → Folioglass → *service worker*:

```js
await folioglass.run('tab_open', { site: 'robinhood', page: 'stock', params: { symbol: 'AAPL' } })
await folioglass.run('read_page', { filter: 'interactive' })
```
