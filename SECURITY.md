# Security

Please **don't open public issues for security problems.** Report them privately through
[GitHub Security Advisories](https://github.com/williankeller/folioglass/security/advisories/new)
instead.

You'll get a reply within a few days. Once a fix is out, you'll be credited unless you'd rather
not be.

## What counts

Folioglass runs next to a brokerage account, so these are especially important:

- any way for Folioglass, its local model or the Claude Code bridge to click, type or submit
  something on Robinhood that the guard should have stopped (orders, transfers, withdrawals,
  account or security settings);
- text on a web page (prompt injection) getting the model or a tool to act outside read-only
  mode, open non-Robinhood pages in Research mode, or leak data;
- the bridge accepting connections from anything other than the Folioglass extension, or listening
  beyond `127.0.0.1`;
- portfolio data leaving the computer (including through a web-research query), or being stored
  somewhere other than the browser profile;
- web research reaching any site other than news.google.com and home.treasury.gov, or running while
  it's switched off;
- the Markdown renderer producing live HTML from model or page text.

## Good to know

- Folioglass never handles Robinhood credentials. You sign in yourself in the Folioglass tab.
- The bridge is off until you enable it in Settings, and Research (read-only) mode is the default.
  Set `FOLIOGLASS_EXTENSION_ID` to accept only your extension's ID.
- Please don't include real account numbers, balances or screenshots of a real account in a
  report; describe the steps instead.
