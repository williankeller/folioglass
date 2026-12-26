// The private check's own rules: which Robinhood screen an answer is compared
// with, whether an independent sum agrees, what still needs a look, the counts,
// and what may be copied. Pure functions, unit tested; check.js draws the page.

import { readQuestion } from '../data/calc-read.js';
import { NAMES } from '../data/calc-words.js';
import { ABBREVIATIONS, COMMON_WORDS } from '../data/tickers.js';

const DAY = 86400e3;

// ---- Which screen to compare with -------------------------------------------------------

const HOME = { page: 'home' };
const MOVES = 'A few cents off is fine: prices move.';
/** In the order they're asked. look: what to look at, in words. open: the page the button shows. */
const SCREENS = {
  home: { title: 'Home page', open: HOME, look: `The home page: account value and today’s change at the top, buying power, and each holding’s shares and price in the list. ${MOVES}` },
  stock: { title: 'Page', look: '' }, // one per holding, see stock()
  returns: { title: 'Every holding’s page', open: HOME, look: 'Each holding’s own page, under “Your average cost” and “Total return”. Check one or two from the working, then the sum.' },
  history: { title: 'History', open: { page: 'history' }, look: 'The History page (Account, then History): the items the working names, and that none is missing in that period.' },
  upcoming: { title: 'Coming dividends', open: { page: 'history' }, look: 'Pending dividends at the top of the History page. Estimated ones aren’t on Robinhood: check that they repeat the last payment.' },
  saved: { title: 'Changes over time', open: HOME, look: 'The home page’s chart, set to the same period. It also moves with deposits, so check the direction and the rough size.' },
  sums: { title: 'What-ifs and sums', open: HOME, look: 'Not on Robinhood. Check that the working starts from the right amounts on the home page, and does what the question asks.' },
  funds: { title: 'Inside your funds', open: HOME, look: 'Not on Robinhood. Check the fund’s value on the home page; what’s inside a fund is Folioglass’s own approximate list.' },
  targets: { title: 'Your targets', open: HOME, look: 'The targets you set in Folioglass, against your holdings on the home page.' },
  declined: { title: 'Not answered', open: null, look: 'If you could work it out from what Robinhood shows, it should have answered. If it needs advice, a prediction or something your account doesn’t show, it was right to decline.' },
};
const ORDER = Object.keys(SCREENS);

const BY_ID = Object.fromEntries(Object.entries({
  sums: 'what-if-move what-if-buy what-if-sell what-if-average multiply n-shares how-many-shares deposit-effect cash-into to-weight average-to reach-goal holding-goal swap without wash wash-buy-back percent-of percent-of-number grown-math recover-math',
  funds: 'through-funds inside-fund inside-group whats-inside fund-cost fund-fees own-any',
  targets: 'target-gap',
  upcoming: 'dividend-next dividends-expected',
  history: 'dividends-received payers deposits net-deposits last-trade first-trade trades-in trade-dates income activity realized past-wash dividend-where',
  returns: 'total-return extremes losses side-list side-over better-than-fund average-return gain-share lifetime-gain cost-rank earnings-list top-yield',
}).flatMap(([screen, ids]) => ids.split(' ').map((id) => [id, screen])));
/** Answers about one holding that its own page shows. */
const ON_ITS_PAGE = new Set('holding holding-return share-price from-cost break-even how-is yield earnings-for biggest-return shares-worth earnings-vs-dividend just-the-name doing'.split(' '));

/** r: workOut()'s result. Returns { key, title, look, open }. */
export function screenFor(r) {
  const p = r.parts.find((x) => x.status === 'answered');
  const at = (key) => ({ key, ...SCREENS[key] });
  if (!p) {
    if (r.parts.some((x) => x.need?.targets)) return { ...at('declined'), look: 'You haven’t set targets in Folioglass, so it was right to decline.' };
    // How far saved snapshots go says nothing about Ask.
    if (r.parts.every((x) => /snapshot/i.test(x.reason ?? ''))) return { ...at('declined'), look: 'This needs a snapshot Folioglass saved back then. If you hadn’t read your account in this Folioglass by that day, it can’t know, and it was right to decline.' };
    return at('declined');
  }
  const chart = (p.steps ?? []).join('\n').match(/^Robinhood’s (\S+) chart for (\S+):/m);
  if (chart) {
    const [, period, sym] = chart;
    return stock(sym, r, `${sym}’s page: the line under the price, with ${period} selected on the chart.`);
  }
  if (/^Snapshots/.test(p.source ?? '')) return at('saved');
  const sym = p.memory?.sym;
  if (BY_ID[p.id]) return at(BY_ID[p.id]);
  if (sym && ON_ITS_PAGE.has(p.id)) return stock(sym, r);
  if (/History page/.test(p.source ?? '')) return at('history');
  if (/^(From each|Each) holding/.test(p.source ?? '')) return sym ? stock(sym, r) : at('returns');
  if (/targets/.test(p.source ?? '')) return at('targets');
  // No screen named above: what the calculation is called says enough.
  if (/^(what-if|rebalance|income-(if|swap|goal))|^(times-shares|dividend-change|dividends-buy|make-back|sell-cost|to-share)$/.test(p.id)) return at('sums');
  if (/dividend|income|payout|paid|pays/.test(p.id)) return at('history');
  if (/^fund|inside/.test(p.id)) return at('funds');
  return at('home');
}
function stock(sym, r, look = `${sym}’s page: its price at the top, then “Your market value”, “Shares”, “Your average cost” and “Total return”. Earnings and dividends are further down. ${MOVES}`) {
  const held = r.book?.held(sym);
  return { key: `stock:${sym}`, title: `${sym}’s page`, look, open: { page: held?.kind === 'crypto' ? 'crypto' : 'stock', symbol: sym } };
}

// ---- The independent sum --------------------------------------------------------------------

/**
 * oracle: the module's exports. A question's sum is the function called like its
 * `compute`, or its id, exported by itself or inside an exported object.
 */
export function sumFor(q, oracle) {
  if (!oracle) return null;
  const names = [q.compute, q.id, String(q.id).replace(/\W+/g, '_')].filter(Boolean);
  const places = [oracle, ...Object.values(oracle).filter((x) => x && typeof x === 'object')];
  for (const n of names) for (const o of places) if (Object.hasOwn(o, n) && typeof o[n] === 'function') return o[n];
  return null;
}

/** What a compute function returned -> { values, text, missing }, or null when it says nothing. */
export function normal(x) {
  if (x == null) return null;
  if (typeof x === 'number') return normal({ values: [x] });
  if (typeof x === 'string') return normal({ text: [x] });
  if (Array.isArray(x)) return normal({ values: x.filter((v) => typeof v !== 'string'), text: x.filter((v) => typeof v === 'string') });
  if (x.missing != null) return x.missing ? { values: [], text: [], missing: true } : null;
  const values = (x.values ?? []).map((v) => (typeof v === 'object' && v ? v : { v }));
  const text = x.text ?? [];
  if (values.some((v) => !Number.isFinite(v.v))) return null;
  return values.length || text.length ? { values, text, missing: false } : null;
}

const SHORT = { $: 'usd', '%': 'pct', n: 'count' };
const same = (want, got) => {
  const unit = SHORT[want.unit] ?? want.unit;
  if (unit && unit !== got.unit && !(unit === 'pct' && got.unit === 'count')) return false;
  if (got.unit === 'date') return Math.abs(want.v - got.v) < DAY && new Date(want.v).getDate() === new Date(got.v).getDate();
  // Dollars to the cent, percents to one decimal, counts as good as exact. The sign counts.
  return Math.abs(want.v - got.v) <= ({ usd: 0.0051, pct: 0.0501 }[got.unit] ?? 1e-4);
};

/**
 * Whether the independent sum agrees with Ask: { state: 'agree' | 'disagree' | 'none', rows, note }.
 * rows: [{ v, unit, text, same }], for the page to show next to the answer.
 */
export function compareSum(r, expected, failed = false) {
  if (failed) return { state: 'none', rows: [], note: 'The independent sum didn’t work for this one.' };
  if (!expected) return { state: 'none', rows: [], note: null };
  const parts = r.parts.filter((p) => p.status === 'answered');
  if (expected.missing) {
    return parts.length
      ? { state: 'disagree', rows: [], note: 'The independent sum says this isn’t in your account’s numbers, but Ask answered.' }
      : { state: 'agree', rows: [], note: 'The independent sum also says this isn’t in your account’s numbers.' };
  }
  const got = parts.flatMap((p) => p.values ?? []);
  const said = parts.map((p) => p.headline).join(' ').toLowerCase();
  const rows = [
    // A bare number that isn't in the answer is shown like the answer's number in its place.
    ...expected.values.map((want, i) => { const hit = got.find((v) => same(want, v)); return { v: want.v, unit: hit?.unit ?? SHORT[want.unit] ?? want.unit ?? got[i]?.unit ?? null, same: !!hit }; }),
    ...expected.text.map((t) => ({ text: t, same: said.includes(String(t).toLowerCase()) })),
  ];
  if (!parts.length) return { state: 'disagree', rows, note: 'Ask declined, but the independent sum has an answer.' };
  return { state: r.status === 'answered' && rows.every((x) => x.same) ? 'agree' : 'disagree', rows, note: null };
}

// ---- What to look at --------------------------------------------------------------------------

/** A steady shuffle: the same seed and id always give the same number. */
export function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return h >>> 0;
}

/**
 * items: [{ q, r, sum, screen }]. Sets item.look: whether the owner is asked about it.
 * Of those the independent sum agrees with, 1 in 5 (at least one) is still looked at.
 */
export function plan(items, { seed = '', lookAll = false } = {}) {
  const agree = items.filter((x) => x.sum.state === 'agree');
  const sample = new Set([...agree].sort((a, b) => hash(seed + a.q.id) - hash(seed + b.q.id)).slice(0, Math.ceil(agree.length / 5)));
  const rank = (key) => ORDER.indexOf(key.split(':')[0]);
  return items
    .map((x, i) => ({ ...x, i, sampled: sample.has(x), look: lookAll || x.sum.state !== 'agree' || sample.has(x) }))
    .sort((a, b) => rank(a.screen.key) - rank(b.screen.key) || (a.screen.key < b.screen.key ? -1 : a.screen.key > b.screen.key ? 1 : 0) || a.i - b.i);
}

/** The next question to ask, after `after` (an id), or null when none is left. */
export function nextItem(items, marks, after = null) {
  const at = items.findIndex((x) => x.q.id === after);
  return [...items.slice(at + 1), ...items.slice(0, at + 1)].find((x) => x.look && !marks[x.q.id]) ?? null;
}

/** The buttons for an answer: { key, mark, label, good }. */
export function choices(r) {
  const skip = { key: '3', mark: 'skip', label: 'Skip, doesn’t apply to me' };
  if (r.status === 'declined') return [{ key: '1', mark: 'fair', label: 'Right to decline', good: true }, { key: '2', mark: 'unfair', label: 'Should have answered' }, skip];
  return [
    { key: '1', mark: 'right', label: 'Right', good: true }, { key: '2', mark: 'wrong', label: 'Wrong' }, skip,
    ...(r.status === 'partial' ? [{ key: '4', mark: 'unfair', label: 'Should have answered the rest' }] : []),
  ];
}

// ---- Counts -------------------------------------------------------------------------------------

const EMPTY = () => ({ total: 0, right: 0, wrong: 0, fair: 0, unfair: 0, skip: 0, left: 0 });

/** Everything the summary shows. Agreements nobody looked at count as the sum says, and are counted apart. */
export function tally(items, marks) {
  const out = { ...EMPTY(), unseen: 0, sums: { agree: 0, disagree: 0, none: 0, looked: 0, bad: 0 }, stratum: {}, kind: {} };
  for (const x of items) {
    const own = marks[x.q.id]?.mark ?? null;
    const auto = !own && !x.look ? (x.r.status === 'declined' ? 'fair' : 'right') : null;
    const mark = own ?? auto ?? 'left';
    const rows = [out, ...['stratum', 'kind'].filter((k) => x.q[k]).map((k) => (out[k][x.q[k]] ??= EMPTY()))];
    for (const row of rows) { row.total++; row[mark]++; }
    if (auto) out.unseen++;
    out.sums[x.sum.state]++;
    if (x.sum.state === 'agree' && own && own !== 'skip') { out.sums.looked++; if (own === 'wrong' || own === 'unfair') out.sums.bad++; }
  }
  out.judged = out.right + out.wrong + out.fair + out.unfair;
  return out;
}

/** The likely range of a rate (95%, Wilson), as [low, high] between 0 and 1. */
export function range(k, n) {
  if (!n) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const d = 1 + (z * z) / n;
  return [Math.max(0, (mid - half) / d), Math.min(1, (mid + half) / d)];
}

const pct = (x) => `${Math.round(x * 100)}%`;
const of = (k, n) => (n ? pct(k / n) : '0%');
const questions = (n) => `${n} question${n === 1 ? '' : 's'}`;

/** What the rates mean, in plain sentences. */
export function meaning(t) {
  if (!t.judged) return ['Nothing is marked yet.'];
  const declined = t.fair + t.unfair;
  const [lo, hi] = range(t.wrong, t.judged);
  return [
    `Of the ${questions(t.judged)} counted, Ask got ${t.right} right (${of(t.right, t.judged)}) and ${t.wrong} wrong (${of(t.wrong, t.judged)}).${declined ? ` It declined ${declined}: ${t.fair} fairly, and ${t.unfair} it should have answered.` : ''}`,
    `The wrong rate matters most, because a wrong number looks as sure as a right one. With this many questions, the true wrong rate is probably between ${pct(lo)} and ${pct(hi)}.`,
    t.unseen ? `You didn’t look at ${t.unseen} of these: they count because an independent sum gave the same answer.${t.sums.bad ? ` But of the ${t.sums.looked} like that you did look at, ${t.sums.bad} ${t.sums.bad === 1 ? 'was' : 'were'} not right, so more of them may be wrong too. Look at the rest before trusting the counts.` : ''}` : null,
    t.skip ? `${questions(t.skip)} you skipped ${t.skip === 1 ? 'isn’t' : 'aren’t'} counted.` : null,
    t.left ? `${questions(t.left)} still ${t.left === 1 ? 'needs' : 'need'} a mark, so these counts aren’t final.` : null,
  ].filter(Boolean);
}

export const LABELS = { right: 'right', wrong: 'wrong', fair: 'declined fairly', unfair: 'should have answered', skip: 'skipped', left: 'not marked' };
export const countLine = (c) => Object.entries(LABELS).filter(([k]) => c[k]).map(([k, label]) => `${c[k]} ${label}`).join(', ');

/** The only text "Copy the counts" gives: totals and the question file's own labels. */
export function countsText(t) {
  const group = (title, rows) => (Object.keys(rows).length ? ['', title, ...Object.entries(rows).map(([name, c]) => `- ${name}: ${countLine(c)}`)] : []);
  const [lo, hi] = range(t.wrong, t.judged);
  return [
    'Folioglass check on a real account: counts only',
    `Questions: ${t.total}`,
    `Counted: ${t.judged} (skipped ${t.skip}, not marked ${t.left})`,
    `Right: ${t.right} (${of(t.right, t.judged)})`,
    `Wrong: ${t.wrong} (${of(t.wrong, t.judged)}, likely range ${pct(lo)} to ${pct(hi)})`,
    `Declined fairly: ${t.fair}`,
    `Should have answered: ${t.unfair}`,
    `Independent sums: ${t.sums.agree} agreed, ${t.sums.disagree} differed, ${t.sums.none} had none`,
    `Agreed and looked at: ${t.sums.looked}, of which not right: ${t.sums.bad}`,
    `Counted without a look: ${t.unseen}`,
    ...group('By stratum', t.stratum),
    ...group('By kind', t.kind),
  ].join('\n');
}

// ---- Wording with everything personal taken out ----------------------------------------------------

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|grand|dozen|half|quarter|third|double|triple';
const CALENDAR = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Christmas|Thanksgiving';
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (words, flags) => new RegExp(`(?<![\\w[])(?:${words})(?![\\w\\]])`, flags);
const NAMED = wordRe([...new Set(Object.values(NAMES).flatMap((v) => v.split('|')))].sort((a, b) => b.length - a.length).map(escape).join('|'), 'gi');
const SAFE_NAMES = new Set('I I’m I’d I’ve I’ll Robinhood Folioglass Ask ETF ETFs'.split(' '));

/**
 * A question's wording with every number, ticker and company name replaced. When
 * in doubt it replaces: a word it can't place in the middle of a sentence that
 * starts with a capital, or that Ask doesn't know, goes too. ours: text Folioglass
 * wrote, whose own words are fine.
 */
export function scrub(text, book, { ours = false } = {}) {
  let s = String(text ?? '');
  const q = readQuestion(s, book);
  const cut = (words, to) => { for (const w of [...new Set(words)].filter(Boolean).sort((a, b) => b.length - a.length)) s = s.replace(wordRe(escape(w), 'gi'), to); };
  const holding = '[holding]';
  // Typos too: "nividia" was read as "nvidia", and the wording still says "nividia".
  const typed = q.corrections.filter(([, to]) => q.tokens.some((t) => t.tag === 'SYM' && t.text.toLowerCase().includes(to.toLowerCase()))).map(([from]) => from);
  cut([...q.tokens.filter((t) => t.tag === 'SYM').map((t) => t.text), ...typed], holding);
  // Names and tickers the account holds, however they're written.
  cut(Object.values(book.names).flatMap((n) => [n.raw, n.clean]), holding);
  s = s.replace(NAMED, holding);
  s = s.replace(/\$?\b[A-Z][A-Z0-9.]{0,5}\b(?!\])/g, (w) => (!w.startsWith('$') && (COMMON_WORDS.has(w) || ABBREVIATIONS.has(w)) && !book.held(w) ? w : holding)).replace(/\$[a-z][a-z.]{0,5}\b/gi, holding);
  cut(book.symbols.filter((x) => x.length > 2 && !COMMON_WORDS.has(x)), holding);
  if (!ours) cut(q.unknown, '[word]');
  s = s.replace(/\d[\d,.]*\d|\d/g, '[number]').replace(wordRe(NUMBER_WORDS, 'gi'), '[number]');
  const calendar = new RegExp(`^(?:${CALENDAR})$`);
  s = s.replace(/(?<=[a-z,’')\]] )[A-Z][\w’'&.-]*/g, (w) => (SAFE_NAMES.has(w) || calendar.test(w) || ABBREVIATIONS.has(w) || COMMON_WORDS.has(w) ? w : '[name]'));
  return s;
}

/** The wording of what went wrong, for the owner to read in full before copying it. */
export function wordingText(items, marks, book) {
  const lines = (mark) => items.filter((x) => marks[x.q.id]?.mark === mark).map((x) => {
    const parts = x.r.parts.filter((p) => p.status === 'answered');
    const read = [...new Set(parts.map((p) => p.reading).filter(Boolean))].map((t) => scrub(t, book, { ours: true })).join('; ');
    const ids = [...new Set(parts.map((p) => p.id).filter(Boolean))].join(', ');
    return `- ${scrub(x.q.q, book)}${read ? `\n  Ask read it as: ${read} (${ids})` : ''}`;
  });
  const [wrong, unfair] = [lines('wrong'), lines('unfair')];
  return [
    ...(wrong.length ? ['Answered wrong:', ...wrong] : []),
    ...(unfair.length ? [...(wrong.length ? [''] : []), 'Should have answered:', ...unfair] : []),
  ].join('\n');
}

// ---- What could be read ---------------------------------------------------------------------------------

const monthOf = (t) => new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

/** Known layout warnings without their numbers and tickers; anything else is only counted. */
const SAFE_WARNINGS = [
  [/account value was not found/i, 'The account value wasn’t found on the home page'],
  [/No holdings rows/i, 'No holdings were found on the home page'],
  [/holdings rows could be read/i, 'Some rows of the holdings list couldn’t be read'],
  [/Today’s change was not found/i, 'Today’s change wasn’t found on the home page'],
  [/add up to .* of the account value/i, 'The holdings don’t add up to the account value'],
  [/Could not read the Robinhood home page/i, 'The home page couldn’t be read'],
  [/total return or average cost could not be read/i, 'The position is there, but not its total return or average cost'],
  [/No "Your market value" section/i, 'No “Your market value” part on the page'],
  [/sections but no items could be read/i, 'History has sections but no items could be read'],
  [/moved to another page while/i, 'The Robinhood tab moved to another page during the read'],
  [/Stopped/i, 'The read was stopped'],
];
export const safeWarning = (w) => SAFE_WARNINGS.find(([re]) => re.test(w))?.[1] ?? 'Another problem (it’s on the page, not in this text)';

/**
 * What Folioglass could and couldn't read: [{ part, state: 'yes' | 'partly' | 'no', text }].
 * No amounts, tickers or names in it, so the same words can be copied.
 */
export function readReport({ snap, homeWarnings = [], details, records = [], charts = {}, now = Date.now() }) {
  const rows = [];
  const add = (part, state, text) => rows.push({ part, state, text });
  const some = (part, n, total, extra = '') => add(part, n === total ? 'yes' : n ? 'partly' : 'no', `${n === total ? `on all ${total}` : `on ${n} of ${total}`}${extra}`);
  const found = (part, ok) => add(part, ok ? 'yes' : 'no', ok ? 'found' : 'not found');
  if (!snap) add('Home page', 'no', 'not read yet');
  else {
    found('Account value', snap.accountValue != null);
    found('Today’s change', snap.today != null);
    found('Buying power', snap.buyingPower != null);
    const lost = homeWarnings.some((w) => /holdings rows/i.test(w));
    const off = snap.coverage != null && Math.abs(1 - snap.coverage) > 0.03;
    add('Holdings list', !snap.positions.length ? 'no' : lost || off ? 'partly' : 'yes', !snap.positions.length ? 'nothing found' : lost ? 'some rows couldn’t be read' : off ? 'read, but it doesn’t add up to your account value' : 'read, and it adds up to your account value');
  }
  if (!details) add('Holdings’ pages and History', 'no', 'not read yet');
  else {
    const syms = snap?.positions.map((p) => p.symbol) ?? Object.keys(details.holdings);
    const pages = syms.map((s) => details.holdings[s]);
    const n = (fn) => pages.filter((h) => h && fn(h)).length;
    const total = syms.length;
    some('Holdings’ pages', n(() => true), total);
    some('What you paid, and total return', n((h) => h.position?.averageCost != null && h.position.totalReturn != null), total);
    some('Shares on the page', n((h) => h.position?.shares != null), total);
    const stocks = snap?.positions.filter((p) => p.kind === 'stock').map((p) => details.holdings[p.symbol]) ?? [];
    if (stocks.length) some('Earnings dates', stocks.filter((h) => h?.earnings?.date).length, stocks.length, ' stocks');
    const paying = n((h) => h.dividends?.length);
    add('Dividends on the page', paying ? 'yes' : 'no', `on ${paying} of ${total}; fine if the others don’t pay any`);
    const { income, activity } = details;
    if (!income || !activity) add('History', 'no', 'couldn’t be read');
    else {
      const since = income.coversSince;
      add('History', since && now - since >= 360 * DAY || income.reachedStart ? 'yes' : 'partly', !since ? 'no dated items found' : income.reachedStart ? `back to the account’s start, ${monthOf(since)}` : `back to ${monthOf(since)}`);
      const other = activity.filter((a) => a.kind === 'other').length;
      const kinds = [['buy', 'buys'], ['sell', 'sells'], ['dividend', 'dividends'], ['deposit', 'deposits'], ['withdrawal', 'withdrawals'], ['interest', 'interest'], ['lending', 'stock lending']].filter(([k]) => activity.some((a) => a.kind === k)).map(([, name]) => name);
      add('Kinds of History items', other ? 'partly' : kinds.length ? 'yes' : 'no', `${kinds.join(', ') || 'none recognized'}${other ? `; ${other} item${other === 1 ? '' : 's'} not recognized` : ''}`);
    }
  }
  const periods = Object.values(charts);
  if (periods.length) some('Chart periods', periods.filter(Boolean).length, periods.length);
  const first = records[0]?.readAt;
  const days = first ? Math.floor((now - first) / DAY) : 0;
  add('Saved snapshots', days >= 30 ? 'yes' : days >= 1 ? 'partly' : 'no', !records.length ? 'none' : `${records.length}, ${days >= 1 ? `going back ${days} day${days === 1 ? '' : 's'}` : 'all from today'}${days < 30 ? ', so questions about earlier weeks can’t be answered yet' : ''}`);
  const warnings = {};
  for (const w of [...homeWarnings, ...(details?.warnings ?? [])]) warnings[safeWarning(w)] = (warnings[safeWarning(w)] ?? 0) + 1;
  for (const [w, k] of Object.entries(warnings)) add('Layout warning', 'no', `${w}${k > 1 ? `, ${k} times` : ''}`);
  return rows;
}

export const readText = (rows) => ['Folioglass: what could be read on Robinhood', ...rows.map((r) => `- ${r.part}: ${r.text} [${{ yes: 'ok', partly: 'partly', no: 'no' }[r.state]}]`)].join('\n');
