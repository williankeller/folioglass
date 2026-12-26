// Ask's sentences about something to suppose or to solve, read as a whole:
// "if I sell half my NVDA and put it in VOO what's my average", "nvda 5% below
// its price", "split 1000 between VOO and SCHD". calculator.js asks here when
// its other calculations can't account for every word.
//
// Two steps. say() writes the question in a small language of its own: @NVDA is
// a holding, $500 dollars, #5 shares, %20 a percent, ~10 a number that says
// neither, UP/DN a move, TO a price, BUY/SELL/ADD/TAKE what is done. Then either
// one of SOLVE's forms matches all of it, or play() reads what happens from left
// to right on a copy of the account. A word neither knows means no answer.
// Pure functions; see calculator.js.

import { r2, money, signed, pct, spct, qty, joinAnd, usd, per, num, costOf, needAllReturns, needHome, Decline } from './calc-kit.js';
import { KIND, account, needCash, heldOne, heldPriced, priced, costMaybe, groupWord, each1, asRead } from './calc-whatif.js';

// ---- The small language ---------------------------------------------------------------

const MARK = { usd: '$', shares: '#', pct: '%', plain: '~', x: '*' };
const V = '([\\d.]+)';
const WHO = '(?:@\\S+(?:,? (?:and |plus )?(?:my )?@\\S+)*|&\\S+|MARKET|EVERYTHING|ACCOUNT|PORTFOLIO)';
const PAID = '(?:what (?:i|we) (?:paid|bought (?:it|them) (?:for|at)|bought at|got (?:it|them) (?:for|at))(?: for (?:it|them))?|(?:my|its|the) (?:own )?(?:average|avg)(?: (?:cost|price|buy price|purchase price|cost basis|paid))?|(?:my|its) (?:cost basis|cost|basis)|my (?:purchase|buy|entry|original) price|my entry|where i (?:bought|got in)(?: (?:it|in|at))?|break ?even|even)';
const UP = '(?:(?:goes|go|going|went|moves?|gets|is|are|were|was) (?:back )?(?:up|higher)|rises?|rising|rose|increases?|climbs?|jumps?|gains?|grows?|rally|rallies|appreciates?|pops?|recovers?|bounces?(?: back)?|(?:comes?|goes) back|rebounds?|surges?|soars?|moons?|returns?|growing|gaining|up)';
const DOWN = '(?:(?:goes|go|going|went|moves?|gets|is|are|were|was) (?:back )?(?:down|lower)|falls?|falling|fell|drops?|dropped|dropping|loses?|losing|crash(?:es)?|crashed|tanks?|declines?|decreases?|dips?|sinks?|plunges?|slides?|slips?|tumbles?|sheds?|corrects?|pulls? back|dumps?|nosedives?|craters?|down)';
const BY = '(?: (?:by|another|an extra|an additional|a|about|back|like|on|again))*';
const TOVERB = '(?:(?:(?:is|are) going|goes|go|going|went|gets?|got|climbs?|drops?|dropped|falls?|fell|rises?|rose|jumps?|crash(?:es)?|comes?|recovers?|returns?|moves?|trades?|trading|sinks?|dips?|runs?|flies|shoots|moons?|is|was|were|are|be|sits|sitting)(?: (?:back|down|up|all the way|ever|right))* (?:to|at)|(?:ever )?(?:hits?|reach(?:es)?|touch(?:es)?|crosses)|(?:(?:back|down|up) )?(?:to|at))';

const SAY = [
  // What people add without meaning anything by it.
  [/\b(?:please|pls|plz|thanks|thx|lol|lmao|haha|bro|bruh|dude|man|tho|though|just|basically|literally|hypothetically|theoretically|exactly|approximately|roughly|approx|really|actually|currently|right now|at the moment|as of now|now|today|today's|todays|hey|yo|ok|okay|hmm|well|real quick|simply|only|honestly|probably|total of|a total of|worst case(?: scenario)?|best case(?: scenario)?|which means|on earnings|on the news|the net effect on|net effect on|the effect on|the impact on|effect on|impact on|give or take)\b/g, ' '],
  [/\b(?:i think|i bet|i expect|i guess|i hope)(?= (?:that )?(?:my )?@)/g, 'if'], [/\b(how (?:much|many)\b[^,]*?) should i (?=(?:need to |have to )?(?:sell|buy|add|put|hold|have|own|invest|get)\b)/g, '$1 do i need to '], [/\bhad to\b/g, 'have to'],
  [/\bdoubled? my (?:money|investment|cash)\b/g, 'DOUBLEMONEY'], [/\btripled? my (?:money|investment|cash)\b/g, 'TRIPLEMONEY'],
  [/\bacross the board\b/g, 'across everything'], [/\b(?:every|each|every single|any) one of my (?=&)/g, 'my '],
  [/\b(?:what|how much)(?: money| cash)? (?:would|could|can|will|do) i get (?:for|out of|from) (?:all )?(?:of )?(?:my )?(?=@\S+ *$)/g, 'what do i get if i sell '],
  [/([$~]\d[\d.]*) (?:deposit|contribution)\b/g, 'deposit $1'], [/([$~]\d[\d.]*) withdrawal\b/g, 'withdraw $1'],
  [/\b(raise|need|get|for|sell|have) ([$~]\d[\d.]*) for (?:a|an|the|my|some)(?: new)? [a-z]+\b(?! (?:of|in)\b)/g, '$1 $2'],
  [/\b(?:swap|swapped|swapping|trade in|trade|traded|exchange|exchanged|switch|switched|convert|converted|turn|roll|rolled|move|moved|rotate|rotated|shift)(?= (?:(?:my|all|half|of|the|out|out of|[$~#%][\d.]+|shares) )*@\S+ (?:position |shares |stock |money |over )?(?:for|into|to|in)\b)/g, 'sell'],
  [/#1 each (?:of|in) (@\S+)(?:,? and|,) (@\S+)/g, '#1 of $1 and #1 of $2'], [/([#$~][\d.]+) each (?:of|in) (@\S+)(?:,? and|,) (@\S+)(?!,? (?:and )?@)/g, '$1 of $2 and $1 of $3'],
  [/\b(?:about|around|like|say)(?= [$~#%*]\d)/g, ' '],
  [/\bbuying power\b/g, 'cash'], [/([$~]\d[\d.]*) (?:refund|paycheck|inheritance|check|bill|payment|expense|purchase)\b/g, '$1'], [/\bwhat did (?:i|we) pay for (?:them|it|those|that)\b/g, 'paid'],
  [/ = /g, ' is '], [/\blet(?: us)? say\b/g, 'if'], [/\b(?:completely|entirely|someday|one day|a scenario|scenario|in there)\b/g, ' '], [/\b(?:run|set) me(?: back)?\b/g, 'cost'], [/\b(?:cover|swing) (?=[~#]\d)/g, 'buy '], [/\bfit in(?:to)? my cash\b/g, 'can i buy with my cash'], [/\b(?:turn|convert) (?=[$~]\d\S* (?:into|to) )/g, 'put '], [/\b(?:what|how much) (?:would|could|will|does) ((?:(?:half|all|[$~#%][\d.]+)(?: of)? )?(?:my )?@\S+) (?:bring in|get me|fetch|bring)\b/g, 'what do i get if i sell $1'], [/\bmax(?:ing|ed)? out my cash\b/g, 'put all my cash'], [/\b(?:a piece|apiece)\b/g, 'each'],
  [/\bhalf (?:a|~1) (?:percent|%)(?! of (?:my )?[a-z]+ is)/g, '%0.5'], [/(?<=^|\s)([1-9])\/(\d{1,2}) of\b/g, (_, a, b) => `%${Number(((a / b) * 100).toFixed(6))} of`],
  [/\bwhats\b/g, 'what'], [/\bwhat is\b/g, 'what'], [/\bwe\b/g, 'i'], [/\bour\b/g, 'my'], [/\bus\b/g, 'me'], [/\bcant\b/g, 'can not'],
  [/\b(?:wanna|want to|would like to|going to|gonna|decide to|decided to|were to|end up)(?= (?:have|buy|sell|get|take|put|add|invest|withdraw|own|keep|go|raise|split|cash|spend)\b)/g, ''],
  [/\b(?:if )?i (?:woke|wake) up and\b/g, 'if'], [/\b(?:i am |i'm |im )?trying to\b|\bmy goal is(?: to)?\b/g, ' '], [/\b(?:beats?|misses?|reports?|crushes|blows out|smashes)(?: on)? (?:earnings|estimates|expectations)(?: and)?\b/g, ' '],
  [/\bin dollars\b|\bdollar wise\b|\b(?:for|to) me(?= *$| (?:if|when)\b)/g, ' '],
  [/([$~]\d[\d.]*) for (?:a|an|the|my|some)(?: new)? [a-z]+(?: [a-z]+)?(?= *$| (?:what|how|do|which|i|MUCH)\b)/g, '$1'],
  [/([$~]\d[\d.]*) to (?:invest|spend|use|play with|work with|put in|put to work)\b/g, '$1'],
  [/\b(?:which|what) amount of\b/g, 'how much of'], [/\bhow many percent\b/g, 'how much percent'], [/\bsqueeze in\b|\bfit in\b|\bspring for\b/g, 'buy'], [/\bi want ((?:another )?[$~#]\d[\d.]*) more\b/g, 'i buy $1 more'],
  [/(?<!\b(?:my|the|of|spare|all|in|some|available|remaining|leftover) )\b(?:cash|cashed|cashing) in (?=(?:all |all of |half |some of )*(?:my )?[@&])/g, 'sell '],
  [/\breplaced? (@\S+) with (@\S+)/g, 'sell $1 into $2'], [/\b(?:move|moved|transfer|shift|take|pull|shifted) ((?:[$~#%][\d.]+|half|all)(?: shares| worth)?)(?: out)? (?:of|from)(?: my)? (@\S+)(?: (?:profits|gains|money))?/g, 'sell $1 of $2'], [/\b(?:rotate|rotating)\b/g, 'move'],
  [/\b(?:gets? |is )?bought out (?:at|for) /g, 'hits '], [/\b(?:have )?i(?: have)? doubled on (@\S+)/g, 'DOUBLEMONEY on $1'],
  [/\b(?:pull|take|spend) ([$~]\d[\d.]*)(?= (?:and )?(?:what|how|do|would)\b)/g, 'take $1 out'], [/^(\s*(?:if|what if|say|suppose)\b.*) did i (?=(?:lose|make|gain|get)\b)/, '$1 do i '],
  // ---- How much of it ----
  [/\b(?:a|one) (?:quarter|fourth)(?! of\b)(?= |$)(?!.*dividend)/g, '%25'], [/\b(?:a|one)?(?:~1)? ?third(?! (?:of|biggest|largest)\b)(?= |$)/g, '%33.333333'], [/(?:\btwo|~2) thirds(?! of\b)/g, '%66.666667'], [/\ba fifth\b/g, '%20'], [/\ba tenth\b/g, '%10'],
  [/\b(?:a|one) (?:quarter|fourth) of\b/g, '%25 of'], [/\b(?:a|one) third of\b/g, '%33.333333 of'], [/\b(?:two|~2) thirds of\b/g, '%66.666667 of'], [/\b(?:three|~3) (?:quarters|fourths) of\b/g, '%75 of'],
  [/\bhalf(?: of)? (?:my |the )?(?=@|account\b|portfolio\b|holdings\b|&)/g, '%50 of '],
  // ---- What is meant ----
  [/\b(?:everything|all my (?:stocks|holdings|positions|investments)|all (?:my )?(?:stocks and etfs|of my (?:stocks|holdings|positions|investments))|every (?:stock|holding|position)|(?:the |my )?whole thing|all of it all)(?: (?:i own|i have|i hold|i got|in (?:my|the) (?:account|portfolio)|in there))?\b/g, 'EVERYTHING'],
  [/\b(?:my |the )?(?:whole |entire |total )?(?:account|acct|robinhood|robinhood account|net worth|nest egg)(?: value| balance)?\b/g, 'ACCOUNT'],
  [/\b(?:my |the )?(?:whole |entire |total )?(?:portfolio|port|folio)(?: value| balance)?\b/g, 'PORTFOLIO'],
  [/\b(?:the |overall |whole |stock |broader |entire )*(?:market|s&p 500|s&p500|s&p|sp500|index)\b/g, 'MARKET'],
  [new RegExp(`(@\\S+) (?:position|holding|stake|bag) ${TOVERB} [$~]${V}`, 'g'), '$1 WORTH $2'], [new RegExp(`\\bmy (?:position|holding|stake|bag) (?:in|of) (@\\S+) ${TOVERB} [$~]${V}`, 'g'), '$1 WORTH $2'], [new RegExp(`(?<=\\b(?:if|when|once|say|suppose) (?:my )?)(@\\S+) (?:is|was|were|gets|becomes|ends up)(?: ever)? worth [$~]${V}`, 'g'), '$1 WORTH $2'],
  [/\bmy (?:position|positions|stake|shares|investment|money|holding|stock|bag|stack) (?:in|of) (?=@)/g, ''],
  [/(@\S+) (?:position|stake|holding|bag|stack|stock|stocks|investment)\b(?! (?:size|price))/g, '$1'],
  [/(@\S+) (?:stock |share |market |current )*price\b/g, '$1 PRICE'],
  [/\b(?:the |a |its |current |market |stock |share )*price (?:of|on|for) (?:a share of |one |a )?(@\S+)/g, '$1 PRICE'],
  [/\b(?:my|the|all my|all of my|all the|all of the|all) (?=@)/g, ' '],
  // ---- Moves ----
  [/\b(?:am |are )?i (?:up|make|gain|making) %([\d.]+)(?: (?:on|in|from))? (@\S+)(?<=\b(?:price|where|PRICE)\b.*)/g, 'PROFIT $1 $2'],
  [/\b(?:for me|so i|until i|till i|before i|for my (?:position|gain) )(?: to| can)?(?: be| am|'m)? (?:up|make|gain|at) %([\d.]+)(?: (?:on it|profit|gain|return))?/g, 'PROFIT $1'],
  [/%([\d.]+) (&\S+|@\S+|MARKET) (?:crash|drop|dip|fall|correction|decline|selloff)\b/g, '$2 down %$1'], [/%([\d.]+) (&\S+|@\S+|MARKET) (?:rally|jump|rise|pop|gain)\b/g, '$2 up %$1'],
  [/^\s*is (@\S+)(?: still)? (?:profitable|up|in profit|in the green|a gain|worth it) at /, '$1 am i still up at '], [/^\s*(@\S+) (am i still up) at ([$~][\d.]+)/, '$1 at $3 $2'],
  [/%([\d.]+) (?:profit|return|gain|gains|upside)(?: (?:on|in|for|from|out of)(?: my)?)? (@\S+)(?=.*\b(?:price|sell at|PRICE)\b)/g, 'PROFIT $1 $2'], [/(?<=\b(?:price|PRICE)\b.*)%([\d.]+) (?:profit|return|gain|gains) (?:on|in|for|from)(?: my)? (@\S+)/g, 'PROFIT $1 $2'],
  [/\b(?:i|to) double (?:down|up) on (?=@|it\b)/g, 'BUY SAME '],
  [/\bi (?:double|doubled) (?=@|my\b|it\b)(?:my )?/g, 'BUY SAME '], [/\bi (?:triple|tripled) (?=@|my\b|it\b)(?:my )?/g, 'BUY SAME TWICE '],
  [/\b(?:doubles|doubled|double|doubling)(?: in (?:value|price)| up| again)?\b(?! (?:the|down)\b)/g, 'UP 100'], [/\b(?:triples|tripled|triple|tripling)(?: in (?:value|price))?\b/g, 'UP 200'], [/\b(?:quadruples|quadrupled)\b/g, 'UP 300'],
  [/\b(?:(?:goes|go|went|does|do|gets|is|makes|hits|up) )?(?:a )?(?:\*([\d.]+)|(\d+)x)(?: from here)?(?=\s|$)/g, (_, a, b) => `UP ${(Number(a ?? b) - 1) * 100}`],
  [new RegExp(`\\b(?:halves|halved|(?:is|gets|got|was) (?:cut |chopped |sliced )?in half|cuts in half|${DOWN}${BY} (?:in |by )?half(?: (?:of )?(?:its|their) value)?)\\b`, 'g'), 'DN 50'],
  [/\b(?:goes|go|went|falls|drops|crashes)(?: down| all the way)? to (?:zero|[$~]0)(?![\d.])|\b(?:goes|went|go) (?:bankrupt|bust|under)|\b(?:is|becomes|gets) (?:worthless|wiped out)|\bgets wiped\b/g, 'DN 100'],
  [new RegExp(`(?<=^|\\s)(?:an? )?%${V} (?:drop|fall|decline|crash|dip|loss|correction|decrease|pullback|haircut|hit)(?: (?:in|for|on|to|across|of)(?: my)? (${WHO}))?`, 'g'), (_, v, w) => `${w ? `${w} ` : ''}DN ${v}`],
  [new RegExp(`(?<=^|\\s)(?:an? )?%${V} (?:rise|gain|jump|increase|rally|pop|bounce|recovery|return|bump)(?: (?:in|for|on|to|across|of)(?: my)? (${WHO}))?`, 'g'), (_, v, w) => `${w ? `${w} ` : ''}UP ${v}`],
  [/\b(?:if|when|once|and|with|in|of|a|an) %([\d.]+)(?= (?:drop|rise)\b)/g, '%$1'],
  [/(^|\s)(?:if|what if)? ?((?:down|up)) %([\d.]+) on (@\S+)/g, (_, a, d, v, w) => `${a}${w} ${d === 'up' ? 'UP' : 'DN'} ${v}`],
  [new RegExp(`\\b${DOWN}${BY} %${V}(?! of)`, 'g'), 'DN $1'], [new RegExp(`\\b(?:${UP}|do|does|makes?|earns?)${BY} %${V}(?! of)`, 'g'), 'UP $1'],
  [new RegExp(`\\b${DOWN} (?:by )?\\$${V}(?: a share| per share| each)?`, 'g'), 'LESS $1'], [new RegExp(`\\b${UP} (?:by )?\\$${V}(?: a share| per share| each)?`, 'g'), 'PLUS $1'],
  [/\b(UP|DN) ([\d.]+)((?:,| and| then| again)*) (?:another|a further|again|by another) %([\d.]+)/g, '$1 $2$3 then $1 $4'],
  [/\bat (?=(?:UP|DN) )/g, ''], [/\bTHISYEAR\b(?=.*NEXTYEAR)/g, ''], [/\b(UP|DN) ([\d.]+)((?:,| and| then)*) %([\d.]+) NEXTYEAR/g, '$1 $2 then $1 $4'], [/ NEXTYEAR\b/g, ''],
  // ---- Prices ----
  [new RegExp(`\\b(?:(?:goes|go|gets?|comes?|falls?|fell|drops?|dropped|went|returns?|returned|recovers?|rises?|climbs?|is|was|were|hits?|reach(?:es)?|got)(?: (?:all the way|back|down|up|again))*(?: (?:to|at))?|back (?:to|at)) ${PAID}(?=\\s|$)|\\b(?:breaks|broke) even\\b|\\b(?:gets|comes|goes|is|recovers) back(?= *$| (?:what|how|do|does|would|will|am)\\b)`, 'g'), 'BACK'],
  [new RegExp(`\\b${TOVERB} [$~]${V}(?: (?:a|per|each) (?:share|coin)| a share| a coin| each)?(?![\\d%])`, 'g'), 'TO $1'],
  // ---- What is done ----
  [/\b(?:cash out|cashing out|cashed out|sell out|get out|cash) of (?=@|my\b|&|EVERY)/g, 'SELL '], [/\b(?:cash|cashing|cashed) out (?:my )?(?=@|&|EVERY)/g, 'SELL '],
  [/\b(?:take|pull|withdraw|taking|pulling|withdrawing) %([\d.]+)(?: out)?(?: of| from)?(?: my)? ACCOUNT(?: out)?/g, 'TAKEPART $1'],
  [/\b(?:win|won|inherit|receive|come into) (?=[$~]\d)/g, 'ADD '], [/\bi get (?=\$\d[\d.]* (?:and|then)\b)/g, 'ADD '],
  [/\b(?:take|took|taking|pull|pulled|pulling|cash|cashed|move|moved|get|withdraw|withdrew) ([$~][\d.]+) (?:of (?:my )?(?:cash|money) )?out(?: of (?:my )?(?:ACCOUNT|PORTFOLIO|cash))?(?! of @)/g, 'TAKE $1'],
  [/\b(?:take out|took out|taking out|taken out|pull out|pulled out|pulling out|cash out|cashed out|cashing out|withdraw|withdrawing|withdrew|withdrawal of) (?:a )?(?=[$~])/g, 'TAKE '],
  [/\b(?:deposit|deposited|depositing|contribute|contributed|contributing|transfer in|transferred in|put in|putting in|add in) (?:an extra |another |a )?(?=[$~]\d)/g, 'ADD '],
  [/\b(?:add|adding|added|put|putting) (?:an extra |another )?([$~][\d.]+)(?: more| in cash| of cash| cash| extra)*(?: (?:to|in|into|of|as) (?:my )?(?:ACCOUNT|PORTFOLIO|cash|it as cash))/g, 'ADD $1'],
  [/\b(?:add|adding|added) (?:an extra |another )?([$~][\d.]+)(?: more| extra)? (?:in |of )?cash(?! (?:in|into|to|on) @)/g, 'ADD $1'],
  [/\b(?:sell|sells|selling|sold|dump|dumping|dumped|unload|unloading|liquidate|liquidating|offload|trim|trimming|ditch|get rid of|getting rid of|let go of|sell off|selling off)\b/g, 'SELL'],
  [/\b(?:average|averaging|averaged|avg) down(?: on)?\b/g, 'BUY'],
  [/\b(?:buy|buys|bought|buying|purchase|purchased|purchasing|add|adding|added|pick up|picked up|picking up|grab|grabbed|acquire|scoop up|load up on|buy back)\b/g, 'BUY'],
  [/\b(?:put|putting|invest|investing|invested|throw|threw|throwing|stick|toss|sink|drop|dump|spend|spent|spending|move|roll|use|using)(?= (?:(?:a|another|an extra|up|in|my|the|all|half|rest|of|remaining|leftover|spare|available|whole|entire|\w+ my) )*(?:[$~#%]\d|it\b|that\b|them\b|everything\b|EVERYTHING|cash\b|money\b|proceeds\b|rest\b))/g, 'PUT'],
  [/\b(?:get|got|grab)(?= (?:another |an extra )?[~#]\d)/g, 'BUY'],
  [/\b(BUY|PUT|SELL)(?: (?:a|another|one more|one|1)) (?=@)/g, '$1 #1 '],
  [/\bSELL (@\S+) by (?:%([\d.]+)|half)/g, (_, w, v) => `SELL %${v ?? 50} of ${w}`],
  [new RegExp(`\\bstop(?: loss)?(?: order)? TO ${V}(?: (?:on|for))(?: my)? (@\\S+)`, 'g'), '$2 TO $1'], [new RegExp(`\\b(?:my )?stop(?: loss)?(?: order)? (?:on|for) (@\\S+)(?: (?:hits|triggers|goes off|gets hit|fills))? TO ${V}`, 'g'), '$1 TO $2'], [new RegExp(`(@\\S+) (?:hits|triggers) my stop(?: loss)? TO ${V}`, 'g'), '$1 TO $2'],
  [/\b(?:PUT|move|moved|convert|turn|switch) EVERYTHING (?:to|into|in) (?=@)/g, 'SELL EVERYTHING into '],
  // ---- How many ----
  [/\bhow (?:many|much)( more| extra| additional)? (?:whole |full |total )?(?:shares|coins|units|stock)(?: (?:of|in|to|for))? (@\S+)/g, 'MANY$1 $2'],
  [/\bhow many( more| extra| additional)? (?:of )?(@\S+)(?: shares| coins| units)?/g, 'MANY$1 $2'],
  [/\bhow much( more| extra| additional)? (?:of )?(@\S+)(?: shares| coins)?(?! PRICE)/g, 'MUCH$1 $2'],
  [/\bhow many( more| extra| additional)?(?: whole)? (?:shares|coins|units)\b/g, 'MANY$1'],
  [/\bhow much( more| extra| additional)?(?: money| cash| dollars| in dollars)?\b/g, 'MUCH$1'],
  [/\bhow many (?:dollars|bucks)\b/g, 'MUCH'],
  [/ (?:shares|coins|units) of (?=@)/g, ' '],
  [/(@\S+) (?:shares|coins|units)\b/g, '$1'],
  [new RegExp(`(?<!(?:MANY|MUCH)(?: more)? )((?:@\\S+|\\bit)(?: ever| PRICE)?) (?:is|was|were) [$~]${V}(?= |$)`, 'g'), '$1 TO $2'],
];

/** The question in the small language, or null when a holding in it could be two. */
function say(tokens) {
  const out = [];
  for (const t of tokens) {
    if (t.tag === 'SYM') { if (t.also?.length) return null; out.push(`@${t.symbol}`); }
    else if (t.tag === 'GROUP') { const last = out.at(-1); if (/^(stock|stocks|etf|fund|crypto|equity)$/.test(t.low) && last?.startsWith('@') && !tokens[tokens.indexOf(t) - 1].stop) out.push('stock'); else out.push(`&${t.group}`); }
    else if (t.tag === 'NUM' && t.num) { if (t.num.v < 0 || (t.sign === '-' && t.num.unit !== 'pct')) return null; if (t.sign && t.num.unit === 'pct') out.push(t.sign === '-' ? 'down' : 'up'); out.push(`${MARK[t.num.unit]}${Number(t.num.v.toFixed(6))}`); }
    else if (t.tag === 'TIME' && /^(?:this|next) year$/.test(t.time.label) && tokens.some((x) => x.tag === 'TIME' && x.time.label === 'next year')) out.push(t.time.label === 'next year' ? 'NEXTYEAR' : 'THISYEAR');
    else if (t.tag === 'TIME' && out.at(-1) === 'by' && /\bneed\b/.test(out.join(' '))) out.pop();
    else if (t.tag === 'TIME') { if (!t.time.today) return null; }
    else out.push(t.low);
  }
  let s = ` ${out.join(' ')} `.replace(/\s+/g, ' ');
  for (const [re, to] of SAY) s = s.replace(re, to).replace(/\s+/g, ' ');
  return s.trim();
}

// ---- Sums that say neither dollars nor shares ----------------------------------------------

/**
 * What an amount of a holding is, as { shares, dollars, note }. A plain number is
 * shares unless the verb takes money ("put 500 in"), or that many shares would
 * cost far more than there is: then only dollars make sense.
 */
function amountOf(mark, v, price, symbol, { verb = 'BUY', book, held = null, strict = false }) {
  if (!(v > 0)) throw new Decline('unclear', 'Give me an amount above zero.');
  if (mark === '$') return { dollars: v, shares: v / price };
  if (mark === '#') return { shares: v, dollars: v * price };
  const { value, cash } = account(book);
  const asked = () => new Decline('unclear', `Is that ${money(v)} or ${qty(v)} ${symbol}?`);
  if (verb === 'PUT') return { dollars: v, shares: v / price };
  if (verb === 'SELL') { if (v <= held) { if (v >= 100 && v % 50 === 0 && v < held * price * 0.5 && v / held > 0.95) throw asked(); return { shares: v, dollars: v * price }; } return { dollars: v, shares: v / price, note: `I read ${qty(v)} as dollars: you have ${qty(held)} ${symbol}.` }; }
  const cost = v * price;
  if (strict && verb === 'BUY' && v >= 100 && cost > Math.min(value, Math.max(cash ?? 0, value * 0.25))) { if (cost > 4 * value && v <= value) return { dollars: v, shares: v / price, note: `I read ${qty(v)} as dollars: that many ${symbol} would cost ${money(cost)}.` }; throw asked(); }
  // "Add 1000 to VOO" at $612 a share is dollars; "add 10 to VOO" could be either.
  if (v >= 50 && cost > Math.max(value * 0.25, 5 * (cash ?? 0)) && v <= value) return { dollars: v, shares: v / price, note: `I read ${qty(v)} as dollars: that many shares of ${symbol} would cost ${money(cost)}.` };
  if (verb === 'ADDTO' || (v >= 100 && cost > value)) throw asked();
  return { shares: v, dollars: cost };
}

// ---- Playing it out ----------------------------------------------------------------------

/** A copy of the account that things can happen to. */
function world(book) {
  const a = needHome(book);
  const { value, cash } = account(book);
  const pos = new Map();
  for (const p of a.positions) { const o = heldOne(book, p.symbol); const r = costMaybe(book, p.symbol); pos.set(p.symbol, { symbol: p.symbol, kind: o.kind, q: p.quantity, price: p.price, was: p.price, q0: p.quantity, v0: r2(p.value), avg: r?.averageCost ?? null, avg0: r?.averageCost ?? null }); }
  const held = a.positions.reduce((n, p) => n + p.value, 0);
  return { pos, cash: cash ?? 0, cash0: cash, other: value - held - (cash ?? 0), total0: value, scale: 1, fresh: 0, gone: 0, realized: 0, got: 0 };
}
const valueOf = (p) => p.q * p.price;
const totalOf = (w) => (([...w.pos.values()].reduce((n, p) => n + valueOf(p), 0)) + w.cash + w.other);

/** The holdings a WHO names. */
function who(text, w, book) {
  if (text === 'EVERYTHING' || text === 'PORTFOLIO') return { list: [...w.pos.values()], label: 'everything you hold' };
  if (text === 'ACCOUNT') return { list: [...w.pos.values()], label: 'your whole account', cash: true };
  if (text === 'MARKET') return { list: [...w.pos.values()].filter((p) => p.kind !== 'crypto'), label: 'every stock and ETF you hold', market: true };
  if (text[0] === '&') { const g = text.slice(1); const list = [...w.pos.values()].filter((p) => p.kind === KIND[g]); if (!list.length) throw new Decline('not-in-data', `You don’t hold any ${groupWord(g)}.`); return { list, label: `your ${groupWord(g, 'individual')}` }; }
  const syms = [...new Set([...text.matchAll(/@(\S+?)(?=,|\s|$)/g)].map((m) => m[1]))];
  const none = syms.filter((x) => !w.pos.has(x));
  if (none.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(none)}, so I don’t have ${none.length > 1 ? 'their prices' : 'its price'}.`);
  return { list: syms.map((x) => priced({ ...heldOne(book, x) }) && w.pos.get(x)), label: joinAnd(syms) };
}

const MORE = '(?: (?:more|extra|additional|new|worth|shares|coins|units|of|in|into|to|on|at|toward|towards|my|the|onto))*';
const IT = '(?:it|that|them|this|they|those|all of it|all of that|the money|the cash|that money|the proceeds|the rest|everything|EVERYTHING|it all|all)';
/** What can happen, tried at the start of what is left to read. */
const EVENTS = [
  ['move', new RegExp(`^(?:(${WHO}|it|they|that|those) )?(?:both )?(?:also |then |will |would |all |each )*(UP|DN) ${V}(?: ((?:in all|total|from here|again|from there))(?= |$))?(?: (?:(twice)|(?:~(\\d+)|(\\d+)) (?:times|years|months|days|weeks) in a row))?(?: (?:in|for|on)(?: my)? (${WHO}))?`)],
  ['by', new RegExp(`^(@\\S+|it) (LESS|PLUS) ${V}`)],
  ['worth', new RegExp(`^(@\\S+|it) WORTH ${V}`)],
  ['price', new RegExp(`^(?:(@\\S+|it|that) )?(?:PRICE )?(?:ever |then |also |will |would )*TO ${V}`)],
  ['back', new RegExp(`^(?:(${WHO}|it|they) )?(?:PRICE )?(?:ever |then |also |all )*BACK`)],
  ['bare', new RegExp(`^(@\\S+) ~${V}(?= (?:what|MUCH|how|do|would|my|for|profit|gain|am|p/l|pl|pnl)\\b)`)],
  ['same', /^(?:i )?BUY SAME (?:TWICE )?(@\S+|it)(?: (?:position|shares|holding))?/],
  ['buyAll', /^(?:i |me )?(?:go |going |goes |went )?(?:BUY |PUT )?(?:(all|half|the rest|rest|%[\d.]+)(?: of)? )?(?:my |the )?(?:remaining |available |spare |whole |leftover |entire )?(?:cash|buying power)(?: balance)? (?:in|into|on|to|for|to BUY)(?: more)? (@\S+)/],
  ['buyAll', /^(?:i |me )?(?:go |going |goes |went )?(all) in(?: on| into)? (@\S+)(?: with (?:all )?(?:my |the )?cash)?/],
  ['buyAll', /^(?:i )?BUY (?:more )?(@\S+) (?:with|using) (all |half |half of |all of |%[\d.]+ of )?(?:my |the )?(?:cash|buying power)/],
  ['buy', new RegExp(`^(?:i |me )?(BUY|PUT)(?: (?:in|up|a|another|an extra|to|on))* ([$~#])${V}${MORE} (@\\S+)(?: TO ${V})?`)],
  ['buy2', new RegExp(`^(?:i )?(?:BUY|PUT)(?: (?:more|to|on|in|into))* (@\\S+)(?: (?:with|by|for|using))? ([$~#])${V}(?: more| shares)*(?: TO ${V})?`)],
  ['buy2', new RegExp(`^(@\\S+) BUY ([$~#])${V}(?: more| shares)*(?: TO ${V})?`)],
  ['buy0', new RegExp(`^(?:i )?(BUY) ([$~#])${V}(?: (?:more|shares|extra|of it|of them|to it|worth))*(?: TO ${V})?`)],
  ['buy0', new RegExp(`^(?:after|with|plus) (?:another )?()(#)${V}(?: (?:more|extra))*(?: TO ${V})?`)],
  ['sellAll', new RegExp(`^(?:i )?SELL (?:all )?(EVERYTHING|(?:${WHO})|it all|it|them all|them|all of it|all)(?: TO ${V})?`)],
  ['sell', new RegExp(`^(?:i )?SELL ([$~#%])${V}(?: (?:shares|coins|units|worth|dollars|of|my|the|more|from))* (@\\S+|&\\S+|EVERYTHING|it|them|that)(?: TO ${V})?`)],
  ['sell0', new RegExp(`^(?:i )?SELL (?:([$~#%])${V}|(half))(?: (?:shares|coins|units|of it|of them|of that|of my shares|of my position|worth))*(?: TO ${V})?`)],
  ['splitInto', new RegExp(`^(?:(?:and|then) )*(?:i )?(?:split|divide|spread|PUT)(?: ${IT})?(?: (?:up|evenly|equally|half and half))* (?:between|across|among|into|in|evenly between) (@\\S+(?:,? (?:and )?@\\S+)+)(?: (?:evenly|equally))?`)],
  ['again', new RegExp(`^(?:(?:and|then) )*(?:i )?BUY (?:(@\\S+|it|them|that|in|all of it|more) )?(?:back |again |in )*TO ${V}`)],
  ['shareSplit', new RegExp(`^(@\\S+|it) (?:splits?|does|has|did) (?:a |its shares |its stock )*[~#]${V} (?:for|to) [~#]${V}(?: split)?`)],
  ['into', new RegExp(`^(?:(?:and|then) )*(?:use|using|with|PUT)(?: ${IT})? to BUY(?: more| some)? (@\\S+)`)],
  ['into', new RegExp(`^(?:(?:and|then|to) )*(?:i )?(?:(?:BUY|PUT|move|roll|swap|switch|convert)(?: ${IT})?(?: (?:to|in|into|for|on|all in|all into|back into))?|for|into|to)(?: more| my| some)? (@\\S+)(?: (?:with|using) (?:${IT}))?`)],
  ['add', new RegExp(`^(?:i )?ADD [$~]${V}(?: (?:more|to it|in cash|in|of cash|cash))*`)],
  ['take', new RegExp(`^(?:i )?TAKE [$~]${V}(?: (?:out|in cash|of cash|cash|from (?:my )?(?:ACCOUNT|PORTFOLIO|cash)|of (?:my )?cash))*`)],
  ['part', new RegExp(`^(?:i )?TAKEPART ${V}`)],
  ['more', new RegExp(`^(?:i )?BUY %${V}(?: more)?(?: of)?(?: my)? (@\\S+)`)],
  ['spend', new RegExp(`^(?:i )?PUT [$~]${V}(?: (?:of|from))? (?:my |the )?cash(?! (?:in|into|on))`)],
  ['also', new RegExp(`^(?:BUY )?([$~#])${V}${MORE} (@\\S+)(?: TO ${V})?`)],
  ['lot', new RegExp(`^(?:i have |i had |i got )?([$#~])${V}(?: (?:more|extra|worth|dollars|bucks|of|in|into|on|invested))+ (@\\S+)(?: TO ${V}(?= (?:and|then|when|if|what)\\b))?`)],
];
const SKIP = /^(?:(?:if|what if|what happens (?:if|when|to)|what would happen if|suppose|supposing|assuming|assume|imagine|let's say|lets say|say|what about|how about|when|once|after|and|then|also|or|with|but then|i|by|so|plus|scenario|in case|given)(?= |$))/;
/** Words a question about the outcome is made of. Everything is worked out anyway; these only say what comes first. */
const ASK = new Set(('what how much many MUCH MANY i my me am is are do does would will could be being have has get gets make makes made lose loses losing lost loss losses gain gains gained profit profits return returns up down still worth value valued left over leftover remaining ' +
  'ACCOUNT PORTFOLIO EVERYTHING total balance money cash dollars new average avg mean cost basis per share shares break even breakeven BACK percent percentage % pct weight weighting allocation part portion fraction size big its their as position holding stake of in on it that they them those these then the a an at to for from ' +
  'p/l pl pnl p&l roi rich poor broke wealthy where end with yes or no all this each whole if and come out look looks like be after before price PRICE point more less i\'d ahead behind overall altogether combined green red profitable net proceeds realize realized lock pocket dividends dividend income a year yearly annual extra ' +
  'keep own hold got back much stand sit sitting now buying power there change difference by which way against vs paid pay spend need enough can afford take home paper anymore mine become becomes leave leaves walk away short invested lock impact bag count changes lower hurt hit bad good').split(' '));

function play(s, book, start, said = s) {
  const opened = /\b(?:if|suppose|supposing|say|assuming|assume|imagine|after|what happens|what would happen|how about|what about)\b/.test(s);
  const strict = /\b(?:buy|buys|buying|bought|purchas\w+)\b/.test(said) && !/\b(?:add|adding|put|putting|invest|investing)\b/.test(said);
  // What has happened, or an order, isn't something to suppose.
  if (!opened && /\b(?:fell|dropped|tanked|crashed|rose|jumped|went|was|were|bought|sold|took|i invested|spent|threw|got|added|withdrew|lost|gained|deposited|today)\b|^i put\b|^(?:let me know|tell me|alert me|remind me)\b|^i (?:have|own|got) /.test(said)) { if (!/^(?:i have|i got|i put|put|buy|invest) .*\b(?:if|and it|and that|what if|when it)\b/.test(said)) return null; }
  if (/\b(?:i|we) had\b|\bif i (?:lose|lost) .*\beven\b|^do i have (?!enough)|\bany of\b|\blet me know\b/.test(said) || /\b(?:i|me|am)(?: to)?(?: be)? (?:UP|DN) \d|\bBUY(?: \w+)* up to\b/.test(s)) return null;
  const w = world(book);
  const syms = [...new Set([...s.matchAll(/@([^\s,]+)/g)].map((m) => m[1]))];
  let last = start ? `@${start}` : null;
  const events = []; const asks = []; const askSyms = [];
  const facts = { text: said, notes: new Set(), touched: new Set(), lot: null, moved: false, traded: [], said: [], steps: [] };
  const it = (t) => { if (t && !/^(it|they|that|them|those)$/.test(t)) { last = t; return t; } const x = last ?? (syms.length === 1 ? `@${syms[0]}` : null); if (!x) throw new Decline('skip', ''); return x; };
  const one = (t) => { const x = it(t); if (x[0] !== '@' || /\s/.test(x)) return null; return who(x, w, book).list[0]; };
  const say1 = (text, step) => { facts.said.push(text); if (step) facts.steps.push(step); };

  const buy = (p, shares, dollars, note) => {
    if (note) facts.notes.add(note);
    p.avg = p.avg == null ? null : (p.avg * p.q + dollars) / (p.q + shares);
    p.q += shares;
    const short = Math.max(0, dollars - Math.max(0, w.cash));
    w.fresh += short; w.cash += short - dollars;
    facts.touched.add(p.symbol);
    facts.lot = { p, shares, dollars };
    facts.traded.push({ side: 'buy', p, shares, dollars, at: dollars / shares });
    facts.steps.push(`${qty(shares)} ${p.symbol} × ${money(dollars / shares)} = ${money(dollars)}`);
  };
  const sell = (p, shares) => {
    if (shares > p.q + 1e-9) throw new Decline('unclear', `You only have ${qty(p.q)} ${p.symbol}, worth ${money(valueOf(p))}.`);
    const got = shares * p.price;
    const gain = p.avg == null ? null : shares * (p.price - p.avg);
    p.q -= shares; if (p.q < 1e-9) p.q = 0;
    w.cash += got; w.got += got; w.realized = gain == null || w.realized == null ? null : w.realized + r2(gain);
    facts.touched.add(p.symbol);
    facts.traded.push({ side: 'sell', p, shares, dollars: got, gain, paid: p.avg == null ? null : shares * p.avg, at: p.price });
    facts.steps.push(`${qty(shares)} ${p.symbol} × ${money(p.price)} = ${money(got)}`);
    if (gain != null) facts.steps.push(`Paid for them: ${qty(shares)} × ${money(p.avg)} = ${money(shares * p.avg)}, so ${signed(gain)}`);
  };
  const at = (p, v) => { if (!(v > 0)) throw new Decline('unclear', 'A share price has to be more than zero.'); p.price = v; };
  const lotMoves = () => facts.lot && facts.traded.at(-1)?.side === 'buy';

  const run = {
    move: (m) => {
      const target = m[7] ?? m[1]; const names = m[7] ? m[7] : it(m[1]);
      if (m[7] && m[1]) return false;
      if (target == null && !last && syms.length !== 1) return false;
      last = names;
      const v = (m[2] === 'UP' ? 1 : -1) * Number(m[3]);
      if (v < -100) throw new Decline('unclear', 'It can’t fall by more than 100%.');
      const times = m[5] ? 2 : Number(m[6] ?? 0) || (/in a row/.test(m[0]) ? Number(m[0].match(/~?(\d+) \w+ in a row/)[1]) : 1);
      if (times > 50) return false;
      const x = who(names, w, book);
      // "NVDA drops 10% and NVDA drops 20%": which of the two?
      if (facts.last?.names === names && facts.last.up === v > 0 && !facts.last.then && !/\bthen\b/.test(m[0])) throw new Decline('unclear', `You gave ${x.label} two different moves.`);
      facts.last = { names, up: v > 0 };
      const now = x.list.reduce((n, p) => n + valueOf(p), 0) + (x.cash ? w.cash + w.other : 0);
      for (let k = 0; k < times; k++) { for (const p of x.list) p.price *= 1 + v / 100; if (x.cash) { w.cash *= 1 + v / 100; w.other *= 1 + v / 100; } }
      if (x.market) facts.notes.add('This assumes each of your stocks and ETFs moves exactly as much as the market. Crypto and cash stay put.');
      if (names === 'PORTFOLIO') facts.notes.add('This moves your holdings and leaves your cash alone.');
      if (names === '&Stocks') facts.notes.add('This counts your individual stocks only, not your ETFs.');
      for (const p of x.list) facts.touched.add(p.symbol);
      facts.moved = true; facts.onLot = facts.onLot || (lotMoves() && x.list.length === 1 && x.list[0] === facts.lot.p);
      facts.set = names;
      const after = x.list.reduce((n, p) => n + valueOf(p), 0) + (x.cash ? w.cash + w.other : 0);
      say1(`${x.label} ${spct(v, Number.isInteger(v) ? 0 : 1)}${times > 1 ? ` ${times} times` : ''}`, `${x.label[0].toUpperCase() + x.label.slice(1)}: ${money(now)} × ${qty(1 + v / 100)}${times > 1 ? ` ^ ${times}` : ''} = ${money(after)}`);
      return true;
    },
    by: (m) => { const p = one(m[1]); if (!p) return false; const v = p.price + (m[2] === 'PLUS' ? 1 : -1) * Number(m[3]); if (v < 0) throw new Decline('unclear', `${p.symbol} can’t fall by more than its price.`); return run.price([null, `@${p.symbol}`, v]); },
    // "If my BTC is worth 5,000" is all of it; "if BTC is worth 100k" is one.
    worth: (m) => { const p = one(m[1]); if (!p) return false; const v = Number(m[2]); const far = (x) => Math.abs(Math.log(v / x)); return run.price([null, `@${p.symbol}`, far(p.price) < far(valueOf(p)) ? v : v / p.q]); },
    price: (m) => {
      const p = one(m[1]); if (!p) return false;
      if (/\bto\b/.test(said) && !opened && Math.abs(Math.log(m[2] / p.price)) > Math.max(1, Math.abs(Math.log(m[2] / p.q)))) throw new Decline('unclear', `Do you mean ${p.symbol} at ${money(Number(m[2]))} a share, or having ${qty(Number(m[2]))} ${p.kind === 'crypto' ? 'coins' : 'shares'}?`);
      if (m[1] === undefined && /^(?:ACCOUNT|PORTFOLIO|EVERYTHING|MARKET|i|me|balance)$/.test(asks.at(-1) ?? '')) return false;
      if (m[1] === undefined && events.at(-1) === 'move' && asks.at(-1) === facts.mark) throw new Decline('unclear', 'Is that how far it falls, or the price it gets to?');
      const was = p.price; at(p, Number(m[2]));
      facts.touched.add(p.symbol); facts.moved = true; facts.set = `@${p.symbol}`; facts.onLot = facts.onLot || (lotMoves() && facts.lot.p === p);
      say1(`${p.symbol} at ${money(p.price)}`, `${qty(p.q)} ${p.symbol} × ${money(p.price)} = ${money(valueOf(p))}, against ${money(p.q * was)} at ${money(was)}`);
      return true;
    },
    bare: (m) => { const p = one(m[1]); const x = Number(m[2]) / p.price; return x > 0.2 && x < 5 && !Number.isInteger(p.q / Number(m[2])) ? run.price(m) : false; },
    back: (m) => {
      const names = it(m[1]); const x = who(names, w, book); last = names;
      if (x.list.length > 1) needAllReturns(book);
      for (const p of x.list) { if (p.avg0 == null) costOf(book, p.symbol); p.price = p.avg0; facts.touched.add(p.symbol); }
      facts.moved = true; facts.set = names;
      say1(x.list.length === 1 ? `${x.list[0].symbol} at ${money(x.list[0].price)}, what you paid on average` : `${x.label} at what you paid`, x.list.length === 1 ? `${qty(x.list[0].q)} × ${money(x.list[0].price)} = ${money(valueOf(x.list[0]))}` : `What you paid: ${money(x.list.reduce((n, p) => n + valueOf(p), 0))}`);
      return true;
    },
    same: (m) => { const p = one(m[1]); if (!p) return false; const k = /TWICE/.test(m[0]) ? 2 : 1; buy(p, p.q * k, valueOf(p) * k, 'I read that as buying more, not as the price going up.'); return true; },
    buyAll: (m) => {
      const [how, name] = m[1]?.[0] === '@' ? [m[2], m[1]] : [m[1], m[2]];
      const p = one(name); if (!p) return false;
      needCash(book);
      const part = /half/.test(how ?? '') ? 0.5 : /%/.test(how ?? '') ? Number(how.match(/%([\d.]+)/)[1]) / 100 : 1;
      if (part > 1 || !(w.cash > 0)) throw new Decline('not-in-data', 'You have no cash to buy with.');
      buy(p, (w.cash * part) / p.price, w.cash * part); return true;
    },
    buy: (m) => {
      const [, verb, mark, v, name, price] = m;
      const p = one(name); if (!p) return false;
      const to = / to(?: my| the)*$/.test(m[0].slice(0, m[0].indexOf(name)).trimEnd());
      if (price) { if (facts.moved) return false; facts.otherPrice = true; }
      const a = amountOf(mark, Number(v), price ? Number(price) : p.price, p.symbol, { verb: verb === 'PUT' ? 'PUT' : to ? 'ADDTO' : 'BUY', book, strict });
      buy(p, a.shares, a.dollars, a.note); return true;
    },
    buy2: (m) => run.buy([m[0].replace(m[1], ''), 'BUY', m[2], m[3], m[1], m[4]]),
    buy0: (m) => { const p = one(null); return p ? run.buy([m[0], 'BUY', m[2], m[3], `@${p.symbol}`, m[4]]) : false; },
    lot: (m) => { const p0 = one(m[3]); if (!p0) return false; const a = m[1] === '~' && !/\bof$/.test(m[0].slice(0, m[0].indexOf(m[3])).trim()) ? 'PUT' : 'BUY'; return run.buy([m[0], a, m[1], m[2], m[3], m[4]]); },
    also: (m) => facts.traded.at(-1)?.side === 'sell' && !facts.moved && !/^BUY/.test(m[0]) ? run.sell([m[0], m[1], m[2], m[3], m[4]]) : (facts.traded.at(-1)?.side === 'buy' && !facts.moved ? run.buy([m[0], 'BUY', m[1], m[2], m[3], m[4]]) : false),
    sellAll: (m) => {
      const name = /^@|^&|^EVERY|^PORT|^MARKET|^ACC/.test(m[1]) ? m[1] : it(null);
      if (name === 'MARKET' || name === 'ACCOUNT') return false;
      const x = who(name, w, book); last = name;
      if (m[2]) { if (x.list.length > 1) return false; at(x.list[0], Number(m[2])); }
      for (const p of x.list) if (p.q > 0) sell(p, p.q);
      facts.sold = true; return true;
    },
    sell: (m) => {
      const name = m[3]; const x = who(/^[@&E]/.test(name) ? name : it(null), w, book); if (/^@/.test(name)) last = name;
      const v = Number(m[2]);
      if (m[1] !== '%' && x.list.length > 1) return false;
      if (m[1] === '%' && !(v > 0 && v <= 100)) return false;
      if (m[4]) { if (x.list.length > 1) return false; at(x.list[0], Number(m[4])); }
      for (const p of x.list) { const a = m[1] === '%' ? { shares: (p.q * v) / 100 } : amountOf(m[1], v, p.price, p.symbol, { verb: 'SELL', book, held: p.q }); if (a.note) facts.notes.add(a.note); sell(p, a.shares); }
      facts.sold = true; return true;
    },
    sell0: (m) => run.sell([m[0], m[3] ? '%' : m[1], m[3] ? 50 : m[2], 'it', m[4]]),
    splitInto: (m) => {
      const t = facts.traded.filter((x) => x.side === 'sell');
      if (!t.length || facts.traded.at(-1).side !== 'sell') return false;
      const to = who(m[1], w, book).list; const d = t.reduce((n, x) => n + x.dollars, 0) / to.length;
      if (to.some((p) => t.some((x) => x.p === p))) return false;
      for (const p of to) buy(p, d / p.price, d);
      facts.swapped = true; facts.into = to; return true;
    },
    again: (m) => {
      const t = facts.traded.at(-1); if (t?.side !== 'sell' || t.p.q > 1e-9 && !/back|again/.test(m[0]) || (m[1]?.[0] === '@' && m[1].slice(1) !== t.p.symbol)) return false;
      at(t.p, Number(m[2])); facts.otherPrice = true; t.p.avg ??= 0; buy(t.p, t.dollars / t.p.price, t.dollars); facts.back = t; return true;
    },
    shareSplit: (m) => { const p = one(m[1]); if (!p) return false; const k = Number(m[2]) / Number(m[3]); if (!(k > 0) || k > 100) return false; p.q *= k; p.price /= k; if (p.avg != null) p.avg /= k; facts.touched.add(p.symbol); facts.split = p; say1(`${p.symbol} split ${m[2]} for ${m[3]}`, `${qty(p.q0)} × ${m[2]} ÷ ${m[3]} = ${qty(p.q)}`); return true; },
    into: (m) => {
      const t = facts.traded.filter((x) => x.side === 'sell');
      if (facts.pot && !facts.traded.length) { const p = one(m[1]); if (!p) return false; buy(p, facts.pot / p.price, facts.pot); return true; }
      if (!t.length || facts.traded.at(-1).side !== 'sell') return false;
      const p = one(m[1]); if (!p) return false;
      // "Sell everything and buy VOO": what you had of it is bought back.
      if (t.some((x) => x.p === p)) { if (t.length < 3) return false; p.avg = null; }
      const d = t.reduce((n, x) => n + x.dollars, 0);
      buy(p, d / p.price, d); facts.swapped = true; return true;
    },
    add: (m) => { const v = Number(m[1]); w.cash += v; w.fresh += v; facts.added = (facts.added ?? 0) + v; facts.pot = v; say1(`${money(v)} added`, `Cash ${money(w.cash - v)} + ${money(v)} = ${money(w.cash)}`); return true; },
    take: (m) => { const v = Number(m[1]); needCash(book); w.cash -= v; w.gone += v; facts.taken = (facts.taken ?? 0) + v; say1(`${money(v)} taken out`); return true; },
    part: (m) => (Number(m[1]) > 0 && Number(m[1]) <= 100 ? run.take([m[0], (totalOf(w) * Number(m[1])) / 100]) : false),
    more: (m) => { const p = one(m[2]); if (!p || !/more/.test(m[0])) return false; const n = (p.q * Number(m[1])) / 100; buy(p, n, n * p.price); return true; },
    spend: (m) => { facts.spent = true; return run.take(m); },
  };

  // "Will NVDA hit 300", "when will it": a forecast. "Sell it if it hits 600": the price comes first.
  if (/\b(?:ACCOUNT|PORTFOLIO|EVERYTHING|i|balance)(?: (?:to|is|be|would|will))* TO \d/.test(s)) return null;
  if (/^(?:will|is|are|does|did|has|was|can|could|might) (?!i\b)|\bwhen (?:will|is|does|do|did|would)\b|\b(?:if|and) i keep\b/.test(s)) return null;
  const later = s.match(/^((?:i )?(?:SELL|BUY)\b.*?) (?:if|when|once|after) ((?:(?:it|@\S+) )(?:TO|UP|DN) [\d.]+)(.*)$/);
  let rest = later && !/ (?:TO|UP|DN) /.test(later[1]) ? `if ${later[2].replace(/^it\b/, syms.length === 1 ? `@${syms[0]}` : 'it')} then ${later[1]}${later[3]}` : s;
  while (rest) {
    rest = rest.replace(/^[\s,]+/, '');
    if (!rest) break;
    let hit = null;
    for (const [kind, re] of EVENTS) {
      const m = rest.match(re);
      if (!m || !m[0].trim() || !/^(\s|,|$)/.test(rest.slice(m[0].length))) continue;
      // Something for sale can only be a new sentence, not what is asked: "how much is 5 NVDA".
      if (kind === 'lot' && /^(?:is|in|of|for|than|MUCH|MANY|need|have|are|with)$/.test(asks.at(-1) ?? '')) continue;
      if (kind === 'into' && !facts.traded.length && !facts.pot) continue;
      if (!run[kind](m)) continue;
      hit = m[0]; events.push(kind); facts.mark = asks.at(-1); break;
    }
    if (!hit) { const m = rest.match(SKIP); if (m) { hit = m[0]; asks.push('·'); if (facts.last && /then|after|when|once|also/.test(hit)) facts.last.then = true; } }
    if (!hit) {
      const word = rest.match(/^\S+/)[0].replace(/,$/, '');
      if (word[0] === '@') { if (!asks.some((a) => a !== '·') && !events.length && !/^@\S+ (?:if|when|what|how|MUCH|average|avg|weight|new|percent|break|after|cost|allocation|\S+ if|\S+ after)\b/.test(rest)) return null; askSyms.push(word.slice(1)); last ??= word; }
      else if (word[0] === '&') askSyms.push(word);
      else if (!ASK.has(word)) return null;
      asks.push(word); hit = word;
    }
    rest = rest.slice(hit.length);
  }
  if (!events.length) return null;
  const asking = asks.some((a) => a !== '·' && !/^(?:i|the|a|my|in|of|to|and|me|it|get)$/.test(a) && a[0] !== '@');
  // "Get me 5 shares of Apple" is an order, "when Apple hits 300" waits for it, "200 in NVDA" says nothing to work out.
  if (!asking && ((/^(?:get|i get|if i get|i (?:want|need|would like|like) to get)\b|\bget me\b/.test(said) && !opened) || /^(?:when|once)\b/.test(s) || (events.length === 1 && events[0] === 'lot'))) return null;
  return tell(w, facts, asks.filter((a) => a !== '·').join(' '), askSyms, events, book);
}

// ---- Saying how it ends up -----------------------------------------------------------------

function tell(w, f, asks, askSyms, events, book) {
  const asked = (re) => re.test(asks);
  const total = totalOf(w);
  const values = []; const steps = [...f.steps]; const out = [];
  const touched = [...f.touched].map((x) => w.pos.get(x));
  const namedSyms = askSyms.filter((x) => x[0] !== '&');
  for (const x of namedSyms) if (!w.pos.has(x)) throw new Decline('not-in-data', `You don’t hold ${x}.`);
  const focus = namedSyms.length ? [...new Set(namedSyms)].map((x) => w.pos.get(x)) : f.into ? f.into : f.swapped ? [f.lot.p] : touched.length === 1 ? touched : [];
  const group = askSyms.find((x) => x[0] === '&')?.slice(1) ?? null;
  const p = focus.length === 1 ? focus[0] : null;
  const said = new Set(); const must = []; // what was asked for in so many words
  const add = (key, text, ...v) => { if (said.has(key) || !text) return; said.add(key); out.push(text); values.push(...v); };
  const did = joinAnd(f.said);
  f.can = /^(?:can|could|would|will|do) i (?:still )?(?:buy|afford|get|have enough|have the cash|have cash|BUY|add)\b/.test(f.text);

  const fact = {
    avg: () => { for (const x of focus) { if (x.avg == null) { costOf(book, x.symbol); return; } add(`avg${x.symbol}`, `Your average cost on ${x.symbol} would be ${money(x.avg)} ${each1(x)} (now ${money(x.avg0)})${asked(/break ?even/) ? `, and that’s the price where you’d break even${x.price < x.avg ? `: ${pct((x.avg / x.price - 1) * 100)} above ${x.price === x.was ? 'today’s' : 'that'} ${money(x.price)}` : ''}` : ''}.`, usd('New average cost', x.avg), usd('Average cost now', x.avg0)); steps.push(`Average cost: ${money(x.avg * x.q)} ÷ ${qty(x.q)} = ${money(x.avg)}`); } },
    value: () => { if (group) { const l = [...w.pos.values()].filter((x) => x.kind === KIND[group]); const v = l.reduce((n, x) => n + valueOf(x), 0); add('valueg', `Your ${groupWord(group, 'individual')} would be worth ${money(v)}.`, usd('Value after', v)); return; }
      for (const x of focus) { if (x.q) add(`value${x.symbol}`, `Your ${x.symbol} would be worth ${money(valueOf(x))} (now ${money(x.v0)}).`, usd(`${x.symbol} after`, valueOf(x)), usd('Value now', x.v0)); }
      if (!focus.length && f.moved) fact.account(); },
    pl: () => { for (const x of focus) { if (x.avg == null) { if (asked(/profit|p\/?l|pnl/)) costOf(book, x.symbol); continue; } if (!x.q) continue; const g = r2(x.q * (x.price - x.avg)); if (g === 0) { add(`pl${x.symbol}`, `You’d be exactly even on your ${x.symbol}.`, usd('Against cost', 0)); continue; } const yes = asks.match(/\b(?:am|would|will)(?: i)? (?:still )?(?:be )?(?:still )?(up|down|ahead|behind|profitable|losing money|in the (?:green|red))\b/)?.[1]; const lead = yes ? ((/up|ahead|profit|green/.test(yes) ? g > 0 : g < 0) ? 'Yes: y' : 'No: y') : 'Y'; add(`pl${x.symbol}`, `${lead}ou’d be ${g < 0 ? 'down' : 'up'} ${money(Math.abs(g))} (${spct((x.price / x.avg - 1) * 100)}) on your ${x.symbol} against what you paid.`, usd('Against cost', g), per('Against cost', (x.price / x.avg - 1) * 100)); steps.push(`${money(valueOf(x))} − ${money(x.q * x.avg)} paid = ${signed(g)}`); }
      if (!focus.length && f.moved && asked(/profit|p\/?l|pnl|return|overall|\bup\b|\bdown\b/) && !f.sold) { const now = needAllReturns(book).totalReturn; const g = r2(now + total - w.total0 - w.fresh + w.gone); add('plall', `You’d be ${g < 0 ? 'down' : 'up'} ${money(Math.abs(g))} on everything you hold against what you paid (now ${signed(now)}).`, usd('Total return after', g)); } },
    change: () => { const d = r2(total - w.total0 - w.fresh + w.gone); if (!f.moved) return; add('change', d === 0 ? 'You’d be back where you started.' : `That’s ${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than now.`, usd('Change', d)); steps.push(`${money(total)} − ${money(w.total0)}${w.fresh ? ` − ${money(w.fresh)} new money` : ''} = ${signed(d)}`); },
    account: () => add('account', `Your account would be worth ${money(total)} (now ${money(w.total0)}).`, usd('Account after', total), usd('Account now', w.total0)),
    shares: () => { for (const x of focus) add(`shares${x.symbol}`, x.q ? `You’d have ${qty(x.q)} ${x.symbol} (now ${qty(x.q0)}).` : `You’d have no ${x.symbol} left.`, num(`${x.symbol} shares`, x.q)); },
    weight: () => {
      if (f.otherPrice && !f.sold) throw new Decline('unclear', 'At another price everything else would change too. Ask it at today’s price.');
      const rows = group ? [{ n: `Your ${groupWord(group, 'individual')}`, v: [...w.pos.values()].filter((x) => x.kind === KIND[group]).reduce((n, x) => n + valueOf(x), 0), was: [...w.pos.values()].filter((x) => x.kind === KIND[group]).reduce((n, x) => n + x.v0, 0) }] : focus.map((x) => ({ n: x.symbol, v: valueOf(x), was: x.v0 }));
      for (const x of rows) { add(`weight${x.n}`, `${x.n} would be ${pct((x.v / total) * 100)} of your portfolio (now ${pct((x.was / w.total0) * 100)}).`, per('Share after', (x.v / total) * 100), usd('Value after', x.v)); steps.push(`${money(x.v)} ÷ ${money(total)} = ${pct((x.v / total) * 100, 2)}`); } },
    cash: () => { if (w.cash0 == null) { needCash(book); return; } if (f.taken && w.cash < 0) return; const short = r2(w.fresh - (f.added ?? 0)); add('cash', short > 0 ? `${f.can ? 'No. ' : ''}Your cash (${money(w.cash0)}) isn’t enough for that: you’re ${money(short)} short.` : `${f.can ? 'Yes. ' : ''}You’d have ${money(w.cash)} in cash${asked(/percent|pct|%/) && total > 0 ? `, ${pct((w.cash / total) * 100)} of your account` : ''} (now ${money(w.cash0)}).`, usd(short > 0 ? 'Short by' : 'Cash after', short > 0 ? short : w.cash)); },
    sale: () => { const rows = f.traded.filter((t) => t.side === 'sell'); if (!rows.length) return; const got = r2(rows.reduce((n, t) => n + t.dollars, 0)); const gain = rows.every((t) => t.gain != null) ? r2(rows.reduce((n, t) => n + r2(t.gain), 0)) : null; const paid = gain == null ? null : r2(got - gain); add('sale', `Selling ${rows.length > 6 ? `${rows.length} holdings` : joinAnd(rows.map((t) => `${t.p.q ? '' : 'all '}${qty(t.shares)} ${t.p.symbol} at ${money(t.at)}`))} brings in ${money(got)}${gain == null ? '' : `, ${gain < 0 ? 'a loss' : 'a gain'} of ${money(Math.abs(gain))} on the ${money(paid)} you paid for ${rows.length > 1 || rows[0].shares !== 1 ? 'them' : 'it'}`}.`, usd('Proceeds', got), ...(gain == null ? [] : [usd('Gain', gain), usd('Paid', paid)])); if (gain != null) f.notes.add('Your tax form can differ: Robinhood sells specific lots, not the average.'); },
    bought: () => { const rows = f.traded.filter((t) => t.side === 'buy'); if (!rows.length) return; add('bought', `${joinAnd(rows.map((t) => `${money(t.dollars)} buys ${qty(t.shares)} ${t.p.symbol} at ${money(t.at)}`))}${rows.length > 1 ? `, ${money(rows.reduce((n, t) => n + t.dollars, 0))} in all` : ''}.`, ...(rows.length > 1 ? [usd('In all', rows.reduce((n, t) => n + t.dollars, 0))] : []), ...rows.flatMap((t) => [usd('Cost', t.dollars), num('Shares', t.shares)])); },
    lot: () => { const { p: x, shares, dollars } = f.lot; const v = r2(shares * x.price); const d = r2(v - dollars); add('lot', `The ${money(dollars)} in ${x.symbol} (${qty(shares)} ${x.kind === 'crypto' ? 'coins' : 'shares'}) would be worth ${money(v)}: ${signed(d)}.`, usd('Worth then', v), usd('Change', d)); steps.push(`${qty(shares)} × ${money(x.price)} = ${money(v)}`); },
    back: () => { const { p: x, shares } = f.back; add('back', `You’d have ${qty(x.q)} ${x.symbol}, ${qty(Math.abs(r2((x.q - shares) * 1e4) / 1e4))} ${x.q < shares ? 'fewer' : 'more'} than the ${qty(shares)} you sold.`, num('Shares', x.q), num('Difference', x.q - shares)); },
    rest: () => { for (const x of focus) if (x.q) add(`rest${x.symbol}`, `You’d keep ${qty(Number(x.q.toFixed(6)))} ${x.symbol}, worth ${money(valueOf(x))}.`, num('Shares left', x.q), usd('Left', valueOf(x))); },
    taken: () => { add('taken', `You’d have ${money(total)} left in your account.`, usd('Account after', total)); if (w.cash < 0) add('sellfirst', `You have ${money(r2(w.cash + f.taken))} in cash, so you’d have to sell ${money(-w.cash)} of something first.`, usd('To sell first', -w.cash)); else fact.cash(); },
    income: () => { for (const x of focus) { const y = book.details?.holdings?.[x.symbol]?.dividendYield; if (y == null) throw new Decline('missing', `I haven’t read ${x.symbol}’s dividend yield yet.`, { need: { details: true } }); const d = r2(((x.q - x.q0) * x.was * y) / 100); if (y && !d) { add('income', `The price doesn’t change what ${x.symbol} pays: at today’s ${pct(y, 2)} yield that’s still about ${money((x.v0 * y) / 100)} a year.`, usd('Dividends a year', (x.v0 * y) / 100)); continue; } add('income', y ? `That’s about ${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'} a year in dividends, at today’s ${pct(y, 2)} yield.` : `${x.symbol} doesn’t show a dividend.`, usd('Dividends a year', d)); } },
  };

  if (f.split) { add('split', `You’d have ${qty(f.split.q)} ${f.split.symbol} at ${money(f.split.price)}, still worth ${money(valueOf(f.split))}. A split doesn’t change what it’s worth.`, num('Shares', f.split.q), usd('Price', f.split.price), usd('Value', valueOf(f.split))); return { headline: out.join(' '), values, steps, notes: [], about: f.split.symbol, id: 'what-if-suppose', reading: 'a share split' }; }
  if (f.back) fact.back();
  if (f.onLot && f.traded.length === 1) { fact.lot(); must.push({ ...values[0], strict: true }, { ...usd('Change', values[1].v), strict: true }); if (f.lot.p.q > f.lot.shares + 1e-9 && f.traded[0].shares !== 0 && asked(/profit|p\/?l|pnl|\bup\b/)) fact.pl(); }
  if (f.taken) { if (f.spent) fact.cash(); fact.taken(); }
  if (f.can && f.traded.length && f.traded.every((t) => t.side === 'buy')) fact.cash();
  if (asked(/dividend|income/)) fact.income();
  if (asked(/average|avg|basis|break ?even|cost per/)) fact.avg();
  if (asked(/percent|pct|%|weight|allocation|fraction|portion|how big|\bshare\b(?! price)|part of|MUCH of my|MUCH of (?:PORT|ACC)|what are my &/)) { if (!(asked(/gain|return|profit|up|down/) && !asked(/weight|allocation|of (?:my )?(?:PORT|ACC)/)) && (focus.length || group)) { const n = values.length; fact.weight(); must.push(...values.slice(n).filter((v) => v.unit === 'pct')); } }
  if (f.traded.some((t) => t.side === 'sell')) { fact.sale(); if (asked(/left|keep|have|remaining/) || (p && !f.swapped)) (f.swapped ? fact.shares : fact.rest)(); }
  if (asked(/\bshort\b|\bcash|buying power|afford|enough/)) fact.cash();
  if (asked(/MANY/) && !f.onLot) fact.bought();
  if (asked(/MANY|shares|size|count|end with/) || f.swapped) fact.shares();
  if (asked(/rich|broke|poor|wealthy|where|ACCOUNT|PORTFOLIO|balance|\bi have\b|\bi worth\b|i left/) && !f.onLot) { if (asked(/ACCOUNT|PORTFOLIO|balance|rich/) && !asked(/percent|%|of (?:my )?(?:ACC|PORT)/)) must.push({ ...usd('Account after', total), strict: true }); fact.account(); }
  if (!f.onLot && (asked(/worth|value|become|how big|\bis it\b|is that/) || (f.moved && !f.sold))) { if (p && events.includes('same') && asked(/worth/)) must.push({ ...usd('Value', valueOf(p)), strict: true }); fact.value(); }
  if (f.moved && !f.onLot) { if (asked(/profit|p\/?l|pnl|return|\bup\b|\bdown\b|ahead|behind|green|red/)) fact.pl(); if (!f.sold) fact.change(); fact.pl(); fact.account(); }
  if (f.traded.some((t) => t.side === 'buy') && !f.onLot) { fact.bought(); if (!f.otherPrice && !f.moved && focus.length) fact.weight(); if (focus.some((x) => x.avg != null)) fact.avg(); fact.cash(); }
  if (f.sold && !f.swapped) fact.cash();
  if (f.added) { fact.account(); fact.cash(); }
  if (!out.length) return null;
  const lead = f.moved && f.said.length && f.said.length < 5 && !f.sold ? `With ${did}: ` : '';
  const headline = lead ? `${lead}${out[0][0].toLowerCase()}${out[0].slice(1)}${out.length > 1 ? ` ${out.slice(1).join(' ')}` : ''}` : out.join(' ');
  return { must, headline: headline.replace(/: (nVDA|[a-z][A-Z.]+)\b/, (m, x) => `: ${x.toUpperCase()}`), values, steps, notes: [...f.notes, ...(w.fresh - (f.added ?? 0) > 0.005 && f.traded.length ? ['Beyond your cash, this counts the rest as new money.'] : [])], about: p?.symbol ?? null, id: 'what-if-suppose', reading: `a what-if: ${events.length} thing${events.length > 1 ? 's' : ''} happening in order` };
}

// ---- Solving for one number --------------------------------------------------------------------

const near = (n, digits = 6) => qty(Number(n.toFixed(digits)));
const M = '[$~]([\\d.]+)';
const S1 = '(@\\S+)';
const only = (s, ...words) => { const ok = new Set(words.join(' ').split(' ')); return s.split(' ').every((x) => !x || ok.has(x) || /^[@$~#%&]./.test(x)); };
const count = (s, re) => (s.match(re) ?? []).length;
const moneyIn = (s) => { const m = [...s.matchAll(/[$~](\d[\d.]*)/g)]; return m.length === 1 && !/[#%]\d|TO \d/.test(s) ? Number(m[0][1]) : null; };
/** The question with the words that only make it a sentence taken out, and "what I paid for X" as COST @X. */
const core = (s) => {
  let t = s.replace(new RegExp(`\\b${PAID}(?=\\s|$)`, 'g'), (m) => (/even$/.test(m) ? m : 'PAIDFOR')).replace(/(@\S+) (?:average cost|average price|average|avg cost|avg|cost basis|cost|entry)\b(?! down)/g, 'PAIDFOR $1').replace(/\b(vs|vs\.|versus|compared to|against) (?:cost|average|avg|basis)(?= *$)/, '$1 PAIDFOR').replace(/PAIDFOR (?:on|of|for|in|per share) (?=@)/g, 'PAIDFOR ');
  t = t.replace(/\b(?:the|a|an|i|my|me|is|are|am|do|does|can|could|would|will|it|so|then|what|if|please|worth of|worth|and|dollars|bucks|usd|that|this|im|i'm|have to(?! have)|got to|gotta|in order to|take(?= to)|also)\b/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
};
const held1 = (text, book) => heldPriced(book, text.slice(1));
const share = (n) => (n === 1 ? 'share' : 'shares');
const wholes = (p, n, d) => (p.kind === 'crypto' || Number.isInteger(Number(n.toFixed(6))) ? '' : n < 1 ? ', less than one whole share' : ` (${Math.floor(n)} whole ${share(Math.floor(n))}, for ${money(Math.floor(n) * p.price)})`);

/** So many dollars of a holding, in shares. */
const buys = (p, d, name = money(d)) => ({ headline: `${name} buys ${near(d / p.price)} ${p.symbol} at today’s ${money(p.price)}${wholes(p, d / p.price, d)}.`, values: [num('Shares', d / p.price), usd('Cost', d), ...(p.kind === 'crypto' ? [] : [num('Whole shares', Math.floor(d / p.price + 1e-9))])], steps: [`${money(d)} ÷ ${money(p.price)} = ${near(d / p.price)}`], about: p.symbol, first: true, reading: `how many ${p.symbol} that buys today` });

function offset(p, v, mark, up, fromCost, book) {
  const base = fromCost ? costOf(book, p.symbol).averageCost : p.price;
  const at = mark === '%' ? base * (1 + (up ? v : -v) / 100) : base + (up ? v : -v);
  if (at < 0) throw new Decline('unclear', `${p.symbol} can’t fall by more than its price.`);
  const d = at / p.price - 1;
  const r = costMaybe(book, p.symbol);
  return { headline: `${mark === '%' ? pct(v, Number.isInteger(v) ? 0 : 1) : money(v)} ${up ? 'above' : 'below'} ${fromCost ? `the ${money(base)} you paid on average for ${p.symbol}` : `${p.symbol}’s ${money(base)}`} is ${money(at)}.${fromCost ? ` It’s at ${money(p.price)} now.` : ''} There, your ${p.symbol} would be worth ${money(at * p.quantity)}${r ? `, ${signed(r2(at * p.quantity - r.cost))} against what you paid` : ''}.`, values: [usd('Price', at), usd(`${p.symbol} then`, at * p.quantity), per('From today’s price', d * 100), ...(r ? [usd('Against cost', at * p.quantity - r.cost)] : [])], steps: [`${money(base)} × ${mark === '%' ? qty(1 + (up ? v : -v) / 100) : `1 ${up ? '+' : '−'} ${money(v)}`} = ${money(at)}`], about: p.symbol, first: true, reading: `a price ${up ? 'above' : 'below'} ${fromCost ? 'what you paid for' : 'today’s for'} ${p.symbol}` };
}

const SPLITS = /^(?:PUT |BUY )?[$~]\d\S* (?:across|among|between) |\b(?:split|splitting|divided|divide|spread|allocate|divvy)\b|\beach\b|\b(?:equally|evenly|equal parts|equal amounts)\b/;
function split(s, book) {
  const parts = [];
  let sum = null; let cash = false;
  let t = s.replace(/%([\d.]+) of ([$~][\d.]+)/g, '$2 %$1').replace(/(?<=^|\s)(?:two|three|four|five|[~#]\d) ways\b/g, ' ').replace(/\b(?:equally|evenly|even|equal|parts|amounts|up|50\/50)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const mix = t.match(/\bmix(\d+(?:x\d+)+)\b/)?.[1].split('x').map(Number) ?? null;
  t = t.replace(/\bmix\S+/, ' ');
  // "60% VOO 40% SCHD with 5000", "half in VOO and half in SCHD".
  const by = [...t.matchAll(/%([\d.]+)(?: (?:of it|of that|in|into|to|for|of))* (@\S+)/g)];
  if (by.length > 1) { if (by.length !== count(t, /@/g) || Math.abs(by.reduce((n, m) => n + Number(m[1]), 0) - 100) > 0.01) return null; for (const m of by) parts.push([m[2], Number(m[1])]); t = t.replace(/%[\d.]+/g, ' '); }
  else if (/%|#/.test(t)) return null;
  else if (!SPLITS.test(s) && !mix && !/50\/50/.test(s) && !(count(s, /\bhalf\b/g) === 2 && count(t, /@/g) === 2)) return null;
  const each = /\beach\b/.test(t) && !/\b(?:split|divide|spread|allocate|divvy)\b|MANY.* each|each (?:one|stock|fund)/.test(t);
  const m = [...t.matchAll(/[$~]([\d.]+)/g)];
  if (m.length > 1) return null;
  if (m.length) sum = Number(m[0][1]); else if (/\bcash\b|buying power/.test(t)) { cash = true; sum = needCash(book); } else return null;
  if (!only(t, 'split splitting divided out using worth divide spread allocate divvy between across among amongst into in to for of with on each cash buying power all have PUT BUY MANY MUCH get gets one stock fund goes go both from that them half have other rest how many')) return null;
  let names = parts.map((x) => x[0]);
  if (!names.length) {
    names = [...t.matchAll(/@[^\s,]+/g)].map((x) => x[0]);
    const g = [...t.matchAll(/&(\S+)/g)].map((x) => x[1]);
    if (g.length === 1 && !names.length) names = needHome(book).positions.filter((p) => p.kind === KIND[g[0]]).map((p) => `@${p.symbol}`);
    else if (g.length) return null;
  }
  if (names.length < 2 || new Set(names).size !== names.length || (mix && mix.length !== names.length)) return null;
  const total = each ? sum * names.length : sum;
  const rows = names.map((n, i) => { const p = held1(n, book); const d = total * ((parts[i]?.[1] ?? mix?.[i] ?? 100 / names.length) / 100); return { p, d, n: d / p.price }; });
  const left = account(book).cash;
  return { headline: `${cash ? `Your ${money(sum)} in cash` : money(total)} split that way: ${joinAnd(rows.map((r) => `${money(r.d)} buys ${near(r.n)} ${r.p.symbol}`))}, at today’s prices.${cash || left == null ? '' : total > left ? ` You have ${money(left)} in cash.` : ` Your cash covers it, with ${money(left - total)} left.`}`, values: rows.flatMap((r) => [usd(`${r.p.symbol}`, r.d), num(`${r.p.symbol} shares`, r.n)]), steps: rows.map((r) => `${r.p.symbol}: ${money(r.d)} ÷ ${money(r.p.price)} = ${near(r.n)}`), reading: 'a sum split between holdings' };
}

/** How much more of a holding makes it worth an amount, or a number of shares. */
function upTo(p, mark, goal, book) {
  const shares = mark === '#' || (mark === '~' && goal * p.price <= account(book).value * 0.6 && goal < p.value);
  const more = shares ? goal - p.quantity : goal / p.price - p.quantity;
  const target = shares ? `${near(goal)} ${p.symbol}` : `${money(goal)} of ${p.symbol}`;
  if (more <= 1e-9) return { headline: `You already have that: ${qty(p.quantity)} ${p.symbol}, worth ${money(p.value)}, against ${target}.`, values: [num(`${p.symbol} shares`, p.quantity), usd(`${p.symbol} value`, p.value)], steps: [], about: p.symbol, first: true, reading: `getting to ${target}` };
  const { cash } = account(book); const cost = r2(more * p.price);
  return { headline: `To have ${target} you’d buy ${near(more)} more, for ${money(cost)} at today’s ${money(p.price)}. You have ${qty(p.quantity)}, worth ${money(p.value)}.${cash == null ? '' : cost > cash ? ` Your cash (${money(cash)}) is ${money(cost - cash)} short of that.` : ` Your cash covers it, with ${money(cash - cost)} left.`}`, values: [num('Shares to buy', more), usd('Cost', cost), num('Shares now', p.quantity), usd('Value now', p.value)], steps: [shares ? `${near(goal)} − ${qty(p.quantity)} = ${near(more)}` : `${money(goal)} − ${money(p.value)} = ${money(cost)}`, shares ? `× ${money(p.price)} = ${money(cost)}` : `÷ ${money(p.price)} = ${near(more)}`], about: p.symbol, first: true, reading: `getting to ${target}` };
}
function toShare(p, goal, book) {
  const { value: total, cash } = account(book);
  if (!(goal > 0 && goal < 100)) return null;
  const now = (p.value / total) * 100;
  if (now >= goal) { const d = r2(p.value - (goal / 100) * total); return { headline: `${p.symbol} is already ${pct(now)} of your portfolio, and ${pct(goal)} is ${money((goal / 100) * total)}. Selling ${money(d)} of it, ${near(d / p.price, 4)} shares, would bring it to ${pct(goal)}.`, values: [per('Share now', now), usd('To sell', d), num('Shares', d / p.price)], steps: [`${money(p.value)} ÷ ${money(total)} = ${pct(now, 2)}`], about: p.symbol, reading: `${p.symbol} at ${goal}% of your portfolio` }; }
  const inside = r2((goal / 100) * total - p.value); const fresh = r2(inside / (1 - goal / 100));
  const own = cash != null && cash >= inside; const d = own ? inside : fresh;
  return { headline: `Buy ${money(d)} of ${p.symbol}, about ${near(d / p.price, 4)} shares, ${own ? 'from your cash' : 'with new money'}, to bring it from ${pct(now)} to ${pct(goal)} of your portfolio${own ? ` (${money((goal / 100) * total)})` : ''}.${own ? '' : ` Moving money you already have in other holdings, it’s ${money(inside)}, ${near(inside / p.price, 4)} shares.`}`, values: [usd('To buy', d), num('Shares', d / p.price), usd('From other holdings', inside)], steps: [`${pct(goal)} of ${money(total)} − ${money(p.value)} = ${money(inside)}`, ...(own ? [] : [`÷ (1 − ${pct(goal)}) = ${money(fresh)}`])], about: p.symbol, reading: `${p.symbol} at ${goal}% of your portfolio` };
}

/** What has to be sold for a sum: of one holding, or of anything once the cash is used. */
function raise(p, v, book, toCash = false) {
  if (!p) {
    const cash = needCash(book); const need = r2(v - cash); const { value } = account(book);
    if (v > value) return { headline: `Your whole account is ${money(value)}, ${money(v - value)} short of ${money(v)}.`, values: [usd('Short by', v - value)], steps: [], reading: `raising ${money(v)}` };
    if (need <= 0) return { headline: `Nothing: you have ${money(cash)} in cash, enough for ${money(v)}.`, values: [usd('To sell', 0), usd('Cash', cash)], steps: [], reading: `raising ${money(v)}` };
    const alone = needHome(book).positions.filter((x) => x.value >= need).map((x) => `${near(need / priced(x).price, 4)} ${x.symbol}`);
    return { headline: `You’d sell ${money(need)} of something: your ${money(cash)} in cash covers the rest of ${money(v)}. ${alone.length ? `At today’s prices that’s ${joinAnd(alone.slice(0, 5)).replace(/ and (?=[^ ]+ [A-Z.]+$)/, ' or ')}.` : 'No single holding is worth that much.'}${toCash ? '' : ` Keeping your cash, it’s all ${money(v)}.`}`, values: [usd('To sell', need), usd('Cash', cash), usd('In all', v)], steps: [`${money(v)} − ${money(cash)} in cash = ${money(need)}`], notes: ['Which one to sell is yours to choose. This is before any tax.'], reading: `raising ${money(v)}` };
  }
  if (v > p.value + 0.005) return { headline: `All your ${p.symbol} is worth ${money(p.value)}, ${money(v - p.value)} short of ${money(v)}.`, values: [usd(`${p.symbol} value`, p.value), usd('Short by', v - p.value)], steps: [`${money(v)} − ${money(p.value)} = ${money(v - p.value)}`], about: p.symbol, reading: `selling ${p.symbol} to get ${money(v)}` };
  const n = v / p.price; const r = costMaybe(book, p.symbol); const gain = r ? r2(v - n * r.averageCost) : null;
  return { headline: `Sell ${near(n, 4)} ${p.symbol} at today’s ${money(p.price)} to get ${money(v)}${gain == null ? '' : `, a ${gain < 0 ? 'loss' : 'gain'} of ${money(Math.abs(gain))} against your average cost`}. You’d keep ${near(p.quantity - n, 4)}, worth ${money(p.value - v)}.`, values: [num('Shares to sell', n), usd('Proceeds', v), num('Shares left', p.quantity - n), ...(gain == null ? [] : [usd('Gain', gain)])], steps: [`${money(v)} ÷ ${money(p.price)} = ${near(n, 4)}`], about: p.symbol, reading: `selling ${p.symbol} to get ${money(v)}` };
}

/** How far a holding, or all of them, is from the price where there's no gain and no loss. */
function toZeroGain(name, book) {
  if (name[0] !== '@') {
    const r = needAllReturns(book); const list = needHome(book).positions.filter((p) => name !== 'MARKET' || p.kind !== 'crypto');
    const value = list.reduce((n, p) => n + p.value, 0); const g = r.totalReturn; const need = (-g / value) * 100;
    if (!(value > 0)) throw new Decline('not-in-data', 'You don’t hold any stocks or ETFs.');
    if (g > value) return { headline: `Even at zero you’d be up overall: your gain, ${money(g)}, is more than the ${money(value)} they’re worth.`, values: [usd('Total return', g)], steps: [], source: asRead(book), reading: 'how far your holdings are from what you paid' };
    return { headline: g > 0 ? `${name === 'MARKET' ? 'If every stock and ETF you hold fell together, they’d' : 'Everything you hold would'} have to fall ${pct(-need)} (${money(g)}) before you’re down overall against what you paid.` : `You’re already down ${money(-g)} overall. It takes a rise of ${pct(need)} to break even.`, values: [per(g > 0 ? 'Fall' : 'Rise needed', need), usd('Total return', g)], steps: [`${money(Math.abs(g))} ÷ ${money(value)} = ${pct(Math.abs(need), 2)}`], source: asRead(book), reading: 'how far your holdings are from what you paid' };
  }
  const p = held1(name, book); const r = costOf(book, p.symbol); const need = (r.averageCost / p.price - 1) * 100;
  return { headline: `${money(r.averageCost)}: that’s your average cost on ${p.symbol}. ${need > 0 ? `It has to rise ${pct(need)} from today’s ${money(p.price)} for you to break even.` : `It would have to fall ${pct(-need)} from today’s ${money(p.price)} before you lose money on it.`} You’re ${r.totalReturn < 0 ? 'down' : 'up'} ${money(Math.abs(r.totalReturn))} on it now.`, values: [usd('Break-even price', r.averageCost), per(need > 0 ? 'Rise needed' : 'Fall', need), usd('Price now', p.price)], steps: [`${money(r.averageCost)} ÷ ${money(p.price)} − 1 = ${spct(need, 2)}`], first: true, source: asRead(book), about: p.symbol, reading: `the price where you neither gain nor lose on ${p.symbol}` };
}

/** How much of what something is worth is gain, and how much was paid. */
function gainIn(name, book) {
  if (name[0] === '@') { const p = held1(name, book); const r = costOf(book, p.symbol); const g = r2(p.value - r.cost); return { headline: g > 0 ? `${money(g)} of your ${money(p.value)} in ${p.symbol} is gain, ${pct((g / p.value) * 100)} of it. The other ${money(r.cost)} is what you paid.` : `None of it: your ${p.symbol} is worth ${money(p.value)}, ${money(-g)} less than the ${money(r.cost)} you paid.`, values: [usd('Gain', g), usd('Paid', r.cost), per('Gain share', (g / p.value) * 100)], steps: [`${money(p.value)} − ${money(r.cost)} = ${signed(g)}`], source: asRead(book), about: p.symbol, reading: `how much of your ${p.symbol} is gain` }; }
  const r = needAllReturns(book); const g = r.totalReturn; const { value } = account(book); const cost = r2(r.rows.reduce((n, x) => n + x.cost, 0));
  return { headline: g > 0 ? `${money(g)} of your ${money(value)} is gain, ${pct((g / value) * 100)} of it. You paid ${money(cost)} for what you hold, and the rest is cash.` : `None of it: you’re down ${money(-g)} on what you hold.`, values: [usd('Gain', g), usd('Paid', cost), per('Gain share', (g / value) * 100)], steps: [`Worth now less what you paid, added up over your holdings: ${signed(g)}`], notes: ['On what you hold now. Dividends and past sales aren’t counted.'], source: asRead(book), reading: 'how much of your account is gain' };
}

/** How far the account is from a sum, in dollars and percent. */
function wayTo(v, book) {
  const { value } = account(book); const part = (value / v) * 100;
  return { headline: value >= v ? `You’re past it: your account is worth ${money(value)}, ${money(value - v)} over ${money(v)}.` : `You’re ${pct(part)} of the way to ${money(v)}: ${money(v - value)} to go from ${money(value)}, a rise of ${pct((v / value - 1) * 100)}.`, values: [per('Of the way', part), usd(value >= v ? 'Over by' : 'To go', Math.abs(v - value))], steps: [`${money(value)} ÷ ${money(v)} = ${pct(part, 2)}`], reading: `how far your account is from ${money(v)}` };
}

const LOSS = '(?:break ?even|BACK|zero (?:gain|gains|profit|return)|no (?:gain|profit)|(?:start )?(?:to )?(?:lose|losing) money|stop (?:lose|losing)|before(?: start)? (?:lose|losing)|get money back|get back whole|be whole|even|start losing|in red|down|become loss|loss|not lose money|make money|making money|cushion|underwater|negative|still (?:up|in profit|in green|make money))';
/** Each form: { when: matches the core or null, run }. The first that matches everything answers. */
function solve(s, book) {
  // A yes or no question: only "is most of my account gains" is one of these forms.
  if (/^(?:is|are|am|do|does|will|did|has) /.test(s) && !/^do i have enough/.test(s) && !/^(?:is|are) .*\b(?:gains|profit)$/.test(s)) return null;
  const c = core(s);
  const names = [...new Set([...s.matchAll(/@[^\s,]+/g)].map((m) => m[0]))];
  const n1 = names.length === 1 ? names[0] : null;
  let m;

  // ---- A price some way off ----
  const bare = !/\b(?:what|price|stop|limit|MUCH|how|PRICE|profit)\b/.test(s);
  const o = /\bif\b.*\b(?:buy|sell|BUY|SELL)\b/.test(s) ? '' : c.replace(/\b(?:trailing stop|stop loss|stop order|stop|trailing|limit BUY|limit SELL|limit order|limit|number|order|take profit|profit target|target|set|put|at|where|current|today’s|market|its|PRICE|price|exit|sell order|buy order|level|equal|come out to|from|should|SELL|gives?|lock|triggers?|go off|get hit)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if ((m = o.match(new RegExp(`^([%$~])${V} (below|under|off|less than|down|above|over|up|on top of|higher than|lower than|more than)(?: of)? (PAIDFOR )?${S1}$`)) ?? o.match(new RegExp(`^${S1} ([%$~])${V} (below|under|off|less than|lower|down|above|over|higher|more|up)( PAIDFOR)?$`)))) {
    const [mark, v, way, paid, name] = m[1][0] === '@' ? [m[2], m[3], m[4], m[5], m[1]] : [m[1], m[2], m[3], m[4], m[5]];
    if (bare && !/below|under|above|over/.test(way)) return null;
    if (mark === '%' || (mark === '~' && Number(v) < 100 && !/MANY|MUCH/.test(s)) || /PRICE|price|stop|limit/.test(s)) return offset(held1(name, book), Number(v), mark, /above|over|up|top|high|more/.test(way), !!paid, book);
  }
  if (!bare && (m = o.match(new RegExp(`^(PAIDFOR )?${S1} (minus|less|plus) ([%$])${V}$`)))) return offset(held1(m[2], book), Number(m[5]), m[4], m[3] === 'plus', !!m[1], book);
  if (/\bstop|trailing/.test(s) && (m = o.match(new RegExp(`^(?:of )?%${V} (?:on|for) ${S1}$`)) ?? o.match(new RegExp(`^()${S1} %${V}$`)))) { const v = Number(m[1] || m[3]); return offset(held1(m[2], book), v, '%', false, false, book); }
  if (/\bprice|PRICE\b|\bstop\b/.test(s) && (m = o.match(new RegExp(`^(?:be )?(?:for )?${S1}(?: be)?(?: (?:after|with))? (UP|DN) ${V}$`)))) return offset(held1(m[1], book), Number(m[3]), '%', m[2] === 'UP', false, book);

  if (n1 && (m = c.match(/\bPROFIT ([\d.]+)/)) && count(c, /[$~#%]\d|PROFIT/g) === 1 && only(c.replace(m[0], ' '), 'MUCH how high far more go rise climb up be want price PRICE at sell SELL to for in lock need have give gives get gets make target which where hit PUT limit order set')) {
    const p = held1(n1, book); const v1 = Number(m[1]); const { averageCost: a } = costOf(book, p.symbol); const at = a * (1 + v1 / 100); const d = (at / p.price - 1) * 100;
    return { headline: `${money(at)}: that’s ${pct(v1, Number.isInteger(v1) ? 0 : 1)} over the ${money(a)} you paid on average for ${p.symbol}. ${d > 0 ? `It has to rise ${pct(d)} from today’s ${money(p.price)}.` : `It’s past that now, at ${money(p.price)}.`} Counting from today’s price instead, it’s ${money(p.price * (1 + v1 / 100))}.`, values: [usd('Price', at), per('Rise needed', d), usd('From today’s price', p.price * (1 + v1 / 100))], steps: [`${money(a)} × ${qty(1 + v1 / 100)} = ${money(at)}`], first: true, source: asRead(book), about: p.symbol, reading: `the price where you’re up ${v1}% on ${p.symbol}` };
  }
  // "A 3% move in VOO", "every dollar NVDA goes up": worth the same either way.
  if (!(names.length > 1 && !/%/.test(c)) && (m = c.replace(/\b(?:each|every|for|MUCH|make or lose|make|lose|or|to|cost|mean|means|percent)\b/g, (x) => (x === 'percent' && /\b(?:each|every) percent\b/.test(c) ? '%1' : ' ')).replace(/\s+/g, ' ').trim().match(new RegExp(`^(?:([%$~])${V}(?: (?:move|change|swing|point move))? (?:in|on|of)? ?(${WHO})(?: (?:goes up|moves|move|goes down|changes|rises|falls|drops))?|(${WHO}) (?:moves|swings|changes)(?: by)? ([%$])${V})$`))) && /\b(?:move|moves|swing|swings|change|changes|each|every)\b/.test(s)) {
    const [mark, v1, name] = m[4] ? [m[5], Number(m[6]), m[4]] : [m[1], Number(m[2]), m[3]];
    const list = /^@/.test(name) ? names.map((x) => held1(x, book)) : needHome(book).positions.filter((p) => (name[0] === '&' ? p.kind === KIND[name.slice(1)] : name !== 'MARKET' || p.kind !== 'crypto'));
    if (!list.length || (mark !== '%' && list.length > 1)) return null;
    const base = name === 'ACCOUNT' ? account(book).value : list.reduce((n, p) => n + p.value, 0); const d = mark === '%' ? (base * v1) / 100 : v1 * list[0].quantity;
    const label = /^@/.test(name) ? joinAnd(list.map((p) => p.symbol)) : name === 'MARKET' ? 'every stock and ETF you hold' : name === 'ACCOUNT' ? 'your account' : name[0] === '&' ? `your ${groupWord(name.slice(1), 'individual')}` : 'everything you hold';
    return { headline: `A move of ${mark === '%' ? pct(v1, Number.isInteger(v1) ? 0 : 2) : `${money(v1)} a share`} in ${label} is ${money(d)} for you, up or down.`, values: [usd('Move', d), usd('Worth now', base)], steps: [mark === '%' ? `${money(base)} × ${pct(v1, 2)} = ${money(d)}` : `${qty(list[0].quantity)} × ${money(v1)} = ${money(d)}`], reading: `what a move in ${label} means for you` };
  }
  if (n1 && /^(?:ACCOUNT|PORTFOLIO)(?: (?:be|look like|look))?(?: be)? without @\S+$/.test(c)) {
    const p = held1(n1, book); const { value: total } = account(book); const left = r2(total - p.value);
    return { headline: `Without your ${p.symbol} (${money(p.value)}), your account would be ${money(left)}. ${p.symbol} is ${pct((p.value / total) * 100)} of it now.`, values: [usd('Account without it', left), usd(p.symbol, p.value)], steps: [`${money(total)} − ${money(p.value)} = ${money(left)}`], about: p.symbol, reading: `your account without ${p.symbol}` };
  }
  if (n1 && (m = c.replace(/TO (\d[\d.]*)/, 'to ~$1').match(/(?:\bfor|@\S+)(?: (?:position|holding|stake|all of|total))+(?: (?:to|be|hit|reach|at))* [$~]([\d.]+)$/)) && /\bprice|PRICE|how high|where\b/.test(s) && count(c, /[$~#%]\d|TO \d/g) === 1 && only(c.replace(/TO (\d[\d.]*)/, 'to ~$1'), 'price PRICE should hit need to go be at for position holding stake all of total reach how high where')) {
    const p = held1(n1, book); const v1 = Number(m[1]); const at = v1 / p.quantity; const d = (at / p.price - 1) * 100;
    return { headline: `At ${money(at)} ${each1(p)}, your ${qty(p.quantity)} ${p.symbol} are worth ${money(v1)}: a ${d < 0 ? 'fall' : 'rise'} of ${pct(Math.abs(d))} from today’s ${money(p.price)}.`, values: [usd('Price needed', at), per('Change needed', d)], steps: [`${money(v1)} ÷ ${qty(p.quantity)} = ${money(at)}`], about: p.symbol, reading: `the price that makes your ${p.symbol} worth ${money(v1)}` };
  }
  // "I put 5,000 in and it goes up 15%": whatever it's in.
  if (!names.length && (m = c.match(/^(?:PUT|ADD|have|BUY|invest)? ?[$~]([\d.]+)(?: (?:in|into|something|stock|to|invested))*((?: (?:UP|DN) [\d.]+)+)(?: (?:MUCH|have|get|make|lose|left|gain|now|total|worth|end with|for))*$/)) && !/MARKET|EVERYTHING|ACCOUNT|PORTFOLIO/.test(s)) {
    const v1 = Number(m[1]); const moves = [...m[2].matchAll(/(UP|DN) ([\d.]+)/g)].map((x) => (x[1] === 'UP' ? 1 : -1) * Number(x[2])); const end = moves.reduce((n, x) => n * (1 + x / 100), v1); const d = r2(end - v1);
    if (moves.every((x) => x >= -100)) return { headline: `${money(v1)} would be ${money(end)}: ${d < 0 ? `${money(-d)} less` : `${money(d)} more`}.`, values: [usd('Then', end), usd('Change', d)], steps: [`${money(v1)}${moves.map((x) => ` × ${qty(1 + x / 100)}`).join('')} = ${money(end)}`], reading: `${money(v1)} moving by ${moves.map((x) => spct(x)).join(' then ')}` };
  }
  // "How high does VOO need to go for my account to be 70k".
  if (n1 && /\b(?:ACCOUNT|PORTFOLIO)\b/.test(c) && (m = c.replace(/TO (\d[\d.]*)/, 'to ~$1').match(/[$~]([\d.]+)/)) && count(c, /[$~#%]\d|TO \d/g) === 1 && !/%/.test(c) && /\bfor (?:ACCOUNT|PORTFOLIO) (?:to |TO|be |hit |reach )/.test(c)
    && only(c.replace(/TO (\d[\d.]*)/, 'to ~$1'), 'how high low far MUCH need to go rise climb up down fall for ACCOUNT PORTFOLIO be hit reach at price PRICE have get')) {
    const p = held1(n1, book); const { value: total } = account(book); const g1 = Number(m[1]); const at = p.price + (g1 - total) / p.quantity; const d = (at / p.price - 1) * 100;
    if (at < 0) return { headline: `${p.symbol} alone can’t bring your account down to ${money(g1)}: all of it is worth ${money(p.value)}.`, values: [usd(p.symbol, p.value)], steps: [], reading: 'the price that brings your account there' };
    return { headline: `${p.symbol} has to ${d < 0 ? 'fall' : 'rise'} ${pct(Math.abs(d))}, from ${money(p.price)} to ${money(at)}, for your account to be worth ${money(g1)}.`, values: [per(d < 0 ? 'Fall needed' : 'Rise needed', d), usd('Price needed', at)], steps: [`(${money(g1)} − ${money(total)}) ÷ ${qty(p.quantity)} = ${signed((g1 - total) / p.quantity)} a share`], notes: ['With everything else staying the same.'], about: p.symbol, reading: `the ${p.symbol} price that brings your account to ${money(g1)}` };
  }

  // ---- A part of something ----
  const q = (/\brisk/.test(c) ? c.replace(/\b(?:max|most|lose|at|per trade|on trade)\b/g, ' ') : c).replace(/\b(?:risk|risking|position size|position|size|sized|stake|MUCH|MANY|in|fee on|equal|come out|translate to|mean|amount to|only)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if ((m = q.match(/^%([\d.]+)(?: of| on| for| in)?(?: (ACCOUNT|PORTFOLIO|cash|buying power|EVERYTHING|holdings|@\S+|&\S+))?$/)) && (m[2] || /\b(?:position|risk)/.test(s)) && !/\b(?:which|did)\b/.test(s)) {
    const v = Number(m[1]); const what = m[2] ?? 'ACCOUNT'; let base; let name; let p = null;
    if (/cash|buying/.test(what)) [base, name] = [needCash(book), 'cash'];
    else if (what[0] === '@') { p = held1(what, book); [base, name] = [p.value, p.symbol]; }
    else if (what[0] === '&') { base = needHome(book).positions.filter((x) => x.kind === KIND[what.slice(1)]).reduce((n, x) => n + x.value, 0); name = groupWord(what.slice(1), 'individual'); }
    else if (/holdings/.test(what)) [base, name] = [needHome(book).positions.reduce((n, x) => n + x.value, 0), 'holdings'];
    else [base, name] = [account(book).value, 'account'];
    return { headline: `${pct(v, Number.isInteger(v) ? 0 : 1)} of your ${name} is ${money((base * v) / 100)}${p ? `, ${near((p.quantity * v) / 100)} shares` : ''}.`, values: [usd('Amount', (base * v) / 100), usd('Of', base)], steps: [`${money(base)} × ${pct(v, 2)} = ${money((base * v) / 100)}`], first: /position/.test(s), reading: `${v}% of your ${name}` };
  }
  if ((m = c.match(new RegExp(`^(?:MANY|MUCH) ${S1}(?: BUY)?(?: for)? %${V}(?: position)?(?: of)?(?: (?:ACCOUNT|PORTFOLIO))?$`)) ?? c.match(new RegExp(`^()()%${V} of (?:ACCOUNT|PORTFOLIO) (?:MANY) ${S1}$`)))) {
    const p = held1(m[1] || m[4], book); const v = Number(m[2] || m[3]); const d = (account(book).value * v) / 100;
    return { headline: `${pct(v, Number.isInteger(v) ? 0 : 1)} of your account is ${money(d)}: ${near(d / p.price)} ${p.symbol} at today’s ${money(p.price)}. You have ${qty(p.quantity)}.`, values: [usd('Amount', d), num('Shares', d / p.price), num('Shares now', p.quantity)], steps: [`${money(account(book).value)} × ${pct(v, 2)} = ${money(d)}`, `÷ ${money(p.price)} = ${near(d / p.price)}`], about: p.symbol, reading: `${v}% of your account in ${p.symbol}` };
  }
  if (n1 && /MANY|MUCH|^BUY enough |^(?:get|bring|cut|reduce|trim|lower) /.test(c) && (m = c.match(/%([\d.]+) of (?:ACCOUNT|PORTFOLIO)/) ?? (/\b(?:hold|have|own|need|BUY)\b/.test(c) ? c.match(/\bbe %([\d.]+)$/) : null)) && count(c, /[$~#%]\d/g) === 1 && !/SELL/.test(c) && only(c.replace(m[0], ' '), 'MANY MUCH more need to make BUY PUT get be for up until reach have at want hold own bring cut reduce trim lower down for enough') && /\b(?:to|make|be|until|reach|at)\b/.test(c)) return toShare(held1(n1, book), Number(m[1]), book);

  // "What percent of my account is 5000".
  if (!names.length && (m = moneyIn(c)) && /\b(?:percent|%|percentage|share|part|fraction|portion|MUCH) of (?:ACCOUNT|PORTFOLIO)\b/.test(c) && only(c, 'share part fraction portion percent % percentage MUCH of ACCOUNT PORTFOLIO') && /^[$~]\d|[$~]\d\S*$/.test(c)) {
    const { value: total } = account(book); const x = (m / total) * 100;
    return { headline: `${money(m)} is ${pct(x)} of your account, ${money(total)}.`, values: [per('Share', x), usd('Account', total)], steps: [`${money(m)} ÷ ${money(total)} = ${pct(x, 2)}`], reading: `${money(m)} as a share of your account` };
  }
  // "Buy 10 at 150 and sell at 200": the difference, whoever's shares they are.
  if (names.length < 2 && (m = c.match(new RegExp(`^BUY ([#~$])${V}(?: more)?(?: of)?(?: @\\S+)? TO ${V} SELL(?: (?:them|all|those|@\\S+))? TO ${V}(?: (?:MUCH|profit|gain|make|lose|loss|get|p/l|pnl|pl|to))*$`)))) {
    const [, mark, n, a, b] = [m[0], m[1], ...m.slice(2).map(Number)]; const shares = mark === '$' ? n / a : n; const d = r2(shares * (b - a));
    if (a > 0) return { headline: `Buying ${near(shares)} at ${money(a)} and selling at ${money(b)} ${d < 0 ? 'loses' : 'makes'} ${money(Math.abs(d))} (${spct((b / a - 1) * 100)}): ${money(shares * a)} in, ${money(shares * b)} out.`, values: [usd('Gain', d), per('Gain', (b / a - 1) * 100), usd('Cost', shares * a), usd('Proceeds', shares * b)], steps: [`${near(shares)} × (${money(b)} − ${money(a)}) = ${signed(d)}`], notes: ['Before any tax.'], reading: 'buying at one price and selling at another' };
  }
  // "What price do I need to sell NVDA at to make 1000", "how much NVDA to sell to make 1000 profit".
  if (n1 && (m = moneyIn(c)) && /\bSELL\b/.test(c) && !/\bif i SELL\b/.test(s) && /\b(?:make|profit|gain|lock)\b/.test(c) && only(c, 'price PRICE at to need sell SELL for make profit gain lock in of where want MUCH MANY BUY what')) {
    const p = held1(n1, book); const r = costOf(book, p.symbol); const each = p.price - r.averageCost;
    if (/\bprice|PRICE|where\b/.test(c)) { const at = (r.cost + m) / r.shares; const d = (at / p.price - 1) * 100; return { headline: `At ${money(at)}, selling all ${qty(p.quantity)} ${p.symbol} makes ${money(m)} over what you paid.${d < 0 ? ` It’s above that now, at ${money(p.price)}: selling today makes ${money(r.totalReturn)}.` : ` It has to rise ${pct(d)} from today’s ${money(p.price)}.`}`, values: [usd('Price', at), per('From today’s price', d)], steps: [`(${money(r.cost)} + ${money(m)}) ÷ ${qty(r.shares)} = ${money(at)}`], source: asRead(book), about: p.symbol, reading: `the price that makes ${money(m)} on ${p.symbol}` }; }
    if (each <= 0) return { headline: `Selling ${p.symbol} today makes no profit: it’s at ${money(p.price)} and you paid ${money(r.averageCost)} on average.`, values: [usd('Gain a share', each)], steps: [], about: p.symbol, reading: `making ${money(m)} on ${p.symbol}` };
    const n = m / each; if (n > p.quantity) return { headline: `Selling all your ${p.symbol} makes ${money(r.totalReturn)}, ${money(m - r.totalReturn)} short of ${money(m)}.`, values: [usd('Gain', r.totalReturn)], steps: [], about: p.symbol, reading: `making ${money(m)} on ${p.symbol}` };
    return { headline: `Sell ${near(n, 4)} ${p.symbol} to make ${money(m)}: each is ${money(each)} over your average cost. That brings in ${money(n * p.price)}, and you’d keep ${near(p.quantity - n, 4)}.`, values: [num('Shares to sell', n), usd('Proceeds', n * p.price), num('Shares left', p.quantity - n)], steps: [`${money(p.price)} − ${money(r.averageCost)} = ${money(each)}`, `${money(m)} ÷ ${money(each)} = ${near(n, 4)}`], source: asRead(book), about: p.symbol, reading: `making ${money(m)} on ${p.symbol}` };
  }

  const shared = split(c, book);
  if (shared) return shared;

  // ---- Keeping some cash ----
  const k = c.replace(new RegExp(`\\b(?:keep|keeping|hold(?:ing)? on ?to|hold(?:ing)? back|leave|leaving|save|saving|hold back|holding back|still have|set aside|setting aside|minus|less|have left|(?:leave|leaving|keep) (?:myself|me)|except(?: for)?|all but|but|everything but|EVERYTHING but|minus)(?: at least)? (?:${M}|%(50) of|half)(?: (?:cushion|buffer|reserve))?(?: (?:of|in|as))?(?: cash)?(?: for (?!@)[a-z]+)?`), (_, v, h) => ` KEEP${h || !v ? 'half' : v} `).replace(/\s+/g, ' ').trim();
  if ((m = k.match(/KEEP(\S+)/)) && !/[$~#%]\d|SELL/.test(k)) {
    const rest = k.replace(/KEEP\S+/, ' ');
    if (names.length < 2 && only(rest, 'MANY MUCH need use BUY PUT spend all put rest of cash in into with to on EVERYTHING and other half invest get PUT buying power left have go goes for still')) {
      const cash = needCash(book); const keep = m[1] === 'half' ? cash / 2 : Number(m[1]); const free = r2(cash - keep);
      if (free <= 0) return { headline: `Nothing: you have ${money(cash)} in cash, and you’d keep ${money(keep)} of it.`, values: [usd('To invest', 0), usd('Cash', cash)], steps: [], reading: `keeping ${money(keep)} in cash` };
      if (!n1) return /MUCH|PUT/.test(rest) ? { headline: `Keeping ${money(keep)} of your ${money(cash)} in cash leaves ${money(free)} to invest.`, values: [usd('To invest', free), usd('Cash', cash)], steps: [`${money(cash)} − ${money(keep)} = ${money(free)}`], reading: `keeping ${money(keep)} in cash` } : null;
      const b = buys(held1(n1, book), free);
      return { ...b, first: true, headline: `Keeping ${money(keep)} of your ${money(cash)} in cash, the other ${b.headline}`, steps: [`${money(cash)} − ${money(keep)} = ${money(free)}`, ...b.steps] };
    }
  }

  // ---- Selling down to a number ----
  if (n1 && (m = c.replace(/\bTO ([\d.]+)/, 'to ~$1').match(new RegExp(`^(?:MANY |MUCH )?(?:need (?:to )?)?SELL (?:down )?${S1}(?: down)? (?:until|till|to|so)(?: (?:have|own|hold|left with|at|get to|to|down to|only|just))* [#~]${V}(?: left)?(?: (?:MANY|MUCH|cash|get|left))*$`)))) {
    const p = held1(n1, book); const keep = Number(m[2]); const n = p.quantity - keep; if (n <= 0) return { headline: `You have ${qty(p.quantity)} ${p.symbol}, so there’s nothing to sell to get to ${qty(keep)}.`, values: [num('Shares to sell', 0)], steps: [], about: p.symbol, reading: `selling down to ${qty(keep)}` };
    const r = costMaybe(book, p.symbol); const got = r2(n * p.price); const g = r ? r2(got - n * r.averageCost) : null;
    return { headline: `Sell ${near(n)} ${p.symbol} to have ${near(keep)} left. That brings in ${money(got)} at today’s ${money(p.price)}${g == null ? '' : `, a ${g < 0 ? 'loss' : 'gain'} of ${money(Math.abs(g))} against your average cost`}.`, values: [num('Shares to sell', n), usd('Proceeds', got), ...(g == null ? [] : [usd('Gain', g)])], steps: [`${qty(p.quantity)} − ${near(keep)} = ${near(n)}`, `× ${money(p.price)} = ${money(got)}`], about: p.symbol, reading: `selling ${p.symbol} down to ${qty(keep)}` };
  }

  // ---- Raising a sum ----
  const v = moneyIn(c.replace(/TO (\d[\d.]*)/, 'to ~$1'));
  if (v && /\bSELL\b/.test(c) && names.length < 2 && !/\b(?:should|sold|if)\b/.test(c) && !(/TO/.test(s) && /\b(?:if|when|once)\b/.test(s))) {
    const t = c.replace(/TO (\d[\d.]*)/, 'to ~$1');
    if (/\bcash\b/.test(t) && /\b(?:have|get to|to have)\b/.test(t) && !n1 && only(t, 'MUCH MANY need to SELL have in cash of get for how SELL to')) return raise(null, v, book, true);
    if (/[$~]\d/.test(t) && !/SELL(?: \w+)* [$~]\d/.test(t.replace(/SELL (?:\S+ )?(?:for|to|raise|need|get|to get)\b.*/, 'SELL')) && /\b(?:to|for|need|TAKE|out|raise|get|cover)\b/.test(t) && (n1 || /MUCH|need|SELL to/.test(t)) && /\b(?:raise|get|BUY|need|TAKE|for|free|cover|pay|have|make|bring|ADD|out|raising)\b/.test(t) && (n1 ? /MANY|MUCH|enough|need|raise|TAKE|free|cover|pay/.test(t) : true) && only(t, 'MUCH MANY need needed to SELL have in cash of get for raise raising free up cover pay TAKE out enough from bring BUY make withdraw ADD more') && !/BUY [$~#@]\S+ @|BUY @/.test(t)) return raise(n1 && held1(n1, book), v, book);
  }
  if (v && !n1 && !names.length && /^(?:want |need )?(?:have )?[$~]\d\S* (?:in|of) cash MUCH need (?:to )?SELL$/.test(c)) return raise(null, v, book, true);
  if (n1 && v && /^(?:MANY|MUCH) @\S+ (?:gets?|raises?|makes) [$~][\d.]+(?: cash)?$/.test(c)) return raise(held1(n1, book), v, book);
  if (n1 && v && /^(?:MANY|MUCH) @\S+ (?:need )?(?:to )?TAKE [$~][\d.]+$/.test(c)) return raise(held1(n1, book), v, book);
  if (n1 && v && (m = c.match(new RegExp(`^(?:raise|raising|need|get|free up) ${M} (?:cash )?(?:out )?(?:from|of|out of|by) (?:SELL )?${S1}(?: (?:MANY|MUCH)(?: need)?(?: to)?(?: SELL)?)?$`)))) return raise(held1(n1, book), v, book);

  if ((m = c.match(new RegExp(`^TAKE ${M} without (?:SELL|touching) (?:any )?(?:of )?(@\\S+|anything|EVERYTHING|&\\S+)$`)))) {
    const cash = needCash(book); const sum = Number(m[1]); const list = needHome(book).positions; const kept = m[2][0] === '@' ? [held1(m[2], book)] : m[2][0] === '&' ? list.filter((p) => p.kind === KIND[m[2].slice(1)]) : list;
    const rest = r2(list.filter((p) => !kept.some((x) => x.symbol === p.symbol)).reduce((n, p) => n + p.value, 0)); const free = r2(cash + rest); const names1 = m[2][0] === '@' ? kept[0].symbol : m[2][0] === '&' ? `your ${groupWord(m[2].slice(1), 'individual')}` : 'anything';
    return { headline: `${sum <= free ? 'Yes' : 'No'}: without selling ${names1}, you have ${money(cash)} in cash${rest ? ` and ${money(rest)} in other holdings, ${money(free)} in all` : ''}. ${sum <= cash ? 'The cash alone covers it.' : sum <= free ? `You’d sell ${money(sum - cash)} of the others.` : `That’s ${money(sum - free)} short of ${money(sum)}.`}`, values: [usd('Available', free), usd('Cash', cash), usd('To sell', Math.max(0, sum - cash))], steps: [`${money(cash)} + ${money(rest)} = ${money(free)}`], reading: `taking out ${money(sum)} without selling ${names1}` };
  }

  // ---- What money buys ----
  if (n1 && v && !/TO|PAIDFOR|PRICE|BACK|UP |DN /.test(c)) {
    if (new RegExp(`^(?:(?:MANY|MUCH) ${S1}(?: BUY| get| afford)?(?: for| with)? ${M}(?: buy| BUY| get)?|(?:with |for |have |got |BUY |PUT |need )?${M}(?: cash| spend| to spend| PUT)? (?:MANY|MUCH) ${S1}(?: that| BUY| get| for that| afford)?|BUY ${S1} (?:with|for|using) ${M}(?: MANY| MUCH)?|(?:spend |PUT |have )?${M} (?:buy|BUY|get|gets)(?: in| of)? ${S1}|MANY ${S1} (?:PUT|spend) ${M}|(?:PUT )?${M} (?:of|in|into) ${S1}(?: MANY)?)$`).test(c)) return buys(held1(n1, book), v);
  }
  if (n1 && (/^(?:MANY|MUCH) @\S+ (?:all )?cash (?:BUY|buy|get|afford|cover)$/.test(c) || /^(?:max|most|maximum|highest|largest)(?: (?:number|amount))?(?: of)?(?: MANY| MUCH)? ?@\S+(?: (?:BUY|afford|get|with|all|cash|buying power|to|have))*$/.test(c) || /^(?:MANY|MUCH) @\S+ (?:BUY|afford|get)(?: right)? (?:with|for|using)(?: all)?(?: cash| buying power)$/.test(c) || /^(?:MANY|MUCH) @\S+ afford$/.test(c))) { const cash = needCash(book); if (!(cash > 0)) return { headline: 'You have no cash to buy with.', values: [num('Shares', 0)], steps: [], reading: 'what your cash buys' }; return buys(held1(n1, book), cash, `Your ${money(cash)} in cash`); }

  // ---- Up to an amount ----
  const goal = (/^BUY\b/.test(c) ? c.replace(/PAIDFOR (@\S+)$/, '$1') : c).replace(/\b(?:even|make|top up|top)\b/g, (x) => (x === 'make' ? 'have' : ' ')).replace(/\s+/g, ' ').replace(/\b(?:get|bring|build|take) (@\S+) TO/, 'get $1 to TO')
    .replace(/\bTO ([\d.]+)/, 'to ~$1');
  // "How far is NVDA from $200" is about its share price: see holding-goal.
  if (n1 && !/\bhow (?:far|close) (?:is|are) @\S+ (?:from|to|off) (?:TO )?[$~]?\d/.test(s) && !(/\bhow (?:far|close)\b/.test(s) && !/\b(?:have|own|hold|owning|having)\b|[$#]\d/.test(s)) && /MANY|MUCH|need|how far|BUY up to/.test(goal) && (m = [...goal.matchAll(/([$~#])([\d.]+)/g)]).length === 1 && !/%|SELL|PRICE|PAIDFOR|UP |DN |^have [#]| if /.test(`${goal}${/\bif\b/.test(s) && /TO/.test(s) && !/need/.test(s) ? ' if ' : ''}`)
    && !/@\S+ (?:need|needs|has|have)\b/.test(s.replace(/\b(?:do|would|will|must|should) i need|\bi need/g, '')) && /(?:\b(?:have|own|hold|until|reach|want|from|be|at|for)(?: up)?(?: to)? [$~#]\d|\bto [$~#]\d|\bneed [$~#]\d.*\bmore\b)/.test(goal) && !/[$~#]\d\S* more\b/.test(goal) && only(goal.replace(/\bhow far\b/, 'MUCH').replace(/\bMUCH (?:should|must)\b/, 'MUCH'), 'MUCH MANY more need to BUY have own hold get until reach hit want from in of up be total ADD PUT with position at away extra for how many cost total')
    && (/\b(?:more|need|have|own|hold|want|until|up|from)\b|TO|to get|get @|to #/.test(goal))) return upTo(held1(n1, book), m[0][1], Number(m[0][2]), book);

  // ---- Where there's no gain and no loss ----
  if (!/\bwhen (?:will|do i|would)\b(?!.*los)/.test(s) && !(/BACK/.test(c) && /\b(?:if|when|once)\b/.test(s)) && (n1 || (!names.length && /MARKET|EVERYTHING|PORTFOLIO|ACCOUNT|overall|stocks/.test(c))) && !/[$~#%]\d|TO \d|UP \d|DN \d/.test(c) && new RegExp(`\\b${LOSS}\\b`).test(c)
    && /MUCH|\bwhere\b|\bhow (?:far|low|high)|\bPRICE|\bprice|\bwhen\b|\bpoint\b|cushion|room|percent|\blow\b|\bhit\b/.test(`${s} ${c}`)
    && only(c.replace(/\bfor to\b/, 'for'), `MUCH has where percent till is room buffer stop wiggle back whole fall falling and up profit green how far low high PRICE price at when point fall falls drop drops go goes rise climb gain hit need to have for before until till ${'break even breakeven BACK zero gains profit return no start lose losing money in red down up become becomes loss on not make making cushion underwater negative of from be start get overall MARKET EVERYTHING PORTFOLIO ACCOUNT all under where into still even be'}`)) return toZeroGain(n1 ?? (/MARKET/.test(c) ? 'MARKET' : 'EVERYTHING'), book);
  if (n1 && !/\bif\b/.test(s) && /^(?:MUCH )?(?:how )?(?:far )?@\S+ (?:need |has )?(?:to )?(?:UP|up|go up|rise)?(?: MUCH)?(?: need)?(?: to)? ?(?:get|go|come)? ?(?:BACK|back)$/.test(c.replace(/\bneeds\b/, 'need'))) return toZeroGain(n1, book);

  // "I'm down 25%, what gain gets me back": the same money, so the rise is bigger than the fall.
  if ((m = c.match(/(?:\b(?:lost|lose|down|was down) %|\bDN )([\d.]+)/)) && count(c, /[$~#%]\d|(?:TO|UP|DN) \d/g) === 1 && names.length < 2 && /\b(?:need|needed|needs|takes?|have to|has to|what (?:gain|rise|return)|MUCH gain)\b/.test(s) && /\b(?:back|BACK|recover|even|make up)\b/.test(c) && !(n1 && /even|BACK/.test(c)) && Number(m[1]) < 100
    && only(c.replace(m[0], ' '), 'MUCH ACCOUNT PORTFOLIO MARKET EVERYTHING gain need needed take takes to get back BACK up go recover return rise percent % of for from break even all make how was till until where started same means after drop fall rise')) {
    const v1 = Number(m[1]); const need = (1 / (1 - v1 / 100) - 1) * 100;
    return { headline: `After a fall of ${pct(v1)}, it takes a rise of ${pct(need)} to get back to where it was.`, values: [per('Rise needed', need)], steps: [`1 ÷ (1 − ${pct(v1)}) − 1 = ${pct(need, 2)}`], notes: ['The rise is worked out on what is left, so it has to be bigger than the fall.'], first: true, reading: `getting back after a fall of ${v1}%` };
  }
  // "What would TSLA need to be for me to have doubled my money".
  if (n1 && (m = c.match(/\b(DOUBLE|TRIPLE)MONEY\b/)) && !/[$~#%]\d|(?:TO|UP|DN) \d/.test(c) && /\b(?:need|have to|has to|at|PRICE|price|MUCH|when|hit|be)\b/.test(s) && only(c.replace(m[0], ' '), 'more climb need to be for have at PRICE price hit go up rise MUCH when get before where on in of has')) {
    const p = held1(n1, book); const x = m[1] === 'DOUBLE' ? 2 : 3; const { averageCost: a } = costOf(book, p.symbol); const c1 = ((a * x) / p.price - 1) * 100;
    return { headline: c1 <= 0 ? `It’s there: ${p.symbol} is at ${money(p.price)}, over ${x === 2 ? 'twice' : 'three times'} the ${money(a)} you paid on average (${money(a * x)}).` : `${p.symbol} at ${money(a * x)} is ${x === 2 ? 'twice' : 'three times'} the ${money(a)} you paid on average: a rise of ${pct(c1)} from today’s ${money(p.price)}.`, values: [usd('Price', a * x), per('Rise needed', c1)], steps: [`${x} × ${money(a)} = ${money(a * x)}`], first: true, source: asRead(book), about: p.symbol, reading: `${x === 2 ? 'doubling' : 'tripling'} what you paid for ${p.symbol}` };
  }

  // ---- How much of it is gain ----
  const g = s.replace(/\b(?:the|my|own|that|this|it|there|pure|did|i|make|made|how|what|just|in|is|are|of|a|from|on|just|pure|only|part of|money)\b/g, (x) => (/^(?:make|made)$/.test(x) ? 'gains' : /^(?:own)$/.test(x) ? 'own' : ' ')).replace(/\s+/g, ' ').trim();
  if (/\b(?:gains?|profits?|gained|growth|appreciation)\b|\bmade\b|\bdid i make\b/.test(s) && (/\bMUCH(?: money)? (?:of|is|in)\b|\bMUCH @\S+ (?:is|are)\b|\b(?:split|part|fraction|portion) (?:of|between)\b|^of |^is most of/.test(s))) {
    const t = g.replace(/\b(?:MUCH|part|fraction|portion|gains?|profits?|gained|growth|appreciation|and|vs|versus|or|not|own|most|between|split|put|invested|ADD|PUT|contributed|balance|ACCOUNT|PORTFOLIO|EVERYTHING|actually|total)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const w = t.match(/^(?:[$~]([\d.]+))? ?(@\S+)?$/) ?? t.match(/^(@\S+) [$~]([\d.]+)$/);
    if (w) {
      const [sum, name] = w[1]?.[0] === '@' ? [w[2], w[1]] : [w[1], w[2]];
      const base = name ? held1(name, book).value : account(book).value;
      if ((!sum || Math.abs(Number(sum) / base - 1) < 0.05) && (sum || name || /ACCOUNT|PORTFOLIO|EVERYTHING|balance|\bmoney\b|what i put in/.test(s))) return gainIn(name ?? 'ALL', book);
    }
  }
  if (!names.length && /^(?:what )?(?:my )?(?:total )?(?:gains?|profits?|returns?) (?:as )?(?:a |in )?(?:percent|percentage|%) of (?:ACCOUNT|PORTFOLIO)$/.test(s)) return gainIn('ALL', book);
  // "VOO share price vs what I paid".
  if (n1 && /^(?:compare )?(?:PRICE )?(?:@\S+ )?(?:PRICE )?(?:vs|vs\.|versus|compared to|against|compared with|to) PAIDFOR(?: @\S+)?$|^(?:compare )?@\S+ PRICE (?:vs|versus|to|against|compared to) PAIDFOR$/.test(c)) {
    const p = held1(n1, book); const r = costOf(book, p.symbol); const d = r2(p.price - r.averageCost); const x = (p.price / r.averageCost - 1) * 100;
    return { headline: `${p.symbol} is at ${money(p.price)} and you paid ${money(r.averageCost)} on average: ${signed(d)} ${each1(p)} (${spct(x)}).`, values: [usd(`${p.symbol} price`, p.price), usd(`${p.symbol} average cost`, r.averageCost), usd('Difference a share', d), per('Difference', x)], steps: [`${money(p.price)} − ${money(r.averageCost)} = ${signed(d)}`], source: asRead(book), about: p.symbol, reading: `${p.symbol}’s price against what you paid` };
  }
  // "How close am I to 1 million", "percent of the way to 100k".
  const far = c.replace(/TO (\d[\d.]*)/, 'to ~$1');
  if (!names.length && moneyIn(far) && /\b(?:to|at) [$~]\d/.test(far) && !/BUY|SELL|PUT|ADD|TAKE/.test(far) && ((/\b(?:far|close|left)\b/.test(far) && only(far, 'left go how far close off away from to get getting reach ACCOUNT PORTFOLIO MUCH more')) || (/\b(?:return|gain|growth|percent)\b/.test(far) && only(far, 'be at up get gets getting to return gain growth percent need needed for reach ACCOUNT PORTFOLIO MUCH grow')))) return wayTo(moneyIn(far), book);
  if (!names.length && v && /^(?:how close (?:am |are )?(?:i |ACCOUNT )?(?:to|from)|(?:MUCH |what )?(?:percent|%|percentage)?(?: of)?(?: the)? way(?: am i)?(?: to| TO)|how (?:far|close) along)\b/.test(s) && only(far, 'how close to from percent % percentage of way ACCOUNT getting MUCH')) {
    return wayTo(v, book);
  }
  return null;
}

// ---- When to answer here --------------------------------------------------------------------------

/**
 * The answers so far (shown), or this file's own when they leave something
 * unanswered and it can read the whole question. read: readQuestion.
 */
export function orSuppose(shown, text, book, memory, read) {
  const all = shown.every((p) => p.status === 'answered');
  const q = read(text, book.quiet ?? book, memory);
  const s = say(q.raw ?? []);
  if (!s || (all && !MARKED.test(s))) return shown;
  // Tried on the side: what a calculation reads decides which warnings go with an answer.
  const seen = new Set();
  const view = new Proxy(book.quiet ?? book, { get: (b, k) => { seen.add(k); return b[k]; } });
  const part = (r) => [{ notes: [], steps: [], values: [], question: text, corrections: q.corrections, ...r }];
  try {
    if (!book.analysis) { if (all || !MARKED.test(s) || !vague(shown)) return shown; needHome(book); }
    const r = solve(s, view) ?? play(s, view, memory?.sym, q.lower.replace(/\bhad to\b/g, 'have to'));
    if (!r) return shown;
    if (all) {
      // Only a figure this reading is sure was asked for, and that wasn't given, replaces an answer.
      const must = r.first ? r.values.slice(0, 1) : r.must ?? [];
      const given = (v) => (v.strict ? shown.some((p) => p.headline.includes(money(Math.abs(v.v)))) : shown.some((p) => p.values.some((x) => x.unit === v.unit && (!r.first || Math.abs(Math.abs(x.v) - Math.abs(v.v)) < 0.006))));
      if (!must.length || must.every(given)) return shown;
    }
    for (const k of seen) void book[k];
    const { must, first, about, ...rest } = r;
    return part({ ...rest, status: 'answered', id: r.id ?? 'what-if-solve', memory: { sym: about ?? null, syms: null, group: null, text } });
  } catch (e) {
    if (!(e instanceof Decline)) throw e;
    if (e.code === 'skip') return shown;
    // A reason that names what is missing beats "I'm not sure what to work out".
    return !all && vague(shown) ? part({ status: 'declined', code: e.code, reason: e.message, id: 'what-if-solve', need: e.need ?? null }) : shown;
  }
}
const MARKED = /MONEY\b|\bfall\b.*\bstill\b|[$~#%]\d|\b(?:TO|UP|DN|LESS|PLUS) \d|\bBACK\b|\b(?:BUY|SELL|PUT|TAKE|ADD) /;
/** Whether the reasons given so far say nothing in particular. */
const vague = (shown) => shown.every((p) => p.status === 'declined' && !p.need && (p.code === 'unknown-words' || /^I’m not sure what to work out|^This part depends/.test(p.reason) || (p.code === 'advice' && /\b(?:how much|how many|what price|where|what number)\b.*\bshould\b/i.test(p.question ?? ''))));
