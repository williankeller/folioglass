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
# Every writer but the first left out in turn (about 10 minutes each on 3 threads)
for k in 2 3 4 5 6; do
  node $S/prepare.mjs --data $S/data --base <bge> --out <work>/$k --hold writer1,writer$k --fold $((k-2))/6
  python -I $S/train.py --data <work>/$k --base <bge> --out <work>/$k/reader.bin --epochs 5
done
# The one that ships
node $S/prepare.mjs --data $S/data --base <bge> --out <work>/final --hold writer1 --fold 5/6
python -I $S/train.py --data <work>/final --base <bge> --out extension/data/reader.bin --epochs 5 --check test/fixtures/reader-check.json
node $S/calibrate.mjs --folds <work>/2,<work>/3,<work>/4,<work>/5,<work>/6 --without writer1 --goal 0.005 --into extension/data/reader.bin
node $S/evaluate.mjs --held <work>/final/held.json --show
node --test test/unit/reader.test.mjs
```

- `--fold` holds out a sixth of the wordings without an answer, a different one each time.
- `calibrate.mjs` keeps each folder's results in `runs.json`; `--again` runs them anew, which a change to the rules or to `reader.js` needs.
- `prepare.mjs` lists plain questions the calculator declines on the made-up account and wordings whose slots it misreads (`missed.txt`). Read both before training.
- `train.py --baseline` trains only the second opinion (letter groups, words and pairs of words), to show what the encoder adds.
- The seeds are fixed. Another version of torch or another processor still gives slightly different weights, so calibrate and evaluate after every build.

## The build that ships now

Trained on writers 2 to 6, 365 plain questions. On writer1 (2,920 wordings with an answer) and 484 without one:

| | |
|---|---|
| First questions read right by the rules alone | 14.1% |
| With the matcher | 58.8% |
| Wrong answers from the matcher, of all wordings | 0.6% (21 of 3,404) |

"Right" is the right plain question, or one with the same answer. The words in `opposites.mjs` were added after reading writer1's mistakes, so these figures are a little kinder than a new writer's would be; before them it was 60.7% and 0.7%. In the file, `calibrate.mjs`'s level is from just before the last small changes to the checks, which only made them stricter.
