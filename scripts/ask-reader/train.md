# The matcher: how reader.bin is made

`extension/data/reader.bin` matches a wording Ask's rules don't know to one of the plain questions in `intents.json`, or to none. It holds no numbers and makes none: the rules in `calculator.js` answer the plain question.

| File | What it does |
|---|---|
| `intents.json`, `none.json` | The plain questions, and what has no answer here |
| `noise.mjs`, `fill.mjs` | Typos and the like; real-looking names, amounts and periods for the `{places}` |
| `prepare.mjs` | Wordings to training rows, through the extension's own reading |
| `train.py` | Fine-tunes the encoder, rounds it to int8, writes `reader.bin` |
| `opposites.mjs` | Pairs like best week and worst week, and the words that tell them apart |
| `runs.mjs` | Puts held-out wordings through the whole calculator, for the next two |
| `calibrate.mjs` | Learns how sure a match must be, from writers each left out in turn |
| `sessions.mjs`, `natural.mjs` | Real sessions: replay them, learn how sure a match must be in each situation, choose the levels, score |
| `talk.mjs` | The same for the older conversations, written from the list; kept to score `data/talk` |
| `evaluate.mjs` | Scores the shipped file on a writer that had no part in it |

## The data

One `.jsonl` file per writer in `data/`, one wording a line: `{"i": "<intent id or none>", "q": "wording with {places}", "f": true}`. `f` marks a follow-up that leans on the question before; `kind` in `none.jsonl` says why there is no answer. writer1 is never trained on.

`data/natural/` has the questions that count most: people asked first, without having seen the list, and were labelled afterwards. attack3 to attack6 are four former blind tests, writer2 to writer5 were written for this. One session a line: `{"turns": [{"q", "kind": "new|follow|none", "means", "i", "or", "key"}]}`. `or` names other fair readings, `key` the figures of the answer where they are known, and `i` is `missing` for a fair question that no plain question stands for. Those teach nothing. `data/relabel.json` gives turns the questions added since. writer1 and talk1 are there to choose levels on; neither was trained on (`--hold writer1` holds only the older writer1, so add `natural-writer1,natural-talk1`).

Each natural turn is trained on ten times with different typos, every older wording once. Without the older ones follow-ups did worse (the right question first in 73.0% instead of 76.2%, on sets held out).

`data/talk/` has whole conversations by writers 2 to 4, one a line: `{"turns": [{"q": "as typed", "means": "the plain question it stands for", "i": "<intent id or none>"}]}`. writer1's conversations are kept out of the repo's training data, for scoring only. `data/new.jsonl` has wordings of the 56 questions added last.

The network reads two things: the wording and, in a conversation, the plain question before it. Names in both share their places (`{SYM}` is the same holding in each). One in five standalone wordings is also trained with a random question before it, so that it learns to leave that one alone.

## Building it

Needs Node 18, Python 3 with `torch`, `numpy` and `safetensors`, and [TaylorAI/bge-micro-v2](https://huggingface.co/TaylorAI/bge-micro-v2) (MIT): `config.json`, `vocab.txt` and `model.safetensors` in one folder. From the repo's root:

```sh
S=scripts/ask-reader
fold() { # name, writers held out, sixth of the lines without an answer held out
  node $S/prepare.mjs --data $S/data --base <bge> --out <work>/$1 --hold $2 --fold $3 --copies 1 --real 10
  python -I $S/train.py --data <work>/$1 --base <bge> --out <work>/$1/reader.bin --epochs 5 --minutes 30
}
# Two natural sets left out in turn, four times (about 15 minutes each on 3 free threads)
fold a writer1,natural-writer1,natural-talk1,natural-attack6,natural-writer5 0/6; fold b writer1,natural-writer1,natural-talk1,natural-attack4,natural-writer2 1/6
fold c writer1,natural-writer1,natural-talk1,natural-attack5,natural-writer3 2/6; fold d writer1,natural-writer1,natural-talk1,natural-attack3,natural-writer4 3/6
# The one that ships
node $S/prepare.mjs --data $S/data --base <bge> --out <work>/final --hold writer1,natural-writer1,natural-talk1 --fold 5/6 --copies 1 --real 10
python -I $S/train.py --data <work>/final --base <bge> --out extension/data/reader.bin --epochs 5 --minutes 45 --check test/fixtures/reader-check.json
# How sure is sure enough: for a question asked alone, for one that stands by itself in a session, for a follow-up
node $S/natural.mjs --folds "<work>/a=attack6+writer5,<work>/b=attack4+writer2,<work>/c=attack5+writer3,<work>/d=attack3+writer4" \
  --first 0.7,0.8 --stands 0.6,0.7 --sure 0.7,0.8 --into extension/data/reader.bin
node $S/evaluate.mjs --held <work>/final/held.json --show
node $S/evaluate.mjs --judged test/fixtures/ask-60.mjs,test/fixtures/ask-cases.json
node --test test/unit/reader.test.mjs
```

- `calibrate.mjs` sets three things in the file: how sure a match is (`judge`), the level for an answer (`sure`), and the level for doubting an answer the rules gave (`doubt`).
- It keeps each folder's results in `runs.json`; `--again` runs them anew, which a change to the rules or to `reader.js` needs.
- `prepare.mjs` lists plain questions the calculator declines on the made-up account and wordings whose slots it misreads (`missed.txt`). Read both before training.
- `evaluate.mjs --judged` also lists what the rules answer and the second look only offers. Those should be few.
- `train.py --baseline` trains only the second opinion (letter groups, words and pairs of words), to show what the encoder adds.
- The seeds are fixed. Another version of torch or another processor still gives slightly different weights, so calibrate and evaluate after every build.

## The build that ships now

507 plain questions, trained on every natural set but writer1 and talk1 (writer1 of the older conversations). Those two were scored once, then opened: the levels and the rules were tightened on them, so no column below is a fresh test. "Clearly wrong" leaves out another fair reading, judged one by one in `data/fair.json`; "strict" counts those as wrong too.

| | writer1 | talk1 | Sets left out in turn |
|---|---|---|---|
| New questions: right / with button | 68.1% / 93.4% of 361 | 82.6% / 90.2% of 367 | 75.0% / 92.5% of 2,674 |
| clearly wrong / strict | 0.6% / 2.5% | 0.8% / 2.7% | 0.3% / 2.2% |
| Follow-ups: right / with button | 26.9% / 78.0% of 227 | 30.5% / 77.4% of 1,008 | 25.6% / 76.8% of 1,740 |
| clearly wrong / strict | 0.4% / 0.9% | 0.3% / 1.4% | 0.8% / 1.3% |
| No answer, but got one | 0.6% of 172 | 2.6% of 114 | 0.8% of 1,173 |

The first time writer1 was scored 1.7% of the new questions and 1.8% of the follow-ups were clearly wrong, three to four times what the sets left out in turn had promised. Expect a new writer to do worse than this table.

attack7 is a later blind test on the same weights, opened after one scoring; its turns carry key figures (`keys`) and no intent. The rules for pointing words ("that day", "it", "in that time") were then written while looking at it and at the other sets, so these are not fresh figures either. Right / with button / clearly wrong, all sets together (3,599 new questions, 3,277 follow-ups), before and after those rules: new 74.4 / 91.7 / 0.6% and 74.6 / 91.9 / 0.6%; follow-ups 26.9 / 76.0 / 0.8% and 28.4 / 76.3 / 0.5%. attack7 alone: new 61.9 / 81.7 / 3.6% and 67.0 / 85.3 / 3.6%; follow-ups 22.5 / 65.9 / 2.6% and 25.8 / 67.5 / 0.7%.

Of the follow-ups that get only buttons, no large group is safe to answer: a single button is right half the time, a first button at 0.85 or more 60% to 84%. Answered now: a pointing word that stands for the one holding or day the last answer named, when the rules read the whole question; and what rules and matcher read alike, from 0.7 on.

What the level for a first question (`--first`) costs, new questions right and clearly wrong:

| `--first` | writer1 | talk1 | Left out in turn |
|---|---|---|---|
| 0.70 | 68.4% / 0.6% | 83.1% / 0.8% | 75.5% / 0.3% |
| 0.75 (ships) | 68.1% / 0.6% | 82.6% / 0.8% | 75.0% / 0.3% |
| 0.80 | 67.9% / 0.6% | 81.7% / 0.8% | 74.2% / 0.3% |
| 0.85 | 67.0% / 0.3% | 79.3% / 0.8% | 73.1% / 0.2% |
| 0.90 | 64.0% / 0.3% | 76.8% / 0.5% | 71.2% / 0.2% |

How far the first reading is ahead of the second, and whether the second opinion agrees, tell less than the level does. Only a match less than three times as likely as the next one has to be surer (0.86). The mistakes at 0.94 and more are matches the wording contradicts; `against` in `reader.js` stops those.

A pressed button leaves the same memory as its question typed afresh (636 of 636). After one 40% of the follow-ups are right, after buttons nobody pressed 11%.

Tried without gain: a 12-layer teacher, doubting the rules when the matcher sees no question at all, a second network that picks among the first few questions (3 and 6 layers), a level of its own for each kind of question, leaving out the older wordings, and taking the first button or the user's own words as what an unanswered turn meant.
