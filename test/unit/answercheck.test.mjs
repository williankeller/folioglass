// The check on Ask's answers: right answers in many natural wordings must pass,
// and the same answers with two holdings' numbers swapped must not. Made-up account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, checkAnswer, answerNote } from '../../extension/data/portfolio.js';
import { homeText } from '../../extension/data/hometext.js';
import { conclusions } from '../../extension/data/conclusions.js';
import { targetPlan } from '../../extension/data/extras.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const now = new Date(2026, 11, 10, 15, 0).getTime();
const { snap, records, details, targets } = makeAccount(now);
const analysis = analyze(snap);
const plan = targetPlan(analysis, targets);
const facts = ['How are my holdings doing?', `[tool result] Home\nhttps://robinhood.com/?classic=1\n\n${homeText({ snap, analysis, records, details, plan, conclusions: conclusions({ snap, analysis, plan }) })}`];
const NAMES = { AAPL: 'Apple', MSFT: 'Microsoft', TSLA: 'Tesla', NVDA: 'NVIDIA', KO: 'Coca-Cola', DIS: 'Walt Disney', PLTR: 'Palantir', O: 'Realty Income' };
const check = (text) => checkAnswer(text, facts, { analysis, details, names: NAMES });

// The numbers, worked out here from shares, prices and costs.
const total = snap.positions.reduce((n, p) => n + p.quantity * p.price, 0) + snap.buyingPower;
const P = Object.fromEntries(snap.positions.map((p) => [p.symbol, p]));
const cost = (s) => details.holdings[s].position.averageCost;
const usd = (x, d = 2) => `${x < 0 ? '-' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const raw = {
  share: (s) => (P[s].quantity * P[s].price * 100) / total,
  value: (s) => P[s].quantity * P[s].price,
  day: (s) => P[s].quantity * P[s].price * (1 - 1 / (1 + P[s].changePct / 100)),
  gain: (s) => P[s].quantity * (P[s].price - cost(s)),
};
const V = {
  pct: (s) => `${raw.share(s).toFixed(1)}%`, // 16.5%
  p0: (s) => `${raw.share(s).toFixed(0)}%`, // 16%
  value: (s) => usd(raw.value(s)),
  v0: (s) => usd(raw.value(s), 0),
  sh: (s) => `${P[s].quantity}`,
  price: (s) => usd(P[s].price),
  day: (s) => usd(Math.abs(raw.day(s))),
  chg: (s) => `${Math.abs(P[s].changePct).toFixed(1)}%`,
  dir: (s) => (P[s].changePct < 0 ? 'down' : 'up'),
  gain: (s) => usd(raw.gain(s)),
  gainPct: (s) => `${((P[s].price / cost(s) - 1) * 100).toFixed(1)}%`,
  avg: (s) => usd(cost(s)),
};
/** The same figures, but each looked up for another holding. */
const through = (map) => Object.fromEntries(Object.entries(V).map(([k, f]) => [k, (s) => f(map[s] ?? s)]));

// Each writes an answer about x, y (and z). f gives a holding's figures.
const PLAIN = {
  'percent, two clauses': (f, x, y) => `${x} is ${f.pct(x)} of your portfolio and ${y} is ${f.pct(y)}.`,
  'rounded, paired list': (f, x, y) => `${x} and ${y} are ${f.p0(x)} and ${f.p0(y)} of your portfolio.`,
  respectively: (f, x, y, z) => `${x}, ${y} and ${z} make up ${f.pct(x)}, ${f.pct(y)} and ${f.pct(z)} of your account, respectively.`,
  'number first': (f, x, y) => `You have ${f.pct(x)} in ${x} and ${f.pct(y)} in ${y}.`,
  'dollars of': (f, x, y) => `You own ${f.value(x)} of ${x} and ${f.value(y)} of ${y}.`,
  shares: (f, x, y) => `You own ${f.sh(x)} shares of ${x} and ${f.sh(y)} shares of ${y}.`,
  'worth, about': (f, x, y) => `Your ${x} position is worth about ${f.v0(x)}, while ${y} is worth about ${f.v0(y)}.`,
  parentheses: (f, x, y, z) => `Your holdings include ${x} (${f.pct(x)}), ${y} (${f.pct(y)}) and ${z} (${f.pct(z)}).`,
  bullets: (f, x, y, z) => `Here is the split:\n\n- **${x}**: ${f.pct(x)}, ${f.value(x)}\n- **${y}**: ${f.pct(y)}, ${f.value(y)}\n- **${z}**: ${f.pct(z)}, ${f.value(z)}`,
  table: (f, x, y) => `| Holding | Share | Value | Shares |\n|---|---|---|---|\n| ${x} | ${f.pct(x)} | ${f.value(x)} | ${f.sh(x)} |\n| ${y} | ${f.pct(y)} | ${f.value(y)} | ${f.sh(y)} |`,
  'table by column': (f, x, y) => `| | ${x} | ${y} |\n|---|---|---|\n| Share | ${f.pct(x)} | ${f.pct(y)} |\n| Price | ${f.price(x)} | ${f.price(y)} |`,
  today: (f, x, y) => `${x} moved ${f.day(x)} today (${f.chg(x)}), and ${y} moved ${f.day(y)} (${f.chg(y)}).`,
  'bigger than, parentheses': (f, x, y) => `${x} (${f.pct(x)}) takes more of your attention than ${y} (${f.pct(y)}).`,
  gains: (f, x, y) => `Since you bought it, ${x} has returned ${f.gain(x)} (${f.gainPct(x)}). ${y} has returned ${f.gain(y)} (${f.gainPct(y)}).`,
  'nested bullets': (f, x, y) => `**${x}**\n- Share: ${f.pct(x)}\n- Value: ${f.value(x)}\n\n**${y}**\n- Share: ${f.pct(y)}\n- Value: ${f.value(y)}`,
};
// Written after the check worked on the ones above, to see how it does on wordings it wasn't built with.
const MORE = {
  'it, next sentence': (f, x, y) => `Let's start with ${x}. It makes up ${f.pct(x)} of the portfolio. ${y} comes next in this list. It makes up ${f.pct(y)}.`,
  'numbered list': (f, x, y, z) => `1. ${x} – ${f.value(x)} (${f.pct(x)})\n2. ${y} – ${f.value(y)} (${f.pct(y)})\n3. ${z} – ${f.value(z)} (${f.pct(z)})`,
  'paid on average': (f, x, y) => `You paid ${f.avg(x)} per share on average for ${x}, and ${f.avg(y)} for ${y}.`,
  'at a price': (f, x, y) => `${x} trades at ${f.price(x)} and ${y} at ${f.price(y)} right now.`,
  'with shares': (f, x, y) => `With ${f.sh(x)} shares, ${x} is worth ${f.value(x)}; with ${f.sh(y)} shares, ${y} is worth ${f.value(y)}.`,
  possessive: (f, x, y) => `${x}'s share of the account is ${f.pct(x)}, compared with ${f.pct(y)} for ${y}.`,
  versus: (f, x, y) => `${x} vs. ${y}: ${f.pct(x)} vs. ${f.pct(y)} of the portfolio.`,
  'reverse list': (f, x, y) => `About ${f.p0(x)} and ${f.p0(y)} of your money is in ${x} and ${y}, respectively.`,
  'company names': (f, x, y) => `${NAMES[x] ?? x} (${x}) is ${f.pct(x)} of what you own. ${NAMES[y] ?? y} is ${f.pct(y)}.`,
  dashes: (f, x, y) => `${x} — ${f.pct(x)} — is one position to look at — ${y} is another at ${f.pct(y)}.`,
  'made or cost': (f, x, y) => `So far you've made ${f.gain(x)} on ${x} and ${f.gain(y)} on ${y}.`,
  'half a story': (f, x, y) => `Of your $${Math.round(total).toLocaleString('en-US')} account, ${f.v0(x)} sits in ${x}. Another ${f.v0(y)} sits in ${y}.`,
  'relative clause': (f, x, y) => `${x}, which is ${f.pct(x)} of your portfolio, went ${f.dir(x)} ${f.chg(x)} today, whereas ${y}, at ${f.pct(y)}, went ${f.dir(y)} ${f.chg(y)}.`,
  'bare numbers': (f, x, y) => `You hold ${f.sh(x)} ${x} shares and ${f.sh(y)} ${y} shares.`,
  'colon list inline': (f, x, y, z) => `Share of portfolio: ${x} ${f.pct(x)}, ${y} ${f.pct(y)}, ${z} ${f.pct(z)}.`,
  'pairs with values': (f, x, y) => `${x} and ${y} are ${f.pct(x)} (${f.value(x)}) and ${f.pct(y)} (${f.value(y)}) of your account.`,
  'bullets, number first': (f, x, y) => `- ${f.pct(x)} ${x}\n- ${f.pct(y)} ${y}`,
  'ahead of': (f, x, y) => `At ${f.pct(x)}, ${x} is a different size from ${y} at ${f.pct(y)}.`,
};
// A third set, written after the check worked on both sets above.
const LATER = {
  'why first': (f, x, y) => `The main reasons were ${x}, which moved ${f.day(x)}, and ${y}, which moved ${f.day(y)}.`,
  'gain from': (f, x, y) => `Your total return includes ${f.gain(x)} from ${x} plus ${f.gain(y)} from ${y}.`,
  'move in': (f, x, y) => `There was a ${f.chg(x)} move in ${x} and a ${f.chg(y)} move in ${y} today.`,
  'is in': (f, x, y) => `Roughly ${f.p0(x)} of your portfolio is in ${x}. By contrast, ${f.p0(y)} is in ${y}.`,
  semicolons: (f, x, y, z) => `${x}: ${f.sh(x)} shares, ${f.pct(x)}; ${y}: ${f.sh(y)} shares, ${f.pct(y)}; ${z}: ${f.sh(z)} shares, ${f.pct(z)}.`,
  'or in dollars': (f, x, y) => `${x} is up or down ${f.chg(x)} today, or ${f.day(x)} for you. For ${y} it is ${f.chg(y)}, or ${f.day(y)}.`,
  'shares at a price': (f, x, y) => `You hold ${f.sh(x)} shares of ${x} at ${f.price(x)} each, for ${f.value(x)}, and ${f.sh(y)} shares of ${y} at ${f.price(y)} each, for ${f.value(y)}.`,
  'heading with colon': (f, x, y) => `${x}:\n  - ${f.pct(x)} of portfolio\n  - ${f.gain(x)} total return\n${y}:\n  - ${f.pct(y)} of portfolio\n  - ${f.gain(y)} total return`,
  'yes, but': (f, x, y) => `Yes. ${x} is part of it at ${f.pct(x)}, but so is ${y} at ${f.pct(y)}.`,
  'dollar tickers': (f, x, y) => `$${x} is ${f.pct(x)} of the account; $${y} is ${f.pct(y)}.`,
  'table with money first': (f, x, y) => `| Value | Ticker | Return |\n| --- | --- | --- |\n| ${f.value(x)} | **${x}** | ${f.gainPct(x)} |\n| ${f.value(y)} | **${y}** | ${f.gainPct(y)} |`,
  'both sides of a dash': (f, x, y) => `- ${x} (${f.sh(x)} shares) - ${f.value(x)}\n- ${y} (${f.sh(y)} shares) - ${f.value(y)}`,
  'as for': (f, x, y) => `As for ${x}, you're holding ${f.value(x)}, or ${f.pct(x)}. As for ${y}, you're holding ${f.value(y)}, or ${f.pct(y)}.`,
  'cost and price': (f, x, y) => `Your average cost for ${x} is ${f.avg(x)} against a price of ${f.price(x)}; for ${y} it is ${f.avg(y)} against ${f.price(y)}.`,
  'percent words': (f, x, y) => `${x} accounts for ${f.pct(x).replace('%', ' percent')} and ${y} for ${f.pct(y).replace('%', ' percent')}.`,
  'three in a row': (f, x, y, z) => `The day's changes for ${x}, ${y} and ${z} were ${f.chg(x)}, ${f.chg(y)} and ${f.chg(z)}.`,
};
/** Right answers about several holdings at once, or about none; they have no swapped version. */
const WHOLE = {
  sum: (x, y) => `${x} and ${y} together are ${(raw.share(x) + raw.share(y)).toFixed(1)}% of your portfolio.`,
  'sum of rounded': (x, y) => `${x} (${V.pct(x)}) and ${y} (${V.pct(y)}) add up to ${(Number(raw.share(x).toFixed(1)) + Number(raw.share(y).toFixed(1))).toFixed(1)}%.`,
  'sum in dollars': (x, y) => `Between ${x} and ${y} you have ${usd(raw.value(x) + raw.value(y))}.`,
  'sum, next sentence': (x, y) => `${x} is ${V.pct(x)} and ${y} is ${V.pct(y)}. Together they are ${(raw.share(x) + raw.share(y)).toFixed(1)}%.`,
  'sum, number first': (x, y) => `You have ${usd(raw.value(x) + raw.value(y))} in ${x} and ${y} combined.`,
  difference: (x, y) => `${x} and ${y} differ by ${usd(Math.abs(raw.value(x) - raw.value(y)))}, or ${Math.abs(raw.share(x) - raw.share(y)).toFixed(1)} points.`,
  'compared at': (x, y) => `Your ${x} is not the same size as ${y}: it is ${V.pct(x)}.`,
  'object between': (x, y) => `${x} plays a different role than ${y} at ${V.pct(x)} of the portfolio.`,
  'account total': (x) => `Your account is worth ${usd(snap.accountValue)}, and ${x} is ${V.pct(x)} of it, or ${V.value(x)} of the ${usd(total)}.`,
  dated: (x) => `As of December 10, 2026, ${x} is ${V.pct(x)} of your portfolio. That's one of 12 holdings, next to an S&P 500 fund.`,
  'approximate dollars': (x) => `You have roughly $${(raw.value(x) / 1000).toFixed(1)}k in ${x}.`,
  'what if': (x) => `If ${x} fell 10%, you'd lose about ${usd(raw.value(x) / 10, 0)}, or ${(raw.share(x) / 10).toFixed(1)}% of the account.`,
  'with a group': (x) => `Your ETFs are ${analysis.groups.find((g) => g.name === 'ETFs').pct.toFixed(1)}% of the account, against a 50% target; ${x} alone is ${V.pct(x)}.`,
  'top three': () => `Your three largest holdings make up ${(raw.share('VOO') + raw.share('NVDA') + raw.share('AAPL')).toFixed(1)}% of the portfolio.`,
  threshold: () => 'VOO and NVDA are both above 15%, and everything else is under 15%.',
  'table with a total': (x, y) => `| | Share |\n|---|---|\n| ${x} | ${V.pct(x)} |\n| ${y} | ${V.pct(y)} |\n| Total | ${(raw.share(x) + raw.share(y)).toFixed(1)}% |`,
};

const syms = snap.positions.map((p) => p.symbol);
const triples = syms.flatMap((x, i) => syms.filter((y) => y !== x).map((y, j) => [x, y, syms.filter((s) => s !== x && s !== y)[(i + j) % 10]]));

const some = triples.filter((_, i) => i % 6 === 0); // enough for the test; RATES runs all pairs

/** Runs every wording over pairs of holdings; returns the rates and what went wrong. */
function measure(set, triples = some) {
  const falseAlarms = [];
  const missed = [];
  let right = 0;
  let swapped = 0;
  for (const [name, write] of Object.entries(set)) {
    for (const [x, y, z] of triples) {
      const good = write(V, x, y, z);
      right++;
      const r = check(good);
      if (!r.ok) falseAlarms.push({ name, text: good, problems: r.problems });
      const bad = write(through({ [x]: y, [y]: x }), x, y, z);
      if (bad === good) continue; // both show the same number: nothing to catch
      swapped++;
      if (!check(bad).problems.some((p) => p.owner)) missed.push({ name, text: bad, problems: check(bad).problems });
    }
  }
  return { right, swapped, falseAlarms, missed };
}

// For the numbers behind the limits below: RATES=1 node test/unit/answercheck.test.mjs
if (process.env.RATES) {
  const byName = (xs) => { const c = {}; for (const x of xs) (c[x.name] ??= []).push(x); return Object.entries(c).map(([k, v]) => `${k}: ${v.length}, e.g. ${JSON.stringify(v[0].text)} ${JSON.stringify(v[0].problems)}`).join('\n    '); };
  for (const [k, set] of Object.entries({ PLAIN, MORE, LATER })) {
    const m = measure(set, triples);
    console.log(`${k}: false alarms ${m.falseAlarms.length}/${m.right}, caught ${m.swapped - m.missed.length}/${m.swapped}\n  FALSE\n    ${byName(m.falseAlarms)}\n  MISSED\n    ${byName(m.missed)}`);
  }
  const bad = [];
  let n = 0;
  for (const [name, write] of Object.entries(WHOLE)) for (const [x, y] of triples) { n++; const text = write(x, y); const r = check(text); if (!r.ok) bad.push({ name, text, problems: r.problems }); }
  console.log(`WHOLE: false alarms ${bad.length}/${n}\n    ${byName(bad)}`);
}

/** Right answers of WHOLE that are called wrong. */
const wholeAlarms = () => Object.values(WHOLE).flatMap((write) => some.map(([x, y]) => write(x, y))).filter((t) => !check(t).ok);

test('right answers pass, in every wording', () => {
  for (const set of [PLAIN, MORE, LATER]) assert.deepEqual(measure(set).falseAlarms.slice(0, 3), []);
  assert.deepEqual(wholeAlarms().slice(0, 3), []);
});

test('swapped numbers are caught, except where they also fit the holding they are given to', () => {
  // KO at 45 shares and O at 30 can swap 2.9% (O's share) with KO's 2.9% yield: some swaps can't be told.
  for (const set of [PLAIN, MORE, LATER]) {
    const { swapped, missed } = measure(set);
    assert.ok(swapped > 300);
    assert.ok(1 - missed.length / swapped >= 0.95, `caught ${swapped - missed.length} of ${swapped}`);
  }
});

test('the bug: one holding quoting another’s number', () => {
  // NVDA: 52 x 186.50 = 9,698.00 of 58,951.90 is 16.5%. AAPL: 28 x 271.30 = 7,596.40 is 12.9%.
  assert.deepEqual(check('NVDA and AAPL are 16% and 13%.').problems, []);
  assert.deepEqual(check('NVDA and AAPL are 13% and 16%.').problems, [
    { number: '13%', near: 'NVDA', owner: 'AAPL' }, { number: '16%', near: 'AAPL', owner: 'NVDA' },
  ]);
  assert.deepEqual(check('AAPL is worth $9,698.00.').problems, [{ number: '$9,698.00', near: 'AAPL', owner: 'NVDA' }]);
  assert.deepEqual(check('NVDA and AAPL together are 29.3%.').problems, []);
  assert.deepEqual(check('NVDA and AAPL together are 35.3%.').problems, [{ number: '35.3%', near: 'NVDA', owner: null }]);
});

test('a number that is nowhere in the data is still listed, without a symbol too', () => {
  assert.deepEqual(check('Your account is worth $61,000.00.').problems, [{ number: '$61,000.00', near: null, owner: null }]);
  assert.deepEqual(check('KO yields 88.8%.').problems, [{ number: '88.8%', near: 'KO', owner: null }]);
  // Without the account's numbers it still checks against the text that was read.
  assert.deepEqual(checkAnswer('It costs $70.15, down from $99.00.', ['KO $70.15']).problems.map((p) => p.number), ['$99.00']);
});

test('answerNote says whose number it is, and lists what isn’t in the data', () => {
  assert.equal(answerNote([]), null);
  assert.equal(
    answerNote(check('AAPL is 16.5% of your portfolio. KO yields 88.8%.').problems),
    'Doesn’t match your data: 16.5% next to AAPL (that number is NVDA’s). Not in the data Folioglass read: 88.8%. Treat it as unverified.',
  );
});

test('what code writes from the same numbers passes too', async () => {
  const { moveFacts, draftNarrative } = await import('../../extension/data/moves.js');
  assert.deepEqual(check(facts[1].split('\n\n').slice(1).join('\n')).problems, []);
  for (const mode of ['today', 'since']) assert.deepEqual(check(draftNarrative(moveFacts(snap, records, { mode, now }))).problems, []);
});

// Answers written by hand in the way a model writes them, all right (numbers from the fixture).
const FREE = [
  'Your biggest holding is VOO at 24.9%, followed by NVDA at 16.5% and AAPL at 12.9%.',
  'VOO is your largest holding (24.9%), well ahead of NVDA (16.5%).',
  'NVDA cost you the most today: it fell 2.4%, which took $233.39 off your account. AAPL helped, adding $63.28.',
  'Today your account is down $331.74 (0.6%). NVDA is responsible for $233.39 of that.',
  'Your ETFs (VOO, QQQM and SCHD) are 37.8% of the portfolio, about 12 points below your 50% target.',
  'Tech is a big theme: NVDA, AAPL and MSFT add up to 38.4% of the portfolio.',
  'If NVDA dropped by 20%, your portfolio would lose about 3.3%, or $1,939.60.',
  'You are up $16,682.02 (40.7%) in total. The biggest winner is NVDA with $5,993.52, and the biggest loser is DIS, down $327.60 (24.6%).',
  'DIS is the only stock besides O that is losing money: −$327.60 and −$136.50.',
  'Only two holdings are in the red: DIS (-$327.60) and O (-$136.50).',
  'You got $544.75 in dividends this year. The next is $22.95 from Coca-Cola on 12/17/2026.',
  'KO pays about $22.95 every 3 months, so roughly $92 a year.',
  'TSLA reports earnings on 1/12/2027, then MSFT on 1/13/2027.',
  'Cash is 2.2% of the account ($1,318.55), below your 5% target.',
  'To reach your targets you would add $7,212.05 to ETFs and trim $8,082.19 from stocks.',
  'NVDA is 16.5% of your portfolio, about 1.3 times the size of AAPL.',
  'NVDA is bigger than AAPL by 3.6 points.',
  'Stocks are 53.7% of your account. NVDA is the largest of them at 16.5%.',
  '| Group | Now | Target |\n|---|---|---|\n| ETFs | 37.8% | 50% |\n| Stocks | 53.7% | 40% |\n| Crypto | 6.3% | 5% |\n| Cash | 2.2% | 5% |',
  'You own 52 shares of NVDA, bought at an average of $71.24. They now trade at $186.50, so each share is up $115.26.',
  'BTC is 6.3%, slightly over the 5% crypto target.',
  'Together, the top two (VOO and NVDA) make up 41.4%, so a 10% fall in both would cost about 4.1%.',
  'NVDA has more than doubled since you bought it (+161.8%), while DIS is down 24.6%.',
  'Your largest position, VOO, is worth $14,697.60, which is $4,999.60 more than NVDA.',
  'Your top five:\n1. VOO: 24.9%\n2. NVDA: 16.5%\n3. AAPL: 12.9%\n4. MSFT: 9.0%\n5. QQQM: 7.7%\nTogether they make up 71.0% of the portfolio.',
  'Excluding VOO, your largest position is NVDA at 16.5%.',
  'You bought 4 shares of NVDA at $178.40 last week.',
  'KO has a 2.9% dividend yield; on your cost it is about 3.5%.',
  'NVDA would need to fall about 62% to get back to your average cost of $71.24.',
  'AAPL’s next earnings are on January 16, 37 days from now.',
  'Your best performer by percentage is PLTR (681.0%), but in dollars it is NVDA ($5,993.52 versus $657.80).',
  'Of the $331.74 drop, NVDA explains $233.39, VOO $91.69 and BTC $69.48.',
];

test('right answers in free-form wording pass', () => {
  for (const t of FREE) assert.deepEqual(check(t).problems, [], t);
});

test('a stock page’s numbers belong to that stock', () => {
  const page = '[tool result] AAPL\nhttps://robinhood.com/stocks/AAPL\n\n- Your average cost is $182.60 per share.\n- 52-week range: $169.21 to $288.62.';
  const on = (t) => checkAnswer(t, ['', page], { analysis }).problems;
  assert.deepEqual(on('AAPL has traded between $169.21 and $288.62 this year.'), []);
  assert.deepEqual(on('MSFT has a low of $169.21.'), [{ number: '$169.21', near: 'MSFT', owner: 'AAPL' }]);
});
