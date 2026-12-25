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
| `evaluate.mjs` | Scores the shipped file on a writer that had no part in it |

## The data

One `.jsonl` file per writer in `data/`, one wording a line: `{"i": "<intent id or none>", "q": "wording with {places}", "f": true}`. `f` marks a follow-up that leans on the question before; `kind` in `none.jsonl` says why there is no answer. writer1 is never trained on.

## Building it

Needs Node 18, Python 3 with `torch`, `numpy` and `safetensors`, and [TaylorAI/bge-micro-v2](https://huggingface.co/TaylorAI/bge-micro-v2) (MIT): `config.json`, `vocab.txt` and `model.safetensors` in one folder. From the repo's root:

```sh
S=scripts/ask-reader
fold() { # name, writers held out, sixth of the lines without an answer held out
  node $S/prepare.mjs --data $S/data --base <bge> --out <work>/$1 --hold $2 --fold $3
  python -I $S/train.py --data <work>/$1 --base <bge> --out <work>/$1/reader.bin --epochs 5 --minutes 30
}
# Every writer but the first left out once (about 10 minutes each on 3 threads)
fold a writer1,writer2,writer7 0/6; fold b writer1,writer3,writer8 1/6; fold c writer1,writer4,writer9 2/6
fold d writer1,writer5,writer10 3/6; fold e writer1,writer6 4/6
# The one that ships
node $S/prepare.mjs --data $S/data --base <bge> --out <work>/final --hold writer1 --fold 5/6
python -I $S/train.py --data <work>/final --base <bge> --out extension/data/reader.bin --epochs 5 --minutes 30 --check test/fixtures/reader-check.json
node $S/calibrate.mjs --folds <work>/a,<work>/b,<work>/c,<work>/d,<work>/e --without writer1 --goal 0.004 --into extension/data/reader.bin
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

Trained on writers 2 to 10, 365 plain questions. On writer1 (2,920 wordings with an answer) and 484 without one:

| | |
|---|---|
| First questions read right by the rules alone | 17.4% |
| With the matcher | 73.2% |
| Wrong answers from the matcher, of all wordings | 0.6% (20 of 3,404) |

"Right" is the right plain question, or one with the same main figure. Writer1's mistakes were read while the checks and the goal for wrong answers (0.4% on the writers left out, after 0.5% gave 0.9% here) were chosen, so expect a new writer to do a little worse.

Tried without gain: a 12-layer teacher (bge-small-en-v1.5) for the small network to learn from, and doubting the rules when the matcher sees no question at all.
