// Questions Ask reads as a whole sentence, each in one plain wording. The
// matcher puts a person's own words into one of these (scripts/ask-reader/
// intents.json has the same sentences), so what is needed here is a reading
// that is certain, not many wordings: a sentence that isn't exactly one of
// these is left to the rest of the reader. Pure functions, no browser APIs.
//
// A sentence is written with its values taken out: @s a holding, @g a group,
// @t a period, @u an amount of money, @p a percent, @h a number of shares, @n a number.

const U = '(?:@u|@n)';
const H = '(?:@h|@n shares?)';
const NOW = '(?: now)?';

/** [id, the sentence, what else it says: { name: what a bracket holds }]. The calculations are in calc-answers.js, by the same id. */
const SENTENCES = [
  // Dividends, cash and bills
  ['bill-dividends', `how many months of (?:a )?${U}(?: bills?)? (?:do|does|did|would|will|can) my dividends(?: @t)? cover(?: @t)?`],
  ['bill-cash', `how many months of (?:a )?${U}(?: bills?)? (?:does|would|will|can) my cash cover`],
  ['size-for-dividends', `how (?:big|large) does my account need to be for ${U} (?:a|per) (month|year) in dividends`, ['unit']],
  ['percent-of-income', `what is @p of my (dividends|income)(?: @t)?(?: minus ${U})?`, ['what']],
  ['dividend-steps', 'how did the @s dividend change from payment to payment'],
  ['dividend-of-amount', `which holding pays me ${U}`],
  ['dividends-with-expected', 'how do my dividends @t with what is still expected compare to @t'],
  ['dividends-split-cash', 'if i split my cash between @s and @s how much more dividends a year'],
  ['interest-list', 'list my interest payments(?: @t)?'],

  // Sales and purchases
  ['sale-gain', 'how much (?:did|have) i (?:make|made) on my last @s sale'],
  ['sale-gain', 'how much (?:did|have) i (?:make|made) on my last sale'],
  ['sales-gain', 'how much (?:did|have) i (?:make|made) on everything i sold(?: @t)?'],
  ['sold-worth', 'how much would the @s i sold(?: @t)? be worth now'],
  ['sold-worth', 'how much would everything i sold(?: @t)? be worth now'],
  ['buys-ranked', 'which of my (?:@s )?(?:purchases|buys)(?: @t)? did(?: the)? (best|worst)(?: @t)?', ['end']],
  ['buys-ranked', 'which (?:@s )?(?:purchase|buy)(?: @t)? (?:did|has done|was|is doing)(?: the)? (best|worst)(?: @t)?', ['end']],
  ['buys-ranked', '(?:what (?:was|is) )?my (best|worst) (?:purchase|buy)(?: @t)?', ['end']],
  ['average-before', 'what was my average cost for @s before my last buy'],
  ['average-moved', 'how much did my last @s buy change my average cost'],
  ['buy-against-average', 'was my last @s buy (below|above) my average cost', ['side']],
  ['if-bought-average', `if i had bought ${H} more of @s at my average cost how much would i be up on them`],
  ['if-bought-average', 'if i had bought @h of @s at my average cost how much would i be up on them'],
  ['if-bought-then', `if i had bought ${H} of @s @t how much would (?:they|it) be worth now`],
  ['if-bought-then', `if i had put ${U} into @s @t how much would it be worth now`],

  // Gains
  ['gain-with-dividends', 'how much have i made on @s with dividends included'],
  ['gain-with-dividends', 'how much have i made in total with dividends included'],
  ['side-worth', 'how much are my (losing|winning) holdings worth', ['side']],
  ['side-cost', 'how much did i pay for my (losing|winning) holdings', ['side']],
  ['gain-by-group', 'how much have i made on each group'],

  // The account and its parts
  ['share-after-deposit', `if i deposit ${U} what percent of my account (?:is|are|would be) (?:my )?(?:@g|cash)`],
  ['share-after-move', `if i move ${U} from (?:my )?(?:@g|cash) (?:in)?to (?:my )?(?:@g|cash) what percent would each be`],
  ['cash-share-after-trade', `if i (buy|sell) ${U} of (?:my )?@s what percent of my account is cash`, ['trade']],
  ['split-groups', 'if i keep my @g and someone takes my @g how much evens it out'],
  ['split-half', 'if someone takes my @g how much more do they need for half my account'],
  ['divided', 'what is my account divided by @n'],
  ['divided', `what is ${U} divided by @n`],
  ['median-holding', 'what is my median holding'],
  ['groups-then', `how much was each group worth @t(?: and now)?`],
  ['group-then', `how much (?:was|were) my @g worth @t`],
  ['invested-then', 'how much were my investments worth without cash @t'],
  ['price-for-weight', 'what price does @s need to be @p of my account'],
  ['direct-and-funds', 'which companies do i hold directly and in my @g'],
  ['company-name', `what company is @s${NOW}`],

  // Days
  ['streak-loss', 'how much did i lose in my current losing streak'],
  ['today-without', 'which holdings are (up|down) @t without @s', ['side'], { today: true }],
  ['today-under', 'which holdings moved less than @p @t', [], { today: true }],
].map(([id, re, names = [], more = {}]) => ({ id, re: new RegExp(`^${re}$`), names, ...more }));

const MARK = { usd: '@u', pct: '@p', shares: '@h' };
const TAKEN = new Set(['SYM', 'GROUP', 'TIME', 'NUM']);
/** The sentence with its values taken out. "Before my last buy" stays as it is: it's part of the wording, not a period. */
const shape = (t) => (t.tag === 'SYM' ? '@s' : t.tag === 'GROUP' ? '@g' : t.tag === 'TIME' && !t.time.event ? '@t' : t.tag === 'NUM' ? (t.num.unit === 'plain' && /\bmore\b/.test(t.low) ? '@h' : MARK[t.num.unit] ?? '@n') : t.low);

/** Reads one of the sentences above from a question's raw tokens: { id, s, ...what it says, values }, or null. */
export function readAsked(tokens) {
  if (tokens.some((t) => t.tag === 'UNCLEAR' && t.sure) || tokens.some((t) => t.sign)) return null;
  const s = tokens.map(shape).join(' ');
  for (const x of SENTENCES) {
    const m = s.match(x.re);
    if (!m) continue;
    const values = tokens.filter((t) => TAKEN.has(t.tag) && !t.time?.event);
    if (x.today && !values.every((t) => t.tag !== 'TIME' || t.time.today)) continue;
    return { ...Object.fromEntries(x.names.map((n, i) => [n, m[i + 1]])), id: x.id, s, values };
  }
  return null;
}
