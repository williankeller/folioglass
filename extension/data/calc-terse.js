// Questions in a few words and no verb: "Market value of Realty Income.", "p&l
// by ticker today", "palantir gain %", "Schwab fund, avg cost". A measure, whose
// it is and a period, in any order, are put into one plain question. One word
// too many, and it is left to the rest of the reader.
//
// Also: whether a question in a conversation says all it needs by itself.
// Pure functions, no browser APIs.

/** What can be measured: [name, how it's written]. The first that fits is taken, so the longer ones come first. */
const MEASURES = [
  ['average-deposit', 'av(?:era)?ge? (?:monthly )?deposits?(?: amount| size)?|mean deposit'],
  ['yield-cost', 'yield on cost|yoc'],
  ['cost-each', 'av(?:era)?ge? (?:cost|price|buy(?:ing)? price|purchase price|entry|entry price|basis|price paid)|cost per share|unit cost|entry price|buy price'],
  ['cost', 'cost basis|total cost|cost|amount paid|money paid|paid|basis|purchase cost|original cost'],
  ['yield', '(?:current )?(?:dividend |div )?yield'],
  ['dividends', '(?:total )?(?:dividends?|divs?|dividend (?:income|payments?|payouts?|total|receipts?)|payouts?)(?: received| paid| earned| collected| to date)?'],
  ['weight', '(?:portfolio |account |current )?(?:weight(?:ing|age)?|allocation|proportion|exposure|percent of (?:my )?(?:portfolio|account|total|assets)|% of (?:my )?(?:portfolio|account|total|assets)|share of (?:my )?(?:portfolio|account|total)|position percent|portfolio percent|percent weight)'],
  ['shares', '(?:number of |total |no\\.? of )?shares?(?: (?:held|owned|count|total|quantity))?|share count|quantity|qty|units(?: held)?|position size in shares'],
  ['price', '(?:current |last |latest |market |share |stock |unit |live )*(?:price|quote)(?: per share| now| a share)?'],
  ['value', '(?:current |total |present |fair )*(?:market |position |holding |portfolio |account |net asset )*(?:value|val|worth|amount|valuation|balance)(?: held)?|mkt val(?:ue)?|mv|nav'],
  ['gain', '(?:total |overall |net |unreali[sz]ed |open |running |capital |paper |current |intraday |daily |day\'?s? |my )*(?:p ?& ?l|pnl|p ?/ ?l|p and l|profit(?: ?(?:/|and|or|&) ?loss)?|gains?(?: ?(?:/|and|or|&) ?loss(?:es)?)?|loss(?:es)?|returns?|performance|appreciation|growth|change|move(?:ment)?|roi)(?: so far| to date)?'],
];
const EACH = '(?:by|per|for (?:each|every)|each|every|across(?: all)?|of (?:each|every)|for all|of all|all)(?: (?:of )?(?:my |the )?)(?:individual )?(?:ticker|holding|stock|position|symbol|name|company|investment|line|security|share)s?|each|breakdown(?: by (?:ticker|holding|stock|position))?|list(?:ed)?|table';
const ACCOUNT = '(?:whole |total |entire |overall )*(?:account|portfolio|everything|holdings|investments|all holdings|all positions)';
const EXTRA = /\b(?:please|pls|plz|thanks|thank you|the|my|of|for|on|in|to|a|an|and|with|show|give|me|list|get|tell|display|need|want|i|sorted|ranked|rank|sort|order(?:ed)?|descending|ascending|high to low|largest first|desc|total|current|now|as|at|is|are|was|were|has|have|been|so far|from|s|by (?:size|amount|value|percent|percentage))\b/g;

const clean = (s) => String(s ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const PCT = /%|\bpercent(?:age)?(?: terms)?\b|\bpct\b/;

const NAMED_ONE = (read, s) => { const q = read(s); return q.syms.length + q.groups.length === 1; };
/** The plain question a verbless one stands for, or null. read: readQuestion for a text. */
export function terse(text, read) {
  const s = clean(text).replace(/[?.!\s]+$/, '');
  const own = s.replace(/\b(week|month)ly (?=(?:change|gain|loss|move|p ?& ?l|pnl|performance|return))/, (_, u) => (NAMED_ONE(read, s) ? `this ${u} ` : _));
  if (own !== s) return terse(own, read);
  if (s.length > 90 || MIDWAY.test(s) || /\b(?:asset|types?|class(?:es)?|groups?|kinds?|categor(?:y|ies)|sectors?|months?ly|month by|per month|quarter(?:ly)?)\b/.test(s) || /\b(?:earnings|what|how|which|who|when|where|why|if|did|do|does|should|would|will|can|could|than|vs|versus|against|compared?|without|except|excluding|not|and what|before|after|than|most|least|best|worst|top|biggest|largest|smallest|highest|lowest|first|last (?!price|quote|week|month|quarter|year|\d)|next|average holding|median)\b/.test(s)) return null;
  const q = read(s.replace(/\b(?:intraday|day'?s?|daily) (?=(?:p ?& ?l|pnl|p ?\/ ?l|gain|loss|change|move|return|performance|result))/g, 'today '));
  if (q.syms.length > 1 || q.groups.length > 1 || q.nums.length || (q.syms.length && q.groups.length) || (q.times?.length ?? 0) > 1 || q.time?.future) return null;
  let rest = ` ${s.replace(/[,;:()"]/g, ' ')} `;
  const take = (w) => { const i = rest.indexOf(` ${w.toLowerCase()} `); if (i < 0) return false; rest = `${rest.slice(0, i)}  ${rest.slice(i + w.length + 1)}`; return true; };
  const bare = (t) => clean(t.text ?? t.low).replace(/[,;:()"?.!]+/g, ' ').replace(/'s$/, '').trim();
  const raw = q.raw ?? q.tokens;
  let when = q.time ? q.tokens.find((t) => t.tag === 'TIME')?.text ?? null : null;
  rest = rest.replace(/'s\b/g, ' ');
  for (const t of raw) if (['SYM', 'GROUP', 'TIME'].includes(t.tag) && !take(bare(t))) return null;
  if (/\b(?:intraday|day'?s?|daily)\b/.test(rest) && !when) { when = 'today'; rest = rest.replace(/\b(?:intraday|day'?s?|daily)\b/, ' '); }
  const percent = PCT.test(rest);
  let what = null;
  const each = new RegExp(`(?<= )(?:${EACH})(?= )`).exec(rest);
  if (each && !q.syms.length) rest = rest.replace(each[0], ' ');
  rest = rest.replace(/\s+/g, ' ');
  for (const [name, re] of MEASURES) { const m = new RegExp(`(?<= )(?:${re})(?= )`).exec(rest); if (m) { what = name; rest = rest.replace(m[0], ' '); break; } }
  const all = new RegExp(`(?<= )(?:${ACCOUNT})(?= )`).exec(rest);
  if (all) rest = rest.replace(all[0], ' ');
  // "Palantir %", "percent in crypto": a share of the account.
  if (!what && percent && (q.syms.length || q.groups.length) && !when) what = 'weight';
  if (!what) return null;
  if (rest.replace(PCT, ' ').replace(/\b(?:dollars?|\$|usd)\b|\$/g, ' ').replace(EXTRA, ' ').replace(/[^a-z0-9]/g, '')) return null;
  const sym = q.syms[0]?.symbol ?? null;
  const group = q.groups[0] ? { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' }[q.groups[0]] : null;
  const who = sym ?? (group ? `my ${group}` : null);
  const by = !!each && !sym;
  const at = when ? ` ${when}` : '';
  switch (what) {
    case 'average-deposit': return who || by ? null : `what is my average deposit${at}`;
    case 'yield-cost': return when ? null : sym ? `what is my yield on cost for ${sym}` : who ? null : 'what is my yield on cost';
    case 'yield': return when || by ? null : sym ? `what is the dividend yield of ${sym}` : who ? null : 'what is my dividend yield';
    case 'cost-each': return when ? null : by ? 'what is my average cost for each holding' : sym ? `what is my average cost for ${sym}` : null;
    case 'cost': return when || by ? null : who ? `how much did i pay for ${who}` : 'what is my total cost basis';
    case 'dividends': return by ? `show my dividends by holding${at}` : who ? `how much has ${who} paid me in dividends${at}`.replace(/^how much has my (.*?) paid/, 'how much have my $1 paid') : `how much did i get in dividends${at}`;
    case 'weight': return when ? null : by ? 'what percent is each holding' : who ? `what percent of my account is ${who}` : null;
    case 'shares': return when ? (sym ? `how many shares of ${sym} did i have${at}` : null) : by ? 'how many shares of each holding do i have' : sym ? `how many shares of ${sym} do i have` : null;
    case 'price': return by ? (when ? null : 'what is the price of each holding') : sym ? (when ? `what was the price of ${sym}${at}` : `what is the price of ${sym}`) : null;
    case 'value': if (percent && who && !when) return `what percent of my account is ${who}`; return by ? (when ? null : 'how much is each holding worth') : who ? (when ? `how much was ${who} worth${at}` : `how much is ${who} worth`) : when ? `how much was my account worth${at}` : 'how much is my account worth';
    case 'gain': {
      if (by) return when ? (q.time.today || when === 'today' ? 'how much is each holding up or down today' : `how much did each holding change${at}`) : 'how much have i made on each holding';
      if (who) return when ? (q.time?.today || when === 'today' ? `how much is ${who} up or down today` : `how much did ${who} change${at}`) : `how much have i made on ${who}${percent ? ' in percent' : ''}`;
      return when ? (q.time?.today || when === 'today' ? 'how much am i up or down today' : `how much did my account change${at}`) : 'how much have i made in total';
    }
    default: return null;
  }
}

const BACK = /\b(?:it|its|it's|that|this(?! (?:day|week|month|quarter|year|morning|december|november|october))|those|them|they|their|these|there|then|same|ones?|both|each|either|other|others|rest|instead|too|also|as well|again|he|she|him|his|her|hers|else|still|more|less|left|the (?:two|three|four|first|second|third|last|lot|latter|former))\b/;
/** "The purchases", after a list of them. */
const THOSE = /\bthe (?:purchase|buy|sale|trade|deposit|payment|withdrawal)s?\b/;
const MIDWAY = /^(?:take out|take away|leave out|add|drop|and|or|but|so|then|now|just|only|in|on|over|by|for|from|with|without|minus|plus|of|since|what about|how about|same|not|ok|okay|no|yes|also|except|excluding|including|including|instead)\b/;
/** The words as they were typed, before they are put plainly: "get rid of the lot". */
const goesBack = (raw) => { const s = clean(raw).replace(/^(?:hi|hello|hey|please|ok|okay|thanks|thank you)\b[\s,.!]*/, ''); return MIDWAY.test(s) || BACK.test(s) || /\bthe lot\b/.test(s); };
/** Whether a question starts in the middle or points at something said before. */
export const pointsBack = (text) => goesBack(text);
/** Whether it asks for something, and nothing in it points back at the question before. */
export function asks(text, read, raw = text) {
  const s = clean(text).replace(/[?.!\s]+$/, '');
  const topics = topicsOf(read(s));
  const whose = topics.some((t) => ['DIVIDEND', 'DEPOSIT', 'WITHDRAW', 'INTEREST', 'CASH', 'EARNINGS', 'PENDING', 'LENDING'].includes(t)) || /\b(?:my|account|portfolio|total|overall|altogether|everything)\b/.test(s);
  return (whose || topics.includes('MOVERS')) && !THOSE.test(s) && !MIDWAY.test(s) && !BACK.test(s) && !goesBack(raw) && topics.length > 0 && (s.split(' ').length >= 3 || topics.includes('MOVERS'));
}
const topicsOf = (q) => [...new Set((q.raw ?? q.tokens).map((t) => t.tag))].filter((t) => !['SYM', 'GROUP', 'TIME', 'NUM', 'FILL', 'MAYBE', 'HOWMUCH', 'WHICH', 'HAVE', 'PCT', 'UNKNOWN', 'POINTER', 'LIST', 'ALL', 'TOTAL', 'HOLDINGS', 'PORTFOLIO', 'IT', 'THAN'].includes(t));

/**
 * Whether a question says all it needs: what is asked (a measure or a deed),
 * whose it is, and nothing that points back. "How much is my QQQM up" does, "and
 * Tesla?" and "how much is it worth" don't. read: readQuestion for a text. after:
 * whether there was a question before, that "dividends this year" could go on from.
 */
export function complete(text, read, after = false, raw = text) {
  const s = clean(text).replace(/^(?:hi|hello|hey|please|ok|okay|thanks|thank you|great|good (?:morning|evening|afternoon))\b[\s,.!]*/, '').replace(/[?.!\s]+$/, '');
  // "How much has Coke grown since I bought it": the one that was named.
  const q = read(s);
  const free = q.syms.length === 1 ? s.replace(/\b(bought|got|sold|owned|had|purchased|own|have|hold) (?:it|them)\b/g, '$1') : s;
  if (after && (THOSE.test(s) || /^how (?:many|much)(?: of)? \S+$/.test(s))) return false;
  if (!s || MIDWAY.test(s) || BACK.test(free) || (free === s && goesBack(raw))) return false;
  if (q.unknown.length) return false;
  const tags = new Set((q.raw ?? q.tokens).map((t) => t.tag));
  const whose = q.syms.length || q.groups.length || q.nums.length || (!after && ['DIVIDEND', 'DEPOSIT', 'WITHDRAW', 'INTEREST', 'TARGET', 'EARNINGS'].some((t) => tags.has(t))) || ['PORTFOLIO', 'HOLDINGS', 'CASH'].some((t) => tags.has(t)) || /\b(?:my|mine|i (?:have|own|hold|\'ve got))\b/.test(clean(raw));
  const topic = topicsOf(q);
  return !!whose && (topic.length > 0 || q.syms.length > 0 && s.split(' ').length > 2) && s.split(' ').length >= 3;
}
