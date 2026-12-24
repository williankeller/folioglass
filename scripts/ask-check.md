# Check Ask on your own account

Folioglass shows you its answers one at a time, and you say whether each is right. The check only
connects to Robinhood, in your own tab. Your numbers, marks and notes stay in your Chrome.

> **Never paste numbers or screenshots of your account into a chat or an issue.** The only things
> meant for sending are what the "Copy" buttons give you.

**When:** an evening or a weekend. Prices hardly move then, so answers and screen match.

## Do you already use Folioglass?

### Yes: put the check into it

Your saved history stays, so questions about past weeks can be checked too. You need
[Node.js](https://nodejs.org), the project folder with the check in it, and the questions file.

1. In `chrome://extensions`, open **Details** on Folioglass and find the folder after **Loaded from**.
2. Open a terminal in the project folder with the check and run this, with your own two paths:
   `node scripts/ask-check.mjs "path/to/questions.json" --into "path/to/loaded/folder"`
3. Back in `chrome://extensions`, click the reload arrow on Folioglass. It's now called **Folioglass
   private check**.
4. Click its icon in the toolbar and do the check (below).
5. When you're done, click **Delete my marks and notes** at the end of the check. Then run
   `node scripts/ask-check.mjs --remove "path/to/loaded/folder"` and click the reload arrow again.

Always click the reload arrow in steps 3 and 5: without it, Chrome can keep running the old files or
none at all. Step 5 puts back every file as it was. Your history stays, with the check's reads added
to it. Until then Folioglass opens the check instead of its usual panel, and web research and Claude Code can't
connect. Don't click **Remove** in Chrome: that deletes your saved history.

If step 2 says it can't do it, it has changed nothing, and it tells you why.

### No: use a separate copy

It starts without history, so questions about past weeks will mostly be declined.

1. Get the finished `folioglass-check` folder, or make it in the project folder (needs Node.js):
   `npm install`, then `node scripts/ask-check.mjs "path/to/questions.json" ../folioglass-check`
2. In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose that folder.
3. Click the puzzle piece in the toolbar, then **Folioglass private check**.
4. Do the check (below).
5. When you're done, click **Remove** on it in `chrome://extensions`. That deletes what it read, your
   marks and your notes. Then delete the folder.

## Do the check

1. Click **Launch Robinhood** and sign in yourself if it asks.
2. Click **Read everything** and leave the Robinhood tab in front. It takes about 3 seconds a holding,
   and a little longer for your History. If something is missing from the list you then see, click
   **Copy this list** and send that. It has no amounts, tickers or company names.
3. Click **Start**. Compare each answer with the Robinhood page it names, and press a key:

   | Key | What it does |
   |---|---|
   | `1` | Right, or right to decline |
   | `2` | Wrong, or should have answered |
   | `3` | Skip, doesn't apply to you |
   | `4` | Should have answered the rest (only when it answered part) |
   | `O` | Show the Robinhood page |
   | `N` | Write a note, `Enter` to finish |
   | `U` | Undo the last one |

4. At the end, click **Copy the counts** and paste them where you were asked to. The whole text is
   shown first; it's only counts.
5. If you want to help fix the wrong ones, **Show me the wording** gives their wording with numbers,
   tickers and names replaced. Read all of it before you copy it.

If the keys do nothing, click anywhere in the panel first. You can close it and carry on later. If
prices have moved, click **Read the home page again**.

Some answers are also checked by a separate sum. You're asked about every one that differs, and 1 in 5
of those that agree. The rest are counted without you.
