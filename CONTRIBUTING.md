# Contributing to Folioglass

Thanks for wanting to help! Folioglass is a small project, so the process is light.

## Setup

You need Node.js 18+ and Chrome.

```bash
npm install                        # also vendors WebLLM and fonts into extension/vendor/
npx playwright install chromium    # for the end-to-end tests
```

Load `extension/` as an unpacked extension (`chrome://extensions` → Developer mode → Load
unpacked). There's no build step: edit a file, then click the reload icon on Folioglass's card and
reopen the side panel.

**You don't need a Robinhood account for most work.** The tests use made-up Robinhood pages in
`test/fixtures/`. If you do test with your own account, never paste real numbers, tickers or
screenshots of it into issues, commits or fixtures.

## Tests

```bash
npm test                    # unit tests + end-to-end (loads the extension in Chromium)
npm run test:unit           # unit tests only, a few seconds
node test/llm-smoke.mjs     # optional: a real local model on your GPU (downloads ~1 GB once)
npm run screenshots         # regenerate docs/screenshots/ from the fixtures
npm run demo                # the website's demo video (needs ffmpeg)
```

## Where things live

[docs/architecture.md](docs/architecture.md) has the full map. The short version:

- **Calculations and parsing:** `extension/data/`. Pure functions, no Chrome APIs. Add a unit
  test in `test/unit/` for anything you change here.
- **The panel:** `extension/sidepanel/` (`views.js` for Snapshot and Flags, `ask.js` for Ask).
- **Robinhood pages and guard rules:** `extension/sites/robinhood.js`.
- **Tools** (for the panel, the model and Claude Code): `extension/lib/tool-defs.js` and
  `extension/lib/tools.js`. Read-only tools also go in `RESEARCH_TOOLS` and in the bridge's
  `READ_ONLY` list.
- **The local model:** `extension/llm/`.

## Ground rules

These are what make Folioglass trustworthy, so PRs that break them won't be merged:

1. **Read-and-advise only.** No feature may place orders, move money or change Robinhood settings,
   and nothing may weaken the guard. The panel and the model only read pages.
2. **Code computes, the model explains.** Numbers come from code in `data/`. The model may only
   reword code's facts, and its text goes through the number and claim checks.
3. **Real data or an honest empty state.** Never show placeholder, sample or guessed numbers as if
   they were the user's. Estimates are labeled as estimates.
4. **Nothing about the account leaves the computer.** No analytics or servers. The only outside
   calls are Robinhood in the user's own tab, the one-time model download, and opt-in web research
   (Google News feed, Treasury.gov), whose queries are built by code from tickers and company
   names only (`data/web.js`). New outside sources need the same treatment: opt-in, no keys, no
   account data.
5. **Not advice.** Write "worth checking", not "you should sell".

## When Robinhood changes a page

This is the most common kind of fix. Copy the relevant page text (replace every real number and
ticker with made-up ones), add it to a unit test or fixture, fix the parser in `extension/data/`,
and run `npm test`. The parsers' `warnings` should catch the change; if they didn't, add a check.

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Branch off `main` and keep each PR focused on one thing.
3. Run `npm test` before you push.
4. For visual changes, add a screenshot to the PR (from the fixtures, not your account).

Commit messages: a short imperative summary line ("Parse ex-dividend dates on crypto pages"), then
a blank line and the why, if it isn't obvious.

## Code style

Plain modern JavaScript (ES modules), no framework, no build step, no runtime dependencies besides
the vendored WebLLM. Match the code around you: two-space indents, single quotes, semicolons.
Keep UI text short and plain.

Be kind. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
