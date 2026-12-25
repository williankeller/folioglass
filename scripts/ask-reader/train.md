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
| `talk.mjs` | Replays whole conversations: learns when a question stands by itself, and how sure a match must be in one |
| `evaluate.mjs` | Scores the shipped file on a writer that had no part in it |

## The data

One `.jsonl` file per writer in `data/`, one wording a line: `{"i": "<intent id or none>", "q": "wording with {places}", "f": true}`. `f` marks a follow-up that leans on the question before; `kind` in `none.jsonl` says why there is no answer. writer1 is never trained on.

`data/talk/` has whole conversations by writers 2 to 4, one a line: `{"turns": [{"q": "as typed", "means": "the plain question it stands for", "i": "<intent id or none>"}]}`. writer1's conversations are kept out of the repo's training data, for scoring only. `data/new.jsonl` has wordings of the 56 questions added last.

The network reads two things: the wording and, in a conversation, the plain question before it. Names in both share their places (`{SYM}` is the same holding in each). One in five standalone wordings is also trained with a random question before it, so that it learns to leave that one alone.

## Building it

Needs Node 18, Python 3 with `torch`, `numpy` and `safetensors`, and [TaylorAI/bge-micro-v2](https://huggingface.co/TaylorAI/bge-micro-v2) (MIT): `config.json`, `vocab.txt` and `model.safetensors` in one folder. From the repo's root:

```sh
S=scripts/ask-reader
fold() { # name, writers held out, sixth of the lines without an answer held out
  node $S/prepare.mjs --data $S/data --base <bge> --out <work>/$1 --hold $2 --fold $3
  python -I $S/train.py --data <work>/$1 --base <bge> --out <work>/$1/reader.bin --epochs 5 --minutes 30
}
# Six writers left out once, two at a time, with each writer of conversations in one of them (about 18 minutes each on 3 threads)
fold a writer1,writer2,writer7,talk-writer2 0/6; fold b writer1,writer3,writer8,talk-writer3 1/6; fold c writer1,writer4,writer9,talk-writer4 2/6
# The one that ships
node $S/prepare.mjs --data $S/data --base <bge> --out <work>/final --hold writer1 --fold 5/6
python -I $S/train.py --data <work>/final --base <bge> --out extension/data/reader.bin --epochs 5 --minutes 40 --check test/fixtures/reader-check.json
# The levels for first questions, in each fold's file too, then those for conversations
for f in <work>/a <work>/b <work>/c extension/data; do node $S/calibrate.mjs --folds <work>/a,<work>/b,<work>/c --goal 0.004 --into $f/reader.bin; done
node $S/talk.mjs --folds <work>/a,<work>/b,<work>/c --stands 0.8,0.9 --sure 0.95,0.96 --goal 0.01 --same 0.95 --into extension/data/reader.bin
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

Trained on writers 2 to 10 and the conversations of writers 2 to 4, 421 plain questions. "Right" is the same main figure as the plain question gives, "offered" is the right question as a button.

| | Writers left out in turn | writer1 |
|---|---|---|
| First questions in conversations: right / wrong | 82.6% / 2.0% of 1,685 | 73.0% / 1.6% of 371 |
| Follow-ups: right / offered / wrong | 27.0% / 46.9% / 0.95% of 4,091 | 23.7% / 50.2% / 1.5% of 1,003 |
| A question of its own after an unrelated one gets what it gets alone | 95.2% of 1,241 | not measured |
| First questions on their own: right / wrong | | 65.9% / 1.7% of 3,021 |

The levels were chosen on the first column, so that one flatters. writer1 was scored on two builds: the first gave 39.3% right and 3.4% wrong on follow-ups, because its levels came from clean plain questions as the ones before. Real conversations carry on from misread turns too, which `talk.mjs` now replays. Expect a new writer to look like the second column.

Tried without gain: a 12-layer teacher, doubting the rules when the matcher sees no question at all, a second network that picks among the first few questions (3 and 6 layers), and a level of its own for each kind of question.
