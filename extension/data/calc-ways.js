// Short everyday wordings for the sums of calc-that.js and calc-whole.js, each
// put into its one plain sentence: "best sale I ever made", "KO ex-dividend
// date", "down today but up overall". A pattern takes the whole question or
// nothing. Pure functions, no browser APIs.

const X = "(?:my |the )?((?!(?:my|the|all|any|what|which|when|how|if|every|each|total|best|worst|i|it|is|a|to|in|into|on|of|for|from|with|last|first|it|that|them|this|those|everything)\\b)[a-z][a-z0-9.&'-]*(?: (?!(?:and|or|not|for|with|today|this|last|since|a|each|every|when|at|in|on|to|instead|do|does|did|is|are|was|were|gain|gains|loss|profit|return|weight|dividend|dividends|ex|shares|including|a|per|until|would|will|needed|pay|pays|paid|go|goes|gone|altogether|made|have|i|buys?|purchases?|percent|share)\\b)[a-z][a-z0-9.&'-]*)?)(?: stock| shares| fund)?";
const USD = '(\\$?\\d[\\d,.]*(?: ?(?:k|m|grand|thousand|million|dollars|bucks))?)';
const N = '(\\d+|two|three|four|five|six|seven|eight|nine|ten)';
const THING = '(?:holdings?|stocks?|positions?|investments?|ones?|things?|funds?|companies|company|names?|shares?|tickers?|etfs?)';
const LEAD = "(?:what(?:'?s| is| are| was| were)? |which (?:are|is|was|were)? ?|show(?: me)? |list(?: me)? |give me |tell me |see )?(?:all )?(?:of )?(?:my |the )?";
const HOLD = '(?: (?:that )?(?:i )?(?:own|have|hold)| of mine| in (?:my|the) (?:account|portfolio))?';
const WHEN = '((?: (?:today|yesterday|this (?:week|month|quarter|year)|last (?:week|month|quarter|year)|(?:in |over |during |for )?the (?:last|past) .+?|since .+?|in (?:20\\d\\d|january|february|march|april|may|june|july|august|september|october|november|december)))?)';
const AGO = '((?:a|an|one|two|three|four|five|six|\\d+) (?:days?|weeks?|months?) ago|(?:on )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* \\d{1,2})';
const PER = '(?:per|each|every|by|a|for each|for every)';
const LONG = '(?: (?:ever|i ever (?:made|did|had)|i(?:\'ve| have)? (?:ever )?made|so far|of all time|all time|to date))?';
const re = (s) => new RegExp(`^\\W*(?:(?:so|and|ok|okay|hey|hi|please|well|now),? )*${s}(?: (?:please|thanks|though|then))?\\W*$`, 'i');
const time = (t) => (t?.trim() ? ` ${t.trim()}` : '');
const day = (t) => t.trim();
const many = (kind) => (/^etf/i.test(kind) ? 'ETFs' : 'holdings');
const SAME = '(?:instead of|and not|rather than|not|over)';

export const WAYS = [
  // ---- Ex-dividend dates ----
  [re(`(?:when|what day|on what day) (?:is|does|did|will|has) ${X} (?:go |going |gone |went |be |trade )?ex[- ]?div(?:idend)?s?`), (m) => `when is the ex dividend date of ${m[1]}`],
  [re(`(?:has|did|is|does) ${X} (?:already )?(?:go |going |gone |went )?(?:already )?ex[- ]?div(?:idend)?s?(?: yet| already| soon)?`), (m) => `when is the ex dividend date of ${m[1]}`],
  [re(`(?:when(?:'?s| is) |what(?:'?s| is) )?(?:the )?(?:next )?${X}(?:'s)? (?:next )?ex(?:[- ]?div(?:idend)?)?[- ]?(?:date|day)`), (m) => `when is the ex dividend date of ${m[1].replace(/'s$/, '')}`],
  [re(`(?:when(?:'?s| is) |what(?:'?s| is) )?(?:the )?(?:next )?ex(?:[- ]?div(?:idend)?)?[- ]?(?:date|day) (?:for|of|on) ${X}`), (m) => `when is the ex dividend date of ${m[1]}`],
  [re(`${LEAD}(?:upcoming |coming |next )?ex(?:[- ]?div(?:idend)?)?[- ]?(?:dates|days|calendar)(?: coming(?: up)?)?${WHEN}`), (m) => `which ex dividend dates are coming up${time(m[1])}`],
  [re(`(?:which|what|do any|any)(?: of my| of mine)? ?${THING}?${HOLD} (?:go|going|goes|are going|trade) ex[- ]?div(?:idend)?s?(?: soon| next)?${WHEN}`), (m) => `which ex dividend dates are coming up${time(m[1])}`],

  // ---- Gains with sales, dividends, everything ----
  [re(`(?:what(?:'?s| is) )?(?:my |the )?(?:total |whole |overall |full )?(?:gain|gains|profit|return|loss|result|made|p&l) (?:on|from|for) ${X},? (?:with|including|incl|counting|plus)(?: the| my)? (?:sales?|sold shares|(?:shares|stock) (?:i )?sold|what i(?:'ve)? sold)`), (m) => `how much have i made on ${m[1]} including the shares i sold`],
  [re(`${X} (?:total )?(?:gain|gains|profit|return|loss|result|p&l),? (?:with|including|incl|counting|plus)(?: the| my)? (?:sales?|sold shares|(?:shares|stock) (?:i )?sold|what i(?:'ve)? sold)`), (m) => `how much have i made on ${m[1]} including the shares i sold`],
  [re(`how much (?:did|have|do) i (?:make|made|earn|earned|lose|lost|gain|gained) (?:on|from|with) ${X}(?: altogether| in total| overall)?,? (?:with|including|incl|counting|plus)?(?: the| my)? ?(?:sales?|sold shares|(?:shares|stock) (?:i )?sold|what i(?:'ve)? sold)(?: too| as well| included)?`), (m) => `how much have i made on ${m[1]} including the shares i sold`],
  [re(`(?:what(?:'?s| is) )?(?:my |the )?(?:total |whole |overall |full )?(?:gain|gains|profit|return|loss|result|made|p&l) (?:on|from|for) ${X},? (?:with|including|incl|counting|plus)(?: the| my| its)? (?:(?:sales?|sold shares) and dividends|dividends and (?:sales?|sold shares|what i sold|the shares i sold))`), (m) => `how much have i made on ${m[1]} including the shares i sold and its dividends`],
  [re(`${X} (?:total )?(?:gain|gains|profit|return|loss|result|p&l),? (?:with|including|incl|counting|plus)(?: the| my| its)? (?:(?:sales?|sold shares) and dividends|dividends and (?:sales?|sold shares|what i sold))`), (m) => `how much have i made on ${m[1]} including the shares i sold and its dividends`],
  [re(`how much (?:did|have|do) i (?:make|made|earn|earned|lose|lost|gain|gained) (?:on|from|with) ${X},? (?:with|including|incl|counting|plus)(?: the| my| its)? (?:(?:sales?|sold shares|what i sold) and dividends|dividends and (?:sales?|sold shares|what i sold))`), (m) => `how much have i made on ${m[1]} including the shares i sold and its dividends`],
  [re(`(?:what(?:'?s| is) )?(?:my |the )?(?:total |whole |overall |grand total of |all )?(?:my )?(?:gains?|profits?|returns?|everything(?: (?:i|i've|i have) (?:made|earned))?)(?: (?:i|i've) made)?,? ?(?:with|including|incl|counting|plus)? ?(?:sales,? (?:and )?dividends(?:,? and interest)?|dividends,? (?:and )?sales(?:,? and interest)?|sales,? interest,? and dividends|dividends,? interest,? and sales)`), () => 'how much have i made in total with sales dividends and interest'],
  [re(`${LEAD}(?:total )?(?:reali[sz]ed (?:and|plus|\\+|&) unreali[sz]ed|unreali[sz]ed (?:and|plus|\\+|&) reali[sz]ed)(?: gains?| profits?| p&l| return)?(?: together| combined| in total)?`), () => 'how much have i made in total with sales dividends and interest'],
  [re("(?:what |how much )?(?:percent|%|percentage|share|part|portion|fraction|much)?(?: ?of)? ?(?:my |the )?(?:total )?(?:gains?|returns?|profits?) (?:is|are|was|comes? from|came from|from|is from)(?: just| only)? (?:the |my )?dividends"), () => 'what percent of my gain is from dividends'],
  [re(`(?:which (?:is|was|did) better,? |who(?:'s| is) ahead,? )?${X} (?:or|vs\\.?|versus) ${X},? (?:with|including|incl|counting|plus)(?: the)? dividends(?: included| counted)?`), (m) => `which made me more with dividends included ${m[1]} or ${m[2]}`],
  [re(`(?:my )?total returns?,? (?:of |on |for )?${X} (?:or|vs\\.?|versus|and) ${X}`), (m) => `which made me more with dividends included ${m[1]} or ${m[2]}`],
  [re(`did ${X} or ${X} (?:make|earn|made)(?: me)? (?:more|the most)(?: money)?,? (?:with|including|incl|counting|plus)(?: the)? dividends`), (m) => `which made me more with dividends included ${m[1]} or ${m[2]}`],

  // ---- Sales ----
  [re(`${LEAD}(best|worst|most profitable|least profitable) (?:sale|sell|exit)${LONG}${WHEN}`), (m) => `which of my sales did ${/best|most/i.test(m[1]) ? 'best' : 'worst'}${time(m[2])}`],
  [re(`(?:which|what)(?: of my)? (?:sale|sales|sell) (?:made|earned|gained|brought|lost|cost|did|was|went)(?: me)? (?:the )?(most|best|least|worst)(?: money| profit)?${WHEN}`), (m, s) => `which of my sales did ${/\b(?:lost|cost|least|worst)\b/i.test(s) ? 'worst' : 'best'}${time(m[2])}`],

  // ---- Another past ----
  [re(`(?:what (?:would i have |if )|how much would i have |would i have more |where would i be )?(?:if )?i(?:'d| had| would have)?(?: just| only| simply)? ?(?:put|bought|gone|went|invested|held|owned)(?: just| only)? (?:(?:everything|all my money|my (?:whole|entire) (?:account|portfolio)|all in)(?: all)? ?(?:into|in|on|with)?|only|just) ${X}(?: instead| only)?`), (m) => `how much would i have if my whole account had been in ${m[1]}`],
  [re(`(?:what )?if i(?:'d| had) (?:only|just) (?:bought|held|owned|had) ${X}`), (m) => `how much would i have if my whole account had been in ${m[1]}`],
  [re(`(?:everything|all (?:of )?(?:my |the )?money|my (?:whole |entire )?(?:account|portfolio|money))(?: all)? (?:in|into) ${X}(?: instead| back then)`), (m) => `how much would i have if my whole account had been in ${m[1]}`],
  [re(`(?:what )?(?:if )?(?:all |every |each )?(?:of )?(?:my )?(?:deposits?|contributions?)(?: had| would have)?(?: all)? ?(?:gone|went|been|bought|put)? ?(?:into|in|towards|to)? ?${X}(?: instead)?`), (m, s) => (/^\W*(?:what )?if\b|\binstead\b/i.test(s) ? `how much would my deposits be worth if they had all gone into ${m[1]}` : null)],
  [re(`(?:what |how much would i have |would i be better off )?(?:if )?i(?:'d| had)(?: just)? (?:bought|held|owned|picked|chosen|put my money in) ${X} ${SAME} ${X}`), (m) => `how much would i have if i had held ${m[1]} instead of ${m[2]}`],
  [re(`(?:what if )?${X} instead of ${X}`), (m) => `how much would i have if i had held ${m[1]} instead of ${m[2]}`],

  // ---- Then ----
  [re(`${X}(?:'s)? (?:weight|allocation|share|percent(?:age)?|percent of (?:my )?(?:account|portfolio)|% of (?:my )?(?:account|portfolio))(?: in (?:my )?(?:account|portfolio))? ${AGO}`), (m) => `what percent of my account was ${m[1].replace(/'s$/, '')} ${day(m[2])}`],
  [re(`(?:what |how many )?(?:percent|percentage|%|share|part)(?: of (?:my |the )?(?:account|portfolio))? (?:was|did i have in) (?:in )?${X} ${AGO}`), (m) => `what percent of my account was ${m[1]} ${day(m[2])}`],
  [re(`how (?:much|big a part) of (?:my |the )?(?:account|portfolio|money) was (?:in )?${X} ${AGO}`), (m) => `what percent of my account was ${m[1]} ${day(m[2])}`],
  [re(`${LEAD}(?:biggest|largest|top|number one) (?:holding|stock|position|investment) ${AGO}`), (m) => `what was my biggest holding ${day(m[1])}`],
  [re(`${LEAD}(?:${N} (?:biggest|largest|top)|(?:top|biggest|largest) ${N}) (?:holdings|stocks|positions|investments) ${AGO}`), (m) => `what were my ${m[1] ?? m[2]} biggest holdings ${day(m[3])}`],
  [re(`(?:when(?: did| was)?|what day(?: did)?|on (?:what|which) day(?: did)?|(?:the )?first (?:day|time|date)) ?(?:my |the )?(?:account|portfolio|balance|i)? ?(?:first )?(?:be |was |went |go |got |get |to )?(?:over|above|past|pass|cross|crossed|passed|reach|reached|hit|exceed|top|topped|break|broke) ${USD}(?: for the first time| first)?`), (m) => `when did my account first go over ${m[1]}`],
  [re(`(?:which |what |are any |is any(?:thing)? |any(?:thing)? |do i have any(?:thing)? )?(?:of )?(?:my |of my )?(${THING})?${HOLD} ?(?:that are |are |is |sitting |trading )?at (?:its |their |an? |the )?(?:all[- ]time |record |new )?(?:highs?|highest(?: price)?|peaks?|top)(?: ever| right now| now| today)?`), (m, s) => (m[1] || /\bany/i.test(s) ? 'which holdings are at their highest price' : null)],

  // ---- One by one ----
  [re(`${LEAD}(?:(daily|weekly|monthly)|(?:day|week|month) by (day|week|month)) (?:gains|losses|gains? (?:and|&|or) loss(?:es)?|profits|returns|results|p&l|performance)${WHEN}`), (m) => (/daily/i.test(m[1] ?? '') && !m[3]?.trim() && /p&l|performance/i.test(m[0]) ? null : `how much did my account make each ${{ daily: 'day', weekly: 'week', monthly: 'month' }[m[1]?.toLowerCase()] ?? m[2]}${time(m[3])}`)],
  [re(`${LEAD}(?:gains?|losses|loss|profits?|returns?|results?|p&l|change|performance) (?:for )?(?:(?:each|every|by) (day|week|month)|per (month))${WHEN}`), (m) => `how much did my account make each ${m[1] ?? m[2]}${time(m[3])}`],
  [re(`how (?:much|did) (?:did |have |has )?(?:i|we|my (?:account|portfolio)) (?:make|made|gain|gained|earn|lose|lost|do|done|change)(?: in| on)? (?:each|every) (day|week|month)${WHEN}`), (m, s) => (/\bearn/i.test(s) ? null : `how much did my account make each ${m[1]}${time(m[2])}`)],
  [re(`${LEAD}(best|worst|strongest|weakest) (month|quarter)${LONG}${WHEN}`), (m) => `which ${m[2]} was my ${/best|strong/i.test(m[1]) ? 'best' : 'worst'}${time(m[3])}`],
  [re(`(?:which|what|in which|in what) (month|quarter) did i (make|gain|lose) the most(?: money)?${WHEN}`), (m) => `which ${m[1]} was my ${/lose/i.test(m[2]) ? 'worst' : 'best'}${time(m[3])}`],
  [re(`(?:which|what) (month|quarter) (?:was|went) (?:the|my) (best|worst)${WHEN}`), (m) => `which ${m[1]} was my ${m[2]}${time(m[3])}`],

  // ---- How they move, how long, how often ----
  [re(`${LEAD}(most|least) (volatile|stable|steady|calm|jumpy|bumpy|risky by movement) ${THING}${HOLD}`), (m) => `which holding moves the ${(/most/i.test(m[1])) === (/volatile|jumpy|bumpy|risky/i.test(m[2])) ? 'most' : 'least'} from day to day`],
  [re(`(?:which|what)(?: of my)? ?${THING}?${HOLD} (?:is|are)(?: the)? (most|least) (volatile|stable|steady|calm|jumpy|bumpy)`), (m) => `which holding moves the ${(/most/i.test(m[1])) === (/volatile|jumpy|bumpy/i.test(m[2])) ? 'most' : 'least'} from day to day`],
  [re(`${LEAD}(?:calmest|steadiest|jumpiest|bumpiest) ${THING}${HOLD}`), (m, s) => `which holding moves the ${/calm|stead/i.test(s) ? 'least' : 'most'} from day to day`],
  [re(`(?:which|what)(?: of my)? ?${THING}?${HOLD} (?:moves?|swings?|jumps?|fluctuates?|bounces?)(?: around)?(?: the)? (most|least)(?: (?:from )?day to day| each day| every day| a day)?`), (m) => `which holding moves the ${m[1]} from day to day`],
  [re(`${LEAD}(?:oldest|longest[- ]held) ${THING}${HOLD}`), () => 'which holding have i held the longest'],
  [re(`(?:which|what)(?: of my)? ?${THING}? (?:have i|did i|i have|i've|do i have) (?:held|had|owned|kept|hold|have|own|keep)(?: for)? (?:the )?longest`), () => 'which holding have i held the longest'],
  [re(`(?:which|what)? ?(?:of my )?${THING}? ?(?:did i|have i|i|i've|that i)? ?(?:only |just )?(?:bought|buy|purchased?)(?: only| just)? (?:once|one time|a single time)${WHEN}`), (m) => `which holdings did i buy only once${time(m[1])}`],
  [re(`(?:which|what)? ?(?:of my )?${THING}? ?(?:did i|have i|i|i've|that i)? ?(?:bought|buy|purchased?) (?:more than once|several times|multiple times|more than one time|repeatedly|again)${WHEN}`), (m) => `which holdings did i buy more than once${time(m[1])}`],
  [re(`(?:which|what)? ?(?:of my )?(?:${THING} )?(?:do i|did i|have i) (?:buy|bought)(?: the)? most (?:often|frequently|times)${WHEN}`), (m) => `which holding did i buy the most often${time(m[1])}`],
  [re(`${LEAD}most (?:often |frequently )?(?:bought|purchased) ${THING}${WHEN}`), (m) => `which holding did i buy the most often${time(m[1])}`],
  [re(`(?:the )?(?:number of|how many) ${X} (?:buys|purchases)${WHEN}`), (m) => `how many times did i buy ${m[1]}${time(m[2])}`],
  [re(`how often (?:did|have) i (?:buy|bought|purchased?) ${X}${WHEN}`), (m) => `how many times did i buy ${m[1]}${time(m[2])}`],

  // ---- Deposits ----
  [re(`(?:what|where) (?:did|has|have) (?:my |the )?(last|first|biggest) deposit (?:buy|bought|go|gone|gone to|go to|end up)`), (m) => `what did i do with my ${m[1]} deposit`],
  [re(`what (?:did|have) i (?:buy|bought|get|got) (?:with|from|for) (?:my |the )?(last|first|biggest) deposit`), (m) => `what did i do with my ${m[1]} deposit`],
  [re(`(?:what|where) (?:did|has|have) (?:my |the |that )?${USD} deposit (?:buy|bought|go|gone|gone to|go to|end up)`), (m) => `what did i do with my ${m[1]} deposit`],
  [re(`what (?:did|have) i (?:buy|bought|get|got) (?:with|from|for) (?:my |the |that )?${USD} deposit`), (m) => `what did i do with my ${m[1]} deposit`],
  [re(`(?:what(?:'?s| is)(?: still)? left|is (?:any(?:thing)?|some) ?(?:left)?|how much is left|what remains) (?:of|from) (?:my |the |that )?${USD} deposit(?: left)?`), (m) => `how much of my ${m[1]} deposit is left`],
  [re(`how much of (?:my |the |that )${USD}(?: deposit)? (?:is|do i have)(?: still)? (?:left|unspent)`), (m) => `how much of my ${m[1]} deposit is left`],
  [re(`(?:did|have) i (?:spend|spent|use|used|invest|invested) all(?: of)? (?:my |the )?(?:deposits|deposited money)(?: (?:on|in) (?:stocks|shares|buys|investments))?${WHEN}`), (m) => `how much of what i deposited${time(m[1])} did i spend on buys`],
  [re(`how much of (?:my |the )?deposits(?: (?:did i|have i|did|was|were|got|is|are))? (?:invest|invested|spend|spent|use|used)(?: on (?:stocks|buys|shares))?${WHEN}`), (m) => `how much of what i deposited${time(m[1])} did i spend on buys`],

  // ---- Dividends ----
  [re(`how (?:many|much) ${X} (?:for|until|before|so|till) (?:the |its |a |one )?dividends? (?:to )?buys? (?:a|one|another|a whole|a full|one more)(?: free)? share`), (m) => `how many shares of ${m[1]} do i need so its dividend buys another share`],
  [re(`${X} (?:shares )?needed (?:for|to get) (?:a|one)(?: free)? share (?:per|each|every|from (?:the|each)) dividend`), (m) => `how many shares of ${m[1]} do i need so its dividend buys another share`],
  [re(`(?:when|how long until|how many years until|in how many years) (?:will |do |does |have |has )?${X}(?:'s)? dividends? (?:will )?(?:pay back|paid back|repay|cover|return|equal|earn back) (?:my |the |its |what i )?(?:cost|money|investment|price|paid)`), (m) => `how many years until the ${m[1]} dividends pay back what i paid`],
  [re(`(?:the )?${X} (?:dividend )?(?:payback|pay back)(?: (?:time|period))?`), (m) => `how many years until the ${m[1]} dividends pay back what i paid`],
  [re(`(?:how many )?years (?:for|until|till|before) ${X} (?:to |has |have )?(?:pay|pays|paid) (?:for )?(?:itself|its cost|me back)(?: (?:back|off))?(?: (?:with|in|from) (?:its )?dividends)?`), (m) => `how many years until the ${m[1]} dividends pay back what i paid`],
  [re(`(?:how (?:much|many)(?: shares of)? |shares of )?${X}(?: do i need)? (?:for|to get|to make|to earn) ${USD} (?:a|per|each|every) year(?: (?:in|from|of) dividends)?`), (m) => `how much ${m[1]} do i need for ${m[2]} a year in dividends`],
  [re(`${LEAD}(?:holdings?|stocks?|positions?|etfs?|funds?|ones?)?(?: that| which| with)? ?(?:yielding|yields?|paying|pays?|(?:a |dividend )?yields? (?:of )?|with a yield)(?: a dividend(?: of)?)? ?(over|above|more than|under|below|less than) (\\d[\\d.]*) ?(?:%|percent)`), (m) => `which holdings yield ${/over|above|more/i.test(m[1]) ? 'more' : 'less'} than ${m[2]}%`],
  [re(`(?:which|what) (?:of my )?${THING}?${HOLD} ?(?:yields?|pays?|have a yield|has a yield)(?: a dividend(?: of)?)? (over|above|more than|under|below|less than) (\\d[\\d.]*) ?(?:%|percent)(?: in dividends)?`), (m) => `which holdings yield ${/over|above|more/i.test(m[1]) ? 'more' : 'less'} than ${m[2]}%`],

  // ---- Holdings that ... ----
  [re(`(?:which |what |list |show me )?(?:of )?(?:my )?(${THING})?${HOLD} ?(?:that )?(?:are |is |were )?(?:red|down|in the red|losing|falling|lower) today,? (?:but|and|yet|though)(?: are| is| still)? (?:up|green|ahead|in profit|positive|in the green)(?: (?:overall|in total|total|all[- ]time|since i bought(?: (?:it|them))?|for me))?`), (m) => `which ${many(m[1])} are down today but up since i bought`],
  [re(`(?:which |what |list |show me )?(?:of )?(?:my )?(${THING})?${HOLD} ?(?:that )?(?:are |is |were )?(?:up|green|ahead|in profit|positive|in the green) (?:overall|in total|total|all[- ]time|since i bought(?: (?:it|them))?),? (?:but|and|yet|though)(?: are| is)? (?:red|down|in the red|losing|falling|lower) today`), (m) => `which ${many(m[1])} are down today but up since i bought`],
  [re(`(?:which |what )?(?:of )?(?:my )?(?:winners|gainers|winning ${THING})(?: that| which)?(?: are| is)? (?:down|red|falling|losing|in the red) today`), () => 'which holdings are down today but up since i bought'],
  [re(`(?:which |what |list |show me )?(?:of )?(?:my )?(${THING})?${HOLD} ?(?:that )?(?:are |is |were )?(?:green|up|in the green|winning|rising|higher) today,? (?:but|and|yet|though)(?: are| is| still)? (?:down|red|behind|at a loss|negative|in the red)(?: (?:overall|in total|total|all[- ]time|since i bought(?: (?:it|them))?|for me))?`), (m) => `which ${many(m[1])} are up today but down since i bought`],
  [re(`(?:which |what |list |show me )?(?:of )?(?:my )?(${THING})?${HOLD} ?(?:that )?(?:are |is |were )?(?:down|red|behind|at a loss|negative|in the red) (?:overall|in total|total|all[- ]time|since i bought(?: (?:it|them))?),? (?:but|and|yet|though)(?: are| is)? (?:green|up|in the green|winning|rising|higher) today`), (m) => `which ${many(m[1])} are up today but down since i bought`],
  [re(`(?:which |what )?(?:of )?(?:my )?(?:losers|losing ${THING})(?: that| which)?(?: are| is)? (?:up|green|rising|gaining|in the green) today`), () => 'which holdings are up today but down since i bought'],
  [re(`(?:what(?:'?s| is) |how much (?:is|are) )?(?:the |my )?(?:total |sum |combined value |total value |value )?(?:of |in )?(?:all )?(?:my |the )?(?:holdings|positions|stocks) (?:worth )?(?:under|below|less than|smaller than) ${USD}(?: worth)?(?: together| in total| combined| added up)?`), (m, s) => (/\b(?:total|sum|combined|value|together|added up|how much)\b/i.test(s) ? `how much are my holdings that are worth less than ${m[1]} worth together` : null)],
  [re(`(?:what(?:'?s| is) |how much (?:is|are|do i have) )?(?:the |my )?(?:total |value |everything |all |holdings |the rest )*(?:of |in )?(?:everything |all |my |the |holdings |positions |stocks )*(?:worth )?(?:outside|but|except|after|beyond|without|excluding|below) (?:my |the )?(?:top|biggest|largest) ${N}(?: holdings| stocks| positions)?(?: worth)?(?: together)?`), (m, s) => (/\bafter\b/i.test(s) && !/\bhow much|everything|value|rest\b/i.test(s) ? null : `how much are my holdings that are outside my top ${m[1]} worth together`)],
  [re(`(?:what(?:'?s| is) |how much (?:is|are|do i have|money is) )?(?:the |my )?(?:total |value |worth |sum )?(?:of |in )?(?:my |the )?(?:non[- ]?dividend(?:[- ]paying)? (?:stocks|holdings|payers|positions|ones)|(?:stocks|holdings|positions|ones|things) (?:that (?:pay|have|don'?t pay|do not pay)|with|without|paying)(?: no| any| a)? dividends?)(?: worth)?`), (m, s) => (/\b(?:no|non|don'?t|do not|without)\b|\bnon-?dividend/i.test(s) && /\b(?:total|value|worth|sum|how much)\b/i.test(s) ? 'how much are my holdings that pay no dividend worth together' : null)],
  [re(`(?:what |how much )?(?:percent|percentage|%|part|share|much)(?: of)? ?(?:my |the )?(?:account|portfolio|money|holdings)? ?(?:is )?(?:in |that )?(?:non[- ]?dividend(?:[- ]paying)? (?:stocks|holdings|payers)|(?:(?:stocks|holdings|things) (?:that )?)?(?:pays?|with|earns?|paying) no dividends?)`), (m, s) => (/\b(?:percent|percentage|part|share)\b|%/i.test(s) ? 'what percent of my account are my holdings that pay no dividend' : null)],
  [re(`${LEAD}(?:(?:a |full )?table (?:of|with) (?:all )?(?:my |the )?(?:holdings|positions|stocks|portfolio)|(?:my )?(?:holdings|positions|portfolio) (?:table|as a table|in a table))`), () => 'show the shares average cost price and value of each holding'],
  [re(`${LEAD}(?:shares|quantity),? (?:and )?(?:(?:average |avg )?cost),? (?:and )?price,? (?:and )?(?:value|worth) (?:of|for|by|per) (?:each|every|all|all my|my) (?:holdings?|stocks?|positions?|ticker)`), () => 'show the shares average cost price and value of each holding'],
  [re("(?:list |show(?: me)? )?(?:all )?(?:my |the )?(?:holdings|positions|stocks) with (?:their |the )?(?:shares,? )?(?:average |avg )?costs?,? (?:price,? )?(?:and |& )?(?:(?:current )?value|worth|price)"), () => 'show the shares average cost price and value of each holding'],
  [re(`(?:which|what)(?: of my)? (?:holding|stock|one)?${HOLD} ?(?:has|costs?)? ?(?:the )?(most|least|highest|lowest)(?: share price| price per share| per share| a share| for one share)`), (m) => `which of my holdings has the ${/most|high/i.test(m[1]) ? 'highest' : 'lowest'} share price`],
  [re(`${LEAD}(highest|lowest|biggest|smallest) (?:share price|price per share|price of a share)(?: i (?:own|have|hold)| of (?:my|all) .*)?`), (m) => `which of my holdings has the ${/high|big/i.test(m[1]) ? 'highest' : 'lowest'} share price`],
  [re('(?:my |the )?bonds?(?: funds?| etfs?| holdings| allocation)?'), () => 'do i own any bonds'],
  [re('(?:when )?(?:was (?:this|it|that|the data|my data|my account) )?(?:last |latest )(?:updated?|read|refreshed|synced|sync|refresh)(?: when)?'), () => 'when were my numbers updated'],
  [re('when (?:were|was) (?:my |the |these )?(?:numbers?|data|account(?: value| data)?|balance|figures) last (?:read|updated|refreshed|synced)'), () => 'when were my numbers updated'],

  // ---- Said another way ----
  [re(`(?:which |what |list |show me )?(?:of )?(?:my )?${THING}${HOLD} ?(?:that )?(?:are |is |trading )?(?:under ?water|below (?:my |their |the )?(?:cost|purchase price|buy price|average(?: cost)?|what i paid(?: for (?:it|them))?))`), (m, s) => `which ${many(s.match(/etf|funds?/i)?.[0] ? 'etf' : '')} are down`],
  [re(`(?:the )?(?:biggest )?dip${WHEN}`), (m) => (m[1].trim() ? `what was my biggest drawdown${m[1]}` : null)],
  [re(`(?:what |how much )?do i pay for (voo|vti|spy|qqqm|qqq|schd|ivv|vym|vxus|[a-z]{3,4}) (?:a year|each year|yearly|in fees)`), (m) => `how much does ${m[1]} cost me a year`],
  [re('how (?:did|do) (?:we|i|it|my account) close(?: today)?'), () => 'how much am i up or down today'],
  [re(`how much (?:am i|do i|are we) (?:putting|put|adding|add) in(?: now| these days)?(?: on average)?(?: (?:a|per|each) month)?`), () => 'how much do i deposit a month on average'],
  [re(`how much (?:have i|did i|i|i've) (?:put in|put|added|add|invested)(?: in)?(?: in)? total(?: (?:since|from) i (?:opened|started|began).*)?`), () => 'how much did i deposit in total'],
  [re(`(?:how much (?:is|was) )?(?:the )?total (?:dividends )?(?:received|paid|got|money) (?:from|by) ${X}(?: in dividends)? (?:in|for|by|per) (?:each |every )?month`), (m) => `show my dividends from ${m[1]} by month`],
  [re(`(?:is|does|will|did) ${X} (?:giving|give|gives|pay|paying) me (?:any |some )?(?:money|dividends?|something)${WHEN}`), (m) => `how much did ${m[1]} pay me in dividends${time(m[2])}`],
  [re(`(?:.*[.!?,] )?total value,? (?:tell me|please|of it all)`), () => 'how much is my account worth'],

  // ---- The best day by value, and gains one by one ----
  [re(`${LEAD}(highest|lowest|top) day(?: (?:for|of) my (?:account|portfolio|balance))?((?: (?:of|in|this|last) (?:the |this |last )?(?:month|week|year|quarter))?)${LONG}`), (m) => `what was the ${/low/i.test(m[1]) ? 'lowest' : 'highest'} value of my account${m[2] ? ` ${m[2].trim().replace(/^(?:of|in) (?:the )?(?!this|last)/, 'this ').replace(/^(?:of|in) /, '')}` : ''}`],
  [re(`(?:which|what) day(?: (?:of|in) (?:the|this) (month|week|year)| this (month|week|year))? (?:was|is) (?:the |my )?(highest|lowest)`), (m) => `what was the ${m[3]} value of my account${m[1] ?? m[2] ? ` this ${m[1] ?? m[2]}` : ''}`],
  [re(`(?:the )?(?:gain|profit|return|p&l|performance|change|result)s? (?:on|of|for) everything(?: i own)?,? one by one${WHEN}`), (m) => (m[1].trim() ? `how much did each holding change ${m[1].trim()}` : 'how much have i made on each holding')],
];
