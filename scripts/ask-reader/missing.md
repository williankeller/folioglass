# Meanings people asked for, and what the calculator can’t work out

The 28 meanings the 600 blind questions asked for and the calculator lacked now each have a
plain question in `intents.json`, read as a whole sentence by `extension/data/calc-asked.js`
and worked out in `calc-answers.js` and `calc-basis.js`. This is what the data can’t support:
the answer declines and says what is missing.

| Meaning | When it declines |
|---|---|
| Gain or loss on past sales | The holding is gone and not every buy of it is on the History page; or its trades don’t explain the shares in the snapshots (a transfer, a split). One such sale means no total, but the others are given. It is always against the average cost at the time, never tax lots |
| What sold shares would be worth now | The holding is gone: only what you hold has a price |
| Which purchase did best or worst | Buys of holdings since sold aren’t compared, and the answer names them |
| A buy or sale before the first snapshot at a price far above today’s | Its price may have fallen or its shares may have split, and the History page doesn’t say which |
| Gain with dividends | Dividends before the first one read aren’t in it, and the answer says from when it counts |
| How a dividend changed | What you were paid, not the amount per share: the pages don’t show that |
| An imagined past purchase | Only on a day with a snapshot, and only of something held that day |
| Each group, or the holdings, on a past day | Only on a day with a snapshot whose rows add up to the account |
| Dividends on cash split between two holdings | Only holdings you have: others have no yield here |
| What company a ticker is | Only names on your own pages or in `NAMES` |
| Companies held directly and in funds | Only each fund’s largest holdings are known, and only for the funds in `etfs.js` |
