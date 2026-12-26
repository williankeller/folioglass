# Architecture

Folioglass is a Chrome Manifest V3 extension with no build step: plain ES modules, loaded as they
are. The only generated files are the vendored libraries in `extension/vendor/`.

## Layout

```
extension/
  manifest.json
  background.js          service worker: tool dispatcher, activity log, panel messaging, alarms
  content/agent.js       injected on demand: page outline, element refs, holdings scrolling
  sites/robinhood.js     Robinhood's named pages and guard rules
  lib/
    tool-defs.js         tool names and JSON schemas (shared with the bridge)
    tools.js             tool implementations, including the portfolio tools
    cdp.js               chrome.debugger: trusted mouse/keyboard, screenshots, console
    tabs.js              the Folioglass tab group; tools only touch its tabs
    guard.js             approval / read-only guard for risky actions
    bridge.js            WebSocket client to the local bridge (off by default)
    web.js               web research fetching (opt-in), 30-minute cache
  data/                  pure functions: parsing and calculations (unit tested)
    portfolio.js         home page parsing, allocation, concentration, flags, number check
    positions.js         stock page and History page parsing
    moves.js             what moved your money, market context, trends, drafts
    hometext.js          the home page as text for the model, trimmed to its window
    conclusions.js       the verdicts Snapshot and Ask share, and the claim check
    materiality.js       which flags matter in dollars
    extras.js            flags from returns, income and earnings
    flagactions.js       "Look into it": facts, considerations, next step
    dividends.js         dividend calendar and yield on cost
    etfs.js              ETF holdings dataset and look-through
    fund-fees.js         what funds charge a year, with each source
    digest.js            weekly digest
    addmore.js           "Thinking of adding more?": facts, points for and against
    tickers.js           words and abbreviations in capitals that aren't tickers
    web.js               web research: queries, Google News RSS and Treasury.gov parsing
    calculator.js        Ask's calculator: picks the calculation that accounts for every word
    calc-*.js            its parts: reading the question, and the calculations by topic
    reader*.js           picks the plain question meant by wording the rules don't know (never a number)
    reader.bin           its weights, trained with scripts/ask-reader; licence in reader-LICENSE.txt
    asking.js            Ask: reads what the calculator needs, then answers again
    suggest.js           Ask: suggested questions, question memory, follow-ups
    history.js           snapshot records and comparisons
    store.js             IndexedDB: snapshots and details, with retention
  llm/
    engine.js            local model: pick, download, load, stream (WebLLM)
    worker.js            runs the model off the panel's main thread
    research.js          Ask's loop: prompt, read-only tools, context budget
  sidepanel/
    panel.html/.css/.js  shell, tabs, settings
    views.js             Snapshot and Flags
    details.js           the Returns & income read: every holding's page, then History
    ask.js               Ask: the calculator first, then the model
    answer.js            how a calculated answer looks
    session.js           Launch Robinhood and the sign-in hand-off
    markdown.js          safe Markdown renderer for answers (no HTML)
    browse.js            developer tool console
  vendor/                WebLLM and fonts, copied by `npm install` (not in git)
bridge/server.js         MCP (stdio) ↔ WebSocket bridge, localhost only
scripts/ask-check.mjs    a copy of the extension with a page to check Ask on your own account
scripts/vendor.mjs       copies WebLLM and fonts into extension/vendor/
scripts/screenshots.mjs  docs and website screenshots from the test fixtures
scripts/demo-video.mjs   the website's demo video (npm run demo, needs ffmpeg)
scripts/fixture-panel.mjs made-up Robinhood pages + the extension in Playwright, for both
scripts/icons.mjs        toolbar icons (16/48/128) from one SVG
test/unit/               node:test unit tests for data/ and the Markdown parser
test/e2e.mjs             end-to-end: the real extension against local fake pages
test/fixtures/           made-up Robinhood pages
test/llm-smoke.mjs       optional: a real model on your GPU
```

## How a read works

1. The side panel asks the service worker to run a tool (`extract`, `get_text`...) on the
   Folioglass tab.
2. The service worker injects `content/agent.js` with `chrome.scripting.executeScript` and calls
   it synchronously. Long, paced work, like scrolling Robinhood's virtualized holdings list, is
   driven step by step from the extension, because page timers are throttled in background tabs.
3. The raw text comes back to `data/` functions, which parse it and calculate everything. They
   are pure functions with no Chrome APIs, so they're easy to unit test.
4. The panel renders the results and saves a snapshot to IndexedDB (`data/store.js`).

## Code computes, the model explains

The model never produces a number on its own:

1. Code writes facts and a draft (`moves.js`, `flagactions.js`, `conclusions.js`).
2. The model is asked to reword the draft using only those facts.
3. `checkAgainstFacts` compares every number in the model's text with the facts: same value,
   same kind (dollars, percent), next to the same symbol. `checkClaims` checks it doesn't
   contradict code's conclusions (for example "this was market-wide").
4. If either check fails, the panel shows code's draft instead.

Ask goes further: the calculator answers whatever it can, and the model never sees those questions.

1. `calculate()` answers, or declines with a reason. A decline can carry `need`: what to read first
   (the home page, a chart period, Returns & income) or set (targets).
2. `workOut()` in `asking.js` does those reads and asks again. Each happens at most once per
   question. Returns & income needs a click.
3. With a model ready, declined questions that need explaining go to it. A number that's missing
   never does.

Records saved by older versions may lack fields (`details.activity` holds every History item): the
calculator declines and asks for a new read.

Answers the model does write have no draft to fall back on, so they are checked after they're written:
`checkAnswer` ties each number to the holding the sentence gives it to and compares it with that
holding's own numbers. A number that belongs to another holding, or to nothing that was read, is
listed under the answer.

## Robinhood's pages

Folioglass reads the pages as text and aria-labels, not Robinhood's private APIs. That's what makes
it fragile when Robinhood changes its layout, so:

- parsers return `warnings` saying what they expected and didn't find;
- the panel and tools surface that report instead of partial numbers;
- every parser has a fixture in `test/fixtures/` or a unit test with a sample of the page's text.

When a Robinhood change breaks something, the usual fix is: copy the new page text (with made-up
numbers) into a test, update the parser in `data/`, and run `npm test`.

## Tests

- **Unit tests** (`npm run test:unit`) cover `data/` and the Markdown parser.
- **End-to-end** (`node test/e2e.mjs`) loads the real extension in Playwright's Chromium, maps
  `robinhood.com` to a local HTTPS server with fake pages (inside the test browser only), and
  checks every tool, the guard, the side panel and the MCP bridge. It never touches the real site.
- **Local model** (`node test/llm-smoke.mjs`, optional) runs a real model on your GPU.
