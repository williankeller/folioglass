# Folioglass

[![CI](https://github.com/williankeller/folioglass/actions/workflows/ci.yml/badge.svg)](https://github.com/williankeller/folioglass/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-6f5433.svg)](LICENSE)

**A private research assistant for your brokerage portfolio, in Chrome's side panel.** Works with
Robinhood.

Folioglass reads the Robinhood pages you're already signed in to and turns them into a clear
picture of your portfolio: what you own, what moved your money and why, what deserves a closer
look, and what dividends are coming. Everything is calculated on your computer. An optional AI
model runs **inside your browser**, so nothing you ask is sent anywhere.

It is **read-and-advise only**. Folioglass never places orders, moves money or changes settings.
You make every decision and every trade yourself.

**[See it in action on the Folioglass website →](https://williankeller.github.io/folioglass/)**: a short demo and
screenshots, all with made-up numbers.

## What it does

- **Snapshot.** Account value, today's change, allocation (against your own targets, if you set
  them) and concentration, including how much of each company you own through your ETFs.
- **Summary.** What moved your money since your last visit or today, in dollars. It separates
  price moves from your buys, sells and deposits, and says how much of the move was the whole
  market.
- **Flags.** Things worth a look: concentration, big drops, positions far below what you paid,
  upcoming earnings, drift from your targets. Small stuff that doesn't matter at your account size
  stays quiet. **Look into it** gathers the facts from the holding's page in one place.
- **Returns & income.** Total return against what you paid, per-holding returns, dividends
  received and stock-lending income.
- **Dividend calendar.** Payments expected over the next 90 days: confirmed ones from Robinhood,
  plus estimates from each holding's own schedule. Also yield on cost per holding.
- **Thinking of adding more?** Pick a holding and an amount: what it would do to your
  concentration, cash, average cost, dividend income and targets, as points for and against. No
  verdict.
- **Web research (optional, off by default).** Recent headlines about a holding and the market
  from the Google News feed, and the 10-year Treasury yield from Treasury.gov, for that card and
  for Ask. No API key or sign-up.
- **Weekly digest.** The first time you open the panel each week: the week's change, biggest
  movers, dividends received and allocation drift.
- **Ask.** Money questions in plain English ("how much have I made on KO?", "what if NVDA fell
  20%?"), worked out by code from your own numbers, with the steps. No model to download: a small
  matcher inside the extension only works out what you're asking, never a number. When
  it can't work something out, it says why instead of guessing. A local AI model (optional) can
  take the questions that need explaining, like why something moved. Ask also suggests questions
  from your own numbers (your biggest mover, upcoming earnings, a holding far below what you
  paid), remembers what you asked before, and offers follow-ups after each answer.
- **History.** Small snapshots saved in your browser, so Folioglass can compare you with yesterday,
  last week and last month.
- **Claude Code.** Optional read-only tools so Claude Code (or any MCP client) can research your
  portfolio with the same numbers.

## How it keeps your numbers honest

Folioglass follows one rule: **code computes, the model explains.** Every number you see is
calculated by plain JavaScript from what Robinhood's pages show. The AI model, when you turn it
on, only rewords sentences code has already written. Its wording is shown only if every number
in it matches the facts and it doesn't contradict code's conclusions. Otherwise you see code's
version. If a page couldn't be read completely, Folioglass tells you instead of guessing.

## Install

Folioglass isn't in the Chrome Web Store yet; you load it from source. You need
[Node.js](https://nodejs.org) 18 or newer and Chrome 116 or newer (WebGPU, for the optional AI
model, needs Chrome 121+ on most machines).

```bash
git clone https://github.com/williankeller/folioglass.git
cd folioglass
npm install
```

`npm install` also copies the local-AI library and fonts into `extension/vendor/` (they are not
in git).

Then, in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `extension/` folder.
3. Pin Folioglass from the puzzle-piece menu, then click its icon to open the side panel.

To update later: `git pull && npm install`, then click the reload icon on Folioglass's card in
`chrome://extensions`.

## First run

1. Click **Launch Robinhood** on the Snapshot tab. Folioglass opens Robinhood in its own tab, in a
   yellow **Folioglass** tab group. While Folioglass reads the tab, the page gets a brown frame and a
   "Folioglass is reading this page" pill.
2. If you're signed out, sign in yourself in that tab. Folioglass waits, and never sees or types
   passwords.
3. Your Snapshot appears. Click **Read** on the Returns & income card for returns, dividends and the dividend
   calendar (it visits each holding's page, which takes a minute).

Chrome shows a "Folioglass started debugging this browser" bar while Folioglass reads its tab. That is
expected: it uses Chrome's DevTools protocol for screenshots and for the (guarded) clicks.

### Optional: the local AI model

Folioglass works without AI, and Ask answers money questions without it. A model adds explanations
and discussion in Ask, and smoother Summary wording. Open **Settings** (the gear) → **AI**, and
download one once. It stays in your browser:

| Model | Download | Graphics memory | Notes |
|---|---|---|---|
| Qwen3 1.7B | 1 GB | about 2 GB | Fast, good for most machines |
| Qwen3 4B | 2.3 GB | about 3.4 GB | Better answers, needs a decent GPU |
| Phi 3.5 Vision | 2.8 GB | about 4.5 GB | Can also look at screenshots |

Folioglass recommends one based on your hardware. It runs on WebGPU via
[WebLLM](https://github.com/mlc-ai/web-llm). Nothing you ask leaves your computer.

### Optional: Claude Code

The repo includes a small local bridge that gives Claude Code read-only portfolio tools. See
[docs/claude-code.md](docs/claude-code.md).

## Privacy and safety

- **No servers, no accounts, no analytics.** Folioglass talks to robinhood.com in your own tab. The AI
  model downloads once from Hugging Face, the source WebLLM uses.
- **Nothing about your account leaves your computer.** Web research is off until you turn it on in
  Settings, and Chrome asks you to allow its two sites (news.google.com and home.treasury.gov). It
  sends only search words Folioglass builds from a ticker and company name, like
  `"Coca-Cola" KO stock`, plus fixed market searches. Never amounts, your holdings list or anything
  you type. Turning it off gives the sites' access back.
- **Your data stays in this Chrome profile.** Snapshots (about 2 KB each: values, shares, prices)
  and Returns & income reads (what you paid, and about a year of History items) live in the
  browser's IndexedDB, and Ask's last 40 questions in Chrome's extension storage
  (**Forget my Ask questions** clears them). Page text is never stored. **Settings → History → Clear
  history** deletes them.
- **It can't trade.** The panel and the AI model only read pages. A guard also stops clicks on
  anything that looks like an order, transfer, withdrawal or account change; by default it asks
  you first, and you can set it to refuse outright. The Claude Code bridge is read-only unless you
  switch it.
- **It stays in its own tabs.** Folioglass only acts on tabs in its own Folioglass tab group.

Robinhood can change its pages at any time. Folioglass checks each page's layout and warns you when
something doesn't look as expected, rather than showing partial numbers as complete.

## Using Folioglass with your Robinhood account

- **Your own account, for personal use.** Folioglass is meant for looking at your own portfolio.
  Robinhood's terms allow their content for personal, non-commercial use only, so don't use it to
  collect or republish Robinhood's data.
- **It reads at human pace.** One page at a time, only when you ask (or, if you turn it on, one
  refresh an hour of a tab that's already open). It doesn't run in the background, hammer
  Robinhood's servers, or use their private APIs. It reads the same pages you see.
- **What Robinhood's terms say.** As of December 11, 2026, we read Robinhood's
  [Terms & Conditions](https://cdn.robinhood.com/assets/robinhood/legal/Robinhood%20Terms%20and%20Conditions.pdf)
  (dated August 22, 2025) and
  [Customer Agreement](https://cdn.robinhood.com/assets/robinhood/legal/Robinhood-Customer-Agreement.pdf)
  and found no clause about browser extensions or tools that read your account pages. That isn't
  permission: terms change, and Robinhood can restrict any account at its discretion. Read them
  yourself, and use Folioglass at your own risk.
- **Not legal or financial advice.** Nothing here is either.

## Documentation

- [Features in detail](docs/features.md): every card, flag, calculation and setting
- [Claude Code and MCP](docs/claude-code.md): the bridge, its tools and its safety modes
- [Architecture](docs/architecture.md): how the extension is put together, for contributors

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md);
tests run against a local fake Robinhood page, so you don't need an account to work on most of
Folioglass. Please report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Disclaimer

Folioglass is an independent open-source project. It is **not affiliated with, endorsed by or
connected to Robinhood Markets, Inc.** "Robinhood" is used only to describe the site Folioglass
reads. Folioglass is a research tool, **not financial advice**: it shows facts and things worth
checking, never recommendations to buy or sell. Numbers come from Robinhood's pages and may be
incomplete or delayed; check Robinhood before acting.

## License

[MIT](LICENSE) © Willian Keller
