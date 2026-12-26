# Features in detail

Every number below is calculated by code from Robinhood's pages (files under
`extension/data/`). The optional local model only rewords sentences code has written, and its
wording is shown only when every number matches the facts.

## Snapshot

| Card | What it shows | Source |
|---|---|---|
| Account value, Today | Robinhood's own figures | Home page, read by `extract` (`data/portfolio.js`) |
| Summary | What moved your money (see below) | `data/moves.js` and saved history |
| Allocation | ETFs / Stocks / Crypto / Cash, with your targets if set, and the dollars to get back to them | `data/portfolio.js` |
| Concentration | Largest holdings, top-two share, and your largest company once ETFs are counted | `data/portfolio.js`, `data/etfs.js` |
| Returns & income | Total return on what you paid, per-holding return and average cost, dividends this month and year, stock-lending income, pending dividends | Each holding's page and the History page (`data/positions.js`) |
| Dividends · next 90 days | Expected payments and yield on cost | `data/dividends.js` |

ETFs are recognised from a built-in ticker list (`KNOWN_ETFS`); Robinhood's pages don't label them.

<img src="screenshots/returns.png" width="320" alt="Returns and income card: total return, per-holding returns and dividends">

**Returns & income** is read on request (the **Read** button): Folioglass visits each holding's page,
then the History page, in its own tab. The result is saved with an "As of" time, so it is there
the next time you open the panel.

### Summary

What moved your money, **since your last visit** (the last snapshot from an earlier day) or
**today** (Robinhood's daily change):

- the change in holdings plus cash, split into price moves, your buys and sells, and cash (since
  your last visit), so a deposit or a buy doesn't look like a gain;
- the holdings that lost and made you the most, **in dollars** (a big percentage move on a tiny
  position doesn't crowd out a small move on your largest one);
- market context: if you hold a broad fund (VOO, VTI, SPY...), how much of your stocks-and-ETFs
  move it explains;
- the trend from saved history (last days, streaks), once there are 3 days of snapshots.

Code writes a short draft from those numbers, shown right away. If a local model is set up, it
rewords the draft; its wording replaces the draft only if every number matches the facts (same
number, same kind, next to the same symbol). **Look for reasons** reads the Robinhood pages of the
2–3 biggest movers and lists their headlines as *possibly related* (a same-day headline isn't
proof of cause). **Chat about it** opens Ask with the same numbers and headlines.

### Dividends · next 90 days

<img src="screenshots/dividends.png" width="320" alt="Dividends card: expected payments over the next 90 days, confirmed and estimated, and yield on cost per holding">

- **Confirmed:** payments Robinhood shows as pending on the History page, with pay dates.
- **Estimated:** each holding's own pattern (monthly, quarterly, semiannual, annual), learned from
  its past payments on its stock page, repeated at the last amount. An estimate close to a
  confirmed payment for the same company isn't counted twice. A holding needs at least two past
  payments to be estimated.
- **Ex-dividend dates** where Robinhood's stock page shows them.
- **Yield on cost:** today's dividend yield at today's price, over your average cost. Also the
  last 12 months received, over your cost basis.

### ETF look-through

`data/etfs.js` holds a small static dataset of top holdings for:

- S&P 500 funds: VOO, SPY, IVV, SPLG
- Total-market funds: VTI, ITOT, SCHB
- Nasdaq-100 funds: QQQ, QQQM
- SCHD

Folioglass adds what your funds hold of each company to what you hold directly. The Concentration
card then shows your largest company including funds. The tiny-positions flag says, for example,
"PEP: you hold $1.40 directly and about $5.40 more through VOO". The weights are approximate (as of
2025), and only each fund's top holdings are counted; edit `data/etfs.js` to update them.

### Fund fees

`data/fund-fees.js` holds the yearly fee of about 65 widely held funds, each read from its issuer's
own site on the date in the file, with the link. Ask uses it for "how much do my funds cost me a
year". Funds whose issuer's site couldn't be read (Schwab's, for example) aren't in it, and the
answer names the ones it left out.

### Weekly digest

<img src="screenshots/weekly-digest.png" width="320" alt="Your week card: change split into price moves, buys and sells, and cash; biggest movers; allocation drift">

The first time you open the panel in a week (weeks start Monday), a **Your week** card sits at the
top of Snapshot:

- the change over about 7 days, split into price moves, buys and sells, and cash;
- the holdings that moved you most;
- dividends received that week (from the last Returns & income read);
- allocation drift.

**Got it** hides it until next week; **Settings → History → Show this week's digest** brings it
back. It needs a saved snapshot from about a week ago. No notifications or extra permissions.

### Thinking of adding more?

Pick a holding and an amount, then **Check**. Folioglass reads the holding's Robinhood page and works
out (`data/addmore.js`):

- **The numbers:** its share of your portfolio before and after, whether your cash covers it or
  you'd need a deposit first, the shares it buys at today's price and your new average cost, and
  the dividend income it adds.
- **Points for and against:** whether it crosses the 25% single-holding line or makes your top
  two over half the portfolio; whether it moves your allocation toward or away from your targets;
  how much you already own through your ETFs; and its dividend yield against the 10-year Treasury
  (with web research on).
- **Timing:** near the top or bottom of its 52-week range, a big move today, earnings in the next
  three weeks, an upcoming ex-dividend date.
- **News** about the holding and the market, with web research on.

There's no verdict: Folioglass lays out what changes and leaves the decision to you. **Ask about it**
opens Ask with all of it as context.

### Web research (optional)

Off by default. **Settings → Web research** turns it on; Chrome then asks you to allow two sites:

- **news.google.com:** the Google News RSS feed, searched for one holding (`"Company" TICKER
  stock`, from the ticker and the company name Robinhood's History shows) and two fixed market
  searches (`Wall Street stocks close`, `Federal Reserve interest rates`). Quote pages, duplicates,
  single-stock stories in the market list, and anything older than two weeks are dropped.
- **home.treasury.gov:** the daily Treasury yield curve, for the latest 10-year yield.

The queries are built by code (`data/web.js`): never amounts, the holdings list, your questions or
text the model wrote. Requests carry no cookies, and results are cached for 30 minutes. No API
key or account is needed.

Where it shows up: *Thinking of adding more?*, and Ask questions about news, the market, rates or
adding money (the headlines and yield are handed to the model as data, and it's told to name the
source of any headline it uses). Headlines are titles only, as published; Folioglass doesn't check
them. Turning it off gives the two sites' access back to Chrome.

## Flags

Fixed rules on the numbers, not the model (`data/portfolio.js`, `data/extras.js`):

- concentration in one holding or two;
- big drops today;
- crypto share;
- tiny positions;
- low cash;
- drift from your target allocation (5+ points off).

With Returns & income read, it also flags:

- earnings in the next 14 days;
- pending dividends;
- holdings 20%+ below what you paid.

**Materiality** (`data/materiality.js`): a flag has to matter in dollars at your account size. A
6% drop on a $3 position, or a few cents of dividends, is listed in one line under the cards
("smaller items not shown") instead of getting a card.

Each flag has these actions (`data/flagactions.js`):

- **Look into it** reads the holding's Robinhood page (for flags about a holding). It shows the
  facts (share of portfolio, today's move, return against average cost, 52-week range, next
  earnings, income, ETF overlap), things worth considering and a next step, all written by code.
  Headlines from the page appear as *possibly related*. These are things to check, never trade
  instructions.
- **Ask about it** opens Ask with a question about the flag and its facts.
- **Dismiss 7 days** hides it. It comes back early if it gets clearly worse (its measure grows by
  more than 20%).
- **Don't flag this** (for standing choices such as being fully invested, keeping small positions
  or your crypto share) mutes the flag until the situation changes. Hidden flags have **Flag
  again** to bring them back.

## Ask

**The calculator answers first** (`data/calculator.js`), with AI off or on. It reads the question,
works out the answer from your own numbers and shows how it read the question, the steps, the
source and when the numbers were read. Exact rules go first and must account for every word. For
wording they don't know, a small matcher (`data/reader.js`, 9 MB, shipped with the extension) picks
which plain question was meant and shows it as "I read this as"; the same code then works it out.
The matcher never produces a number. When it isn't sure, Ask offers "Did you mean" buttons, or says
what it couldn't do. It can still misread a question, so check how it read yours. A question it
answered is never sent to the model.

It covers your balance, holdings and mix, gains and cost, today's moves, changes over a period,
dividends and other income, trades and deposits, targets, earnings dates, what your funds hold,
and "what if" sums. "It" means the holding you last asked about, until **Clear conversation**.

How a question is put doesn't matter much: greetings, "can you pull up", hurried spelling and
roundabout wording are read the same way. When a question has two honest readings ("how is NVDA
doing": today, or since you bought?), the answer gives both and says which is which.

What it reads on the way (`data/asking.js`), each at most once per question, with **Stop**:

- your home page, when the saved numbers are more than 5 minutes old;
- a stock's chart period, for "how much is KO up this year";
- *Returns & income* (what you paid, and your History), after you click the button: it takes about
  2.5 seconds per holding and moves the Folioglass tab. It is kept for later questions.

If you're signed out or a page can't be read, Ask says so, and dates any saved numbers it uses. If
the holdings don't add up to your account value, the answer says the numbers may be incomplete.
Totals over a period are only given when your History was read back that far: Folioglass scrolls it
back about a year, or to the account's first deposit.

**With a model**, questions that need explaining (why, news, pros and cons) go to it. The rest of
this section is about those.

Ask routes each one to the likely Robinhood page first (a ticker, history, dividends, tax,
crypto...), so the model starts with the right data. Portfolio-wide questions get the computed
numbers and the same conclusions Snapshot shows (`data/conclusions.js`). Answers that contradict
those conclusions, or use numbers that aren't in the facts, are flagged.

The model's tools are `open_page` (named pages from `sites/robinhood.js`, minus login and
settings), `read_current_page`, `chart_period` and, for the vision model only, `look_at_page` (a
screenshot it decides to take). `chart_period` is the one click it can make: code clicks a period
button on a stock's chart (1D, 1W, 1M, 3M, YTD, 1Y, 5Y, MAX; found by its exact label, nothing else)
and returns the change Robinhood shows for it. There are no general click or type tools, so text
planted on a page can at worst skew an answer.

Every stock page the model reads starts with Folioglass's exact numbers for it (value, shares,
average cost, total return since purchase, 52-week range, next earnings), labeled so the model
doesn't mistake your total return for a period return. When a question names a period ("this
year", "past month", "over 5 years"), code clicks that period on the chart before the model starts. Follow-up questions reuse a read from the last 5 minutes instead of
re-reading the page.

**Suggestions written from your numbers** (`data/suggest.js`, code only). Above the chat, *You might be
wondering* shows up to five questions in your own voice, as faint messages on your side of the
chat (the fact that prompted each is in its tooltip):

- your biggest dollar move today ("AAPL is up 4.5% today. What happened?");
- your largest holding, when it's 15% or more;
- earnings in the next two weeks, pending dividends;
- holdings 20%+ below what you paid;
- drift from your target allocation;
- a company you own mostly through your ETFs;
- the week's change, once there's a week of history; the market, with web research on;
- follow-ups on holdings you asked about before ("Anything new with KO since I asked on Dec 9?").

A move has to matter at your account size, there's one suggestion per holding, and holdings you
ask about often rank higher. With AI off, each of these becomes a question the calculator can answer
("How much am I up on AAPL today?").

**Question memory.** Ask keeps your last 40 questions from the past 60 days, with the holdings
they named, in this browser only (`folioglassAsked` in Chrome's extension storage). It uses them for
*Your recent questions* (ask again), for follow-up suggestions and ranking, and, at the start of a
new conversation, passes your last few questions to the model as context so it can pick up where
you left off. **Settings → History → Forget my Ask questions** clears them.

**Follow-ups.** After an answer about one of your holdings, a few follow-up questions appear under
it: its latest news (with web research on), how it has done since you bought it, how much you own
through your ETFs, its next dividend.

Without a model (the default, **AI off**), all of Folioglass works, including Ask's calculator. Only
explaining and discussing need one.

## History

Each time Folioglass reads the Robinhood home page (Snapshot, Refresh, Ask, or `portfolio_snapshot`
from Claude Code), it saves the calculated numbers in IndexedDB, in this Chrome profile only:

- every read for 48 hours;
- then the last read of each hour for a week;
- then the last read of each day for a year.

A snapshot is about 2 KB: account value, today, cash, and each holding's shares, price and change.
Page text is never stored.

History feeds the Summary (last visit, trends) and the weekly digest. Ask also gets comparisons
with about a day, a week and 30 days ago. Claude Code gets the same through `portfolio_history`.

**Settings → History** has an opt-in hourly refresh. It only refreshes a Folioglass Robinhood tab that
is already open (it never opens Robinhood itself), and skips the hour while you're looking at that
tab. **Clear history** deletes all saved snapshots.

## Target allocation

**Settings → Target allocation** (optional): set ETFs / Stocks / Crypto / Cash percentages.
Snapshot shows each group's target and the dollars to get back to it; Flags warn at 5+ points
off. It's plain arithmetic and never trades.

## Layout checks

Every page read reports whether Robinhood's page looked as expected (account value, holdings rows,
position section, History items). If not, the panel and the Claude Code tools say Robinhood's
layout may have changed, instead of showing partial numbers as complete. Snapshot also checks that
the holdings it read add up to the account value, and says so when some may be missing.

## Safety guard

Clicks, typing and Enter/Space on elements matching money-moving or account-changing patterns
(Buy, Sell, Review/Submit order, Transfer, Withdraw, password or bank changes, Log out...) and any
action on sensitive paths are guarded (`lib/guard.js`, rules in `sites/robinhood.js`). Modes, in
**Settings → Safety**:

- **Ask me first** (default): the action waits for **Allow once / Deny** in the side panel (or a
  popup if the panel is closed). No answer in 2 minutes means denied.
- **Read-only**: risky actions are refused outright.
- **Off**: no guard.

The side panel and the local model never click or type at all; the guard is for the browsing
tools available to Claude Code in **Full control** mode and the developer tool console. Other
rules: only `http(s)` URLs, and tools only act on tabs in the Folioglass tab group (you can hand over a tab
with **Let agent use this tab**).
