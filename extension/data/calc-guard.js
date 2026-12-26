// A last look at an answer before it is shown: is it the kind of thing that was
// asked for (a share, a date, a count, a name, an amount of cash), and is every
// condition of the question in it ("since", "without", a number)? If not, it is
// offered as a question to tap and not given as the answer.
//
// It knows nothing about how an answer was found, so it also holds for wordings
// nobody thought of. Pure functions, no browser APIs.

import { modelOf } from './calc-frame.js';
import { tidied } from './calc-tidy.js';

const clean = (s) => String(s ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const A_DAY = new RegExp(`\\b(?:${MONTHS})[a-z]* (?:\\d{1,2}(?:, 20\\d\\d)?|20\\d\\d)\\b|\\b(?:today|yesterday|tomorrow|\\d[\\d.,]* (?:day|week|month|year)s?|every (?:month|quarter))\\b`, 'i');
const NOTHING = /\b(?:no|none|nothing|never|not|don’t|didn’t|haven’t|isn’t|aren’t|already|zero)\b|^yes\b/i;
const TICKER = /(?<![A-Za-z$])[A-Z]{1,5}(?:\.[A-Z])?(?![A-Za-z])/;

/** What kinds of thing a question asks for: 'share', 'date', 'count', 'name', 'cash'. Only where the words leave no doubt. */
export function asksFor(text) {
  const s = clean(text);
  const out = new Set();
  if (/\b(?:(?:what|how many) (?:percent|percentage|%)|(?:share|fraction|proportion|portion|part)) of (?:my|the) (?:whole |entire |total )?(?:account|portfolio|money|holdings)\b|\bhow much of (?:my|the) (?:whole |entire |total )?(?:account|portfolio|thing|lot) (?:is|are|would|will|does|do|comes?)\b/.test(s)) out.add('share');
  else if (/\bis how much of (?:my|the)\b/.test(s)) out.add('share');
  else if (/\b(?:what|how many) (?:percent|percentage)\b|\bwhat % (?:of|is|are)\b|\bas an? (?:percent|percentage|share|fraction) of\b/.test(s)) out.add('percent');
  if (/\bwhen (?:did|do|does|was|were|will|is|are|can)\b(?! (?:i|it|they) (?:bought|sold))|\b(?:what|which|on what|on which) (?:date|day)\b|\bhow long (?:ago|until|till|before)\b/.test(s)) out.add('date');
  if (/\bhow many (?:times|shares|days|holdings|stocks|dividends?|dividend payments|payments|deposits|withdrawals|trades|buys|purchases|sales|companies|positions|funds|etfs|months|weeks|coins)\b/.test(s)) out.add('count');
  if (/^(?:(?:and|so|ok) )*(?:who(?!'s| is my)|which (?:stock|company|fund|etf|holding|position|coin|investment)|what (?:stock|company|fund|etf|holding))\b(?! (?:am|do|did|have|should) i)/.test(s)) out.add('name');
  if (/\bhow much cash (?:would|will|do|could|does|am) (?:i|it|that) (?:\w+ )?(?:have|end up with|left with|leave|be sitting on|sitting on|hold)\b|\bhow much cash (?:would|will) i\b/.test(s)) out.add('cash');
  if (/\b(?:what|how much)(?:'s|'d| is| would| will| do| does| am)?(?: i| be| it)*(?: have)? (?:left|remain|remains)\b(?! (?:in cash|to|until|till))/.test(s) && /\b(?:if|after|selling|sold)\b/.test(s)) out.add('left');
  return out;
}

const GIVES = {
  percent: (h) => /\d ?%/.test(h) || NOTHING.test(h),
  // Of the whole, and not how much something moved: "+50%".
  share: (h) => /(?<![+−\-\d.,])\d[\d.,]* ?%/.test(h) || NOTHING.test(h),
  date: (h) => A_DAY.test(h) || NOTHING.test(h),
  count: (h, r) => r.parts.some((p) => (p.values ?? []).some((v) => v.unit === 'count')) || /(?<![$\d.,])\d[\d,.]* (?:[A-Z]{1,5}\b|\w+)/.test(h) || NOTHING.test(h),
  name: (h) => TICKER.test(h) || NOTHING.test(h) || /\b(?:ETFs|stocks|crypto|cash)\b/i.test(h),
  cash: (h) => /\bcash\b/i.test(h),
  left: (h) => /\b(?:left|keep|cash|without|would be worth|would go from|you’d (?:still )?have)\b/i.test(h),
};

const number = (s) => new Set((clean(s).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?k?/g) ?? []).map((x) => (x.endsWith('k') ? String(Number(x.slice(0, -1)) * 1000) : String(Number(x)))));
const LEAVES_OUT = /\b(?:without|except|excluding|besides|(?<!\b(?:or|in) )minus (?!(?:my |the |its )?(?:cost|what|price))(?=[a-z])|not counting|not including|leaving out|leave out|apart from|aside from|other than|ignoring|ignore|forget(?:ting)?|take away|taking out|setting aside|if you (?:ignore|forget|leave out|take out))\b/;
const FROM_THEN = new RegExp(`\\b(?:since|after) (?:the )?(?:(?:start|beginning|middle|end|mid|early|late|last|this) )?(?:of )?(?:\\d|yesterday|week\\b|month\\b|year\\b|(?:${MONTHS})[a-z]*\\b(?! i\\b)|(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b)`);

/**
 * What the asking part of a "what if" asks about, and what its answer must then
 * speak of: "if I sell 10, how does its weight change" isn't the proceeds.
 */
const CLAUSE = [
  [/\b(?:weight(?:ing)?|allocation|percent(?:age)? of (?:my |the )?(?:account|portfolio)|share of (?:my |the )?(?:account|portfolio)|position size)\b/, /\d[\d.,]* ?%.*\b(?:of (?:your|it)|portfolio|account)\b|\bno .*\bleft\b/i, 'the share of the account'],
  [/\b(?:average|avg) (?:cost|price)\b/, /average cost|\ba share\b/i, 'the average cost'],
  [/\bdividends?\b|\byield\b/, /dividend|yield|\ba year\b/i, 'the dividends'],
  [/\bcash\b/, /cash/i, 'the cash'],
  [/\btargets?\b/, /target/i, 'the target'],
];
/** The part of a conditional question after its condition, or null when it has none. */
function askingPart(s) {
  if (!/\b(?:if|suppose|say|when) i\b|^if\b/.test(s)) return null;
  const m = s.match(/^(?:.*?)\bif\b.*?[,;:]? (?=(?:how|what|which|would|will|do|does|is|am|by how)\b)(.+)$/) ?? s.match(/^((?:how|what|which|by how).+?),? \bif\b/);
  return m?.[1] ?? null;
}

/** Conditions of the question that the plainer question it was read as has lost: 'without', 'since', 'part of a month', 'a number', 'half'. */
function lost(text, as) {
  const [s, t] = [clean(text), clean(as)];
  const out = [];
  if (LEAVES_OUT.test(s) && !LEAVES_OUT.test(t)) out.push('without');
  if (FROM_THEN.test(s) && !/\b(?:since|after|last|past|this|ytd|from|to|made in total|bought|all|overall|total|ever)\b/.test(t)) out.push('since');
  if (new RegExp(`\\b(?:mid|middle of|early|late)(?: |-)(?:the )?(?:month|${MONTHS})`).test(s) && !new RegExp(`\\b(?:mid|early|late)\\b|\\b(?:${MONTHS})[a-z]* \\d`).test(t)) out.push('part of a month');
  if (/\bhalf\b/.test(s) && !/\bhalf\b|\bhalv|\b50\b|\.5\b|\bpercent\b/.test(t)) out.push('half');
  const have = number(t);
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  for (const [w, n] of Object.entries(words)) if (new RegExp(`\\b${w}\\b`).test(t)) have.add(String(n));
  const times = /\b(?:doubl|tripl|halv|half|quadrupl)|\b\d+x\b/.test(t);
  if (!times && [...number(s.replace(/\bs&p ?500\b|\b(?:19|20)\d\d\b|\b401k\b|\b\d+ ?h(?:rs?|ours?)?\b/g, ''))].some((n) => !have.has(n))) out.push('a number');
  return out;
}

/** [the answers, the words they went past, what is missing]. */
const PAST_IT = [
  [['last-trade', 'last-n'], /\b(?:oldest|earliest|first)\b/i, 'the oldest'],
  [['buy-against-average'], /\bfirst\b/i, 'the first'],
  [['first-trade'], /\b(?:holdings|stocks|etfs|companies)\b.*\bfor the first time\b/i, 'what is new'],
  [['trades-in', 'trade-list'], /\b(?:completely|entirely|sold out of|all of my|worth now|each of)\b/i, 'the whole of it'],
  [['trades-in', 'trade-list'], /\bhow much (?:money|cash) (?:do )?i have\b|\badded (?:the )?most\b|\bvalue of (?:the |my )?(?:holdings|stocks|etfs)\b/i, 'something else'],
  [['dividends-received'], /\bin (?:my )?dividend (?:stocks|payers|funds|companies|holdings)\b/i, 'the value'],
  [['holding-return'], /\bis (?!my\b)[^?]*\bprofitable\b/i, 'the company'],
  [['top-yield'], /\bper share\b|\bon cost\b/i, 'the measure'],
  [['target-gap'], /\b(?:since when|how long|when did)\b/i, 'since when'],
  [['dividend-next'], /\bafter the next\b|\bafter that\b/i, 'the one after'],
  [['side-list'], /\b(?:by|per|each|every) (?:of my )?(?:holding|stock|position|ticker|symbol|investment)s?\b(?!.*\b(?:up|down|red|green|winn\w*|los(?:ers?|ing|s)|gainers)\b)/i, 'every holding', /^\d+ holdings? (?:is|are) (?:up|down)/],
  [['side-worth', 'side-cost'], /^(?!.*\b(?:los|red|down|under ?water|winn|up|green|gain|profit|below|above)).*$/i, 'the whole'],
  [['over-amount'], /\bsav(?:e|ed|ing)\b/i, 'what was put in'],
  [['deposits'], /\bhow many times (?:my|the|bigger|larger|more|as)\b/i, 'how many times'],
  [['who-pays-most'], /\bmonth with\b/i, 'the month'],
  [['ranked'], /\bgains?\b.*\btop\b|\btop\b.*\bgains?\b/i, 'the gain'],
  [['what-if-money'], /\bdeposit(?:ed)?\b.*\b(?:is|was) left\b|\bgo(?:ne)? to\b/i, 'what is left'],
  // A neighbour of what was asked: near enough in words, another sum.
  [['high-low'], /\bcash\b(?! (?:included|counted))/i, 'the cash'],
  [['deposits'], /\b(?:became|become|happened) (?:of|to|with)\b.*\bdeposit|\bdeposits?\b.*\b(?:go|goes|went|gone) (?:in)?to\b(?! (?:my|the) account)|\b(?:was|were) (?:my|the) (?:account|portfolio|balance)\b|\bleft\b/i, 'what was asked of the deposit'],
  [['what-if-money'], /\b(?:left|remain\w*) (?:from|of)\b/i, 'what is left'],
  [['realized'], /\bwith (?:the )?(?:ones|shares|stock|those|what)\b|\bincluding\b|\baltogether\b|\bin total\b/i, 'the shares still held'],
  [['gain-with-dividends'], /\b(?:reali[sz]ed|sales|sold)\b/i, 'the sales'],
  [['best-week', 'best-income-month'], /\b(?:week by week|month by month|each (?:week|month))\b/i, 'every one'],
  [['just-period', 'account-change'], /\bwhat was in (?:my|the) (?:account|portfolio)\b|\bdid i (?:own|hold)\b/i, 'the holdings'],
  [['today'], /\btoday\b.*\b(?:overall|all[- ]time|in total)\b|\b(?:overall|all[- ]time|in total)\b.*\btoday\b/i, 'both'],
  [['who-pays'], /\b(?:money|how much|value|worth|total)\b/i, 'the value'],
  [['yield', 'dividends-received'], /\b(?:free|another|extra|new) share\b/i, 'the shares it takes'],
  // "How much money did Nvidia give me" is what it made, not what it's worth.
  [['holding', 'just-the-name', 'share-price'], /\bhow much\b.*\b(?:give|gives|gave|given|earn|earns|earned|made|make|makes|bring|brings|brought) (?:me|us)\b/i, 'what it made'],
  // "If I sell only VOO, how many shares": how many it takes for something, not all of them.
  [['what-if-suppose', 'what-if-sell'], /\bif (?:i|we) sell\b(?!.*\d).*\bhow many(?: shares)?\W*$/i, 'how many it takes'],
  [['not-bought'], /\bno longer\b|\banymore\b/i, 'what is gone'],
];

/** Whether an answer is about a holding: the one before, or another that was named. */
const readsOne = (r, before) => [before.sym, ...(before.syms ?? [])].some((s) => s && new RegExp(`\\b${s.replace('.', '\\.')}\\b`).test(`${r.readAs} ${r.parts[0].restated ?? ''}`)) || /\b[A-Z]{2,5}\b/.test(r.readAs);

/**
 * Why an answer isn't given: the name of what is missing, or null when it's
 * fine. r: calculate()'s result before it is shown. before: the frame.
 */
export function misses(asked, r, before, book) {
  const text = tidied(asked, book);
  if (r.status !== 'answered') return null;
  const said = r.parts.map((p) => p.headline).join(' ');
  const wanted = asksFor(text);
  const now = r.readAs ?? (r.leans ? r.how?.text ?? r.parts[0]?.restated : null) ?? null;
  for (const k of wanted) if (!GIVES[k](said, r)) return k;
  // "The day with the highest amount" is not the day with the biggest gain.
  if (r.parts[0].id === 'best-day' && /\b(?:highest|lowest|most|least|biggest|largest|smallest) (?:amount|balance|value|total|money|worth)\b/i.test(text)) return 'the amount';
  if (r.readAs) { const [gone] = lost(text, r.readAs); if (gone && !(gone === 'without' && /\bleaving out\b/i.test(said))) return gone; }
  // The part of a "what if" that asks, not used.
  const part = askingPart(clean(text));
  if (part && r.parts.length === 1) for (const [re, must, name] of CLAUSE) if (re.test(part) && !must.test(`${said} ${r.parts[0].values?.map((v) => v.label).join(' ') ?? ''}`)) return name;
  // Something is left out, and the plainer question leaves out something else.
  if (r.readAs) { const m = clean(text).match(/\b(?:without|excluding|except|not counting|leaving out|ex) (?:my |the |any )?(cash|etfs?|funds?|crypto|stocks|deposits?|dividends?)\b/); if (m && !clean(r.readAs).includes(m[1].replace(/s$/, '')) && !(/^deposit/.test(m[1]) && /price moves|leaving out/i.test(said))) return 'what is left out'; }
  // One word that changes what is asked, and an answer that went past it.
  for (const [ids, re, name, only] of PAST_IT) if (ids.includes(r.parts[0].id) && re.test(text) && r.parts.length === 1 && (!only || only.test(said))) return name;
  // "Fourth place by value", read as the second.
  if (r.readAs) { const place = text.match(/\b(?:second|third|fourth|fifth|sixth)\b/i)?.[0]; if (place && !/^(?:second|third) quarter/i.test(text.slice(text.indexOf(place))) && !new RegExp(`\\b${place}\\b`, 'i').test(`${said} ${r.readAs}`)) return 'the place'; }
  // The best month is one of gains, unless dividends were spoken of.
  if (!before && r.readAs && r.parts[0].id === 'best-income-month' && !/\b(?:div|dividends?|paid|pay|pays|income|payouts?|payments?|interest)\b/i.test(text)) return 'the gains';
  // "How many shares of it did I buy", after VOO, and "how much must it go up", after Disney: of that one, not of everything.
  if (before?.sym && r.readAs && !readsOne(r, before) && /\b(?:it|its|them|those|that one)\b|\b(?:must|has to|have to|needs? to) (?:go up|rise|climb|recover|come back)\b/i.test(text)) return 'the holding';
  if (!before?.answered || !now) return null;
  // ---- A follow-up without a word for what it asks: the same thing as before, of the same kind ----
  const mine = modelOf(text, book);
  if (!mine.topic && (!mine.move || mine.move.kind === 'unknown') && !wanted.size && before.topic && r.kind !== 'last' && r.how?.shape !== 'when') {
    if (before.asked && r.readAs && !/\b(?:if|suppose|say)\b/i.test(text)) for (const k of asksFor(before.asked)) if (k !== 'name' && !GIVES[k](said, r)) return k;
    const topic = r.readAs ? modelOf(r.readAs, book).topic : null;
    if (topic && topic !== before.topic && !['value', 'cost', 'price'].every((t) => [topic, before.topic].includes(t))) return 'the same measure';
    if (before.asked && asksFor(before.asked).has('count') && !GIVES.count(said, r)) return 'count';
  }
  if (!mine.topic && LEAVES_OUT.test(clean(text)) && !LEAVES_OUT.test(clean(now)) && !/\bleaving out|without\b/i.test(said)) return 'without';
  return null;
}

/** The same plain question, asked for what was wanted: "how much do I get" when it's the cash there would be. Null when there's no such way. */
export function repaired(as, why) {
  if (why === 'cash' && /^if i sell\b/i.test(as ?? '')) return as.replace(/,? (?:how much|what) (?:do|would|will) i (?:get|make)\W*$/i, ', how much cash do I have?');
  return null;
}
