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

`data/natural/` has the questions that count most: people asked first, without having seen the list, and were labelled afterwards. attack3 to attack6 are four former blind tests, writer2 to writer5 were written for this. One session a line: `{"turns": [{"q", "kind": "new|follow|none", "means", "i", "or", "key"}]}`. `or` names other fair readings, `key` the figures of the answer where they are known, and `i` is `missing` for a fair question that no plain question stands for. Those teach nothing. `data/relabel.json` gives turns the questions added since. natural/writer1 is not in the repo: it is for scoring only.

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
fold a writer1,natural-attack6,natural-writer5 0/6; fold b writer1,natural-attack4,natural-writer2 1/6
fold c writer1,natural-attack5,natural-writer3 2/6; fold d writer1,natural-attack3,natural-writer4 3/6
# The one that ships
node $S/prepare.mjs --data $S/data --base <bge> --out <work>/final --hold writer1 --fold 5/6 --copies 1 --real 10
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

507 plain questions, trained on every set but writer1. "Right" is the same main figure as the plain question gives, "button" adds those where the right question was one of the buttons.

| | Sets left out in turn (the levels were chosen here) | natural/writer1, scored once |
|---|---|---|
| New questions: right / with button / wrong | 76.9% / 92.5% / 0.4% of 2,674 | 67.9% / 90.3% / 3.9% of 361 |
| Follow-ups: right / with button / wrong | 26.9% / 76.9% / 0.9% of 1,740 | 27.3% / 76.7% / 2.2% of 227 |
| No answer, but got one | 0.9% of 1,173 | 1.7% of 172 |

The two columns count wrong differently. On the left, answers in `data/fair.json` were read and accepted as another fair reading: without that list it is 2.6% of new questions and 1.4% of follow-ups. Nobody did that for writer1. The levels and several rules were also chosen on the left column, so expect a new writer to look like the right one.

The levels came from weights trained before the last 29 plain questions were added. One set pair was trained again with them: new questions 79.1% right and 0.9% wrong, follow-ups 20.6% and 1.2%, against 0.8% and 0.9% wrong before on the same sets.

How right and wrong trade off for follow-ups, by `--sure`, with `--first 0.7 --stands 0.75 --wary 0.5`:

| `--sure` | Follow-ups right | wrong | New questions right | wrong |
|---|---|---|---|---|
| 0.70 | 37.4% | 2.0% | 79.6% | 0.7% |
| 0.78 | 32.4% | 1.6% | 78.6% | 0.6% |
| 0.85 | 28.6% | 1.0% | 77.6% | 0.5% |
| 0.88 (ships) | 26.9% | 0.9% | 76.9% | 0.4% |
| 0.92 | 24.1% | 0.9% | 76.4% | 0.5% |

After a turn that got an answer 45% of the follow-ups are right, after one that only got buttons 6%: what "it" is, is then not known, and a guess was right too seldom.

Tried without gain: a 12-layer teacher, doubting the rules when the matcher sees no question at all, a second network that picks among the first few questions (3 and 6 layers), a level of its own for each kind of question, leaving out the older wordings, and taking the first button or the user's own words as what an unanswered turn meant.
