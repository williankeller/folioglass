# Check Ask on your own account

You sign in to Robinhood as usual, Folioglass shows you its answers one at a time, and you say
whether each is right. It's a separate test copy of Folioglass that only connects to Robinhood, in
your own tab. Your numbers, marks and notes stay in your Chrome.

> **Never paste numbers or screenshots of your account into a chat or an issue.** The only things
> meant for sending are what the "Copy" buttons give you.

## 1. Get the folder

If someone gave you a finished `folioglass-check` folder, put it somewhere it can stay until you're
done, such as Documents, and go to step 2.

Otherwise make it yourself. You need [Node.js](https://nodejs.org) and the Folioglass project folder
with the right branch. Open a terminal in the project folder and run these, with the path of the
questions file you were given:

```bash
npm install
node scripts/ask-check.mjs path/to/questions.json ../folioglass-check
```

The folder appears next to the project folder.

## 2. Add it to Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**, top right.
3. Click **Load unpacked** and choose the `folioglass-check` folder.
4. Click the puzzle piece in the toolbar, then **Folioglass private check**. It opens beside the page.

Your usual Folioglass can stay installed. The two don't share anything, so this copy starts without
your saved snapshots. Questions about past weeks will mostly be declined, and the page says so.

## 3. Read your account

1. Click **Launch Robinhood**. Sign in yourself if it asks.
2. Click **Read everything** and leave the Robinhood tab in front. It takes about 3 seconds a holding,
   and a little longer for your History.
3. Look at **What could be read**. If something is missing, click **Copy this list** and send that. It
   has no amounts, tickers or company names.

An evening or a weekend is best: prices hardly move then, so answers and screen match.

## 4. Mark the answers

Compare each answer with the Robinhood page it names. Questions about the same page come together.

| Key | What it does |
|---|---|
| `1` | Right, or right to decline |
| `2` | Wrong, or should have answered |
| `3` | Skip, doesn't apply to you |
| `4` | Should have answered the rest (only when it answered part) |
| `O` | Show the Robinhood page |
| `N` | Write a note, `Enter` to finish |
| `U` | Undo the last one |

If the keys do nothing, click anywhere in the panel first. You can close it and carry on later. If
prices have moved, click **Read the home page again**.

Some answers are also checked by a separate sum. You're asked about every one that differs, and 1 in 5
of those that agree. The rest are counted without you.

## 5. Send the counts

Click **Copy the counts** and paste them where you were asked to. The whole text is shown first; it's
only counts. If you want to help fix the wrong ones, **Show me the wording** gives their wording with
numbers, tickers and names replaced. Read all of it before you copy it.

## 6. Remove it

In `chrome://extensions`, click **Remove** on **Folioglass private check**. That deletes what it read,
your marks and your notes. Then delete the folder.
