# The matcher: how reader.bin is made

`extension/data/reader.bin` matches a wording Ask's rules don't know to one of the plain questions in `intents.json`, or to none. It holds no numbers and makes none: the rules in `calculator.js` answer the plain question.

| File | What it does |
|---|---|
| `intents.json`, `none.json` | The plain questions, and what has no answer here |
| `noise.mjs`, `fill.mjs` | Typos and the like; real-looking names, amounts and periods for the `{places}` |
| `prepare.mjs` | Wordings to training rows, through the extension's own reading |
| `train.py` | Fine-tunes the encoder, rounds it to int8, writes `reader.bin` |
| `evaluate.mjs` | Scores the whole path on wordings held out, and sets the level for a sure answer |

## The data

One `.jsonl` file per writer, one wording a line: `{"i": "<intent id or none>", "q": "wording with {places}", "f": true}`. `f` marks a follow-up that leans on the question before. The writers' files aren't in the repo; keep them if you want to build the same weights again.

## Building it

Needs Node 18, Python 3 with `torch`, `numpy` and `safetensors`, and [TaylorAI/bge-micro-v2](https://huggingface.co/TaylorAI/bge-micro-v2) (MIT): `config.json`, `vocab.txt` and `model.safetensors` in one folder. From the repo's root:

```sh
node scripts/ask-reader/prepare.mjs --data <writers> --base <bge-micro-v2> --out <work> --hold writer7,writer8 --copies 3
python -I scripts/ask-reader/train.py --data <work> --base <bge-micro-v2> --out extension/data/reader.bin --check test/fixtures/reader-check.json
node scripts/ask-reader/evaluate.mjs --held <work>/held.json --show --set
node --test test/unit/reader.test.mjs
```

- `--hold` names whole writers. Their wordings are never trained on, so they stand for people the matcher hasn't met. One of them sets the level (`--set`), the other checks it: a level is only honest on wordings that didn't choose it (`--only writer8`).
- `prepare.mjs` lists plain questions the calculator declines and wordings whose slots it misreads (`missed.txt`). Read both before training.
- `train.py --baseline` trains hashed letter groups and one linear layer on the same rows, to show what the encoder adds.
- The seeds are fixed. Another version of torch or another processor still gives slightly different weights, so run the evaluation again after every build.
