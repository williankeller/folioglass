// Puts questions about what happened in the words Ask's calculator reads: a
// period in shorthand ("nvda 1 month", "grew in 30 days"), money in and out
// ("did we take anything out"), and trades ("the last NVDA lot"). Like
// calc-phrase.js, a rule only matches where the meaning is certain, and what
// isn't matched stays as it was written. Pure functions, no browser APIs.

const N = '(\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)';
const UNIT = { d: 'day', w: 'week', wk: 'week', m: 'month', mo: 'month', y: 'year', yr: 'year' };
const unitOf = (u) => { const s = u.toLowerCase().replace(/s$/, ''); return UNIT[s] ?? s; };
/** "Last 3 months", "last month" as thirty days: the shape calc-time.js reads as counting back from today. */
const back = (n, u) => `the last ${/^(?:an?|one)$/i.test(n) ? 1 : n} ${unitOf(u)}${/^(?:an?|one|1)$/i.test(n) ? '' : 's'}`;

/** Asks about something that has already been: not a plan, a what-if or a usual amount. */
const HAPPENED = /\b(?:did|has|have|was|were|grew|grown|gained|increased|went|made|lost|growth|changed)\b/i;
const NOT_YET = /\b(?:will|if|would|can|could|should|might|do i|does|need|ever|average|avg|every|each|most|biggest|largest|best|worst|highest|lowest|longest)\b/i;

const LAST = '(last|latest|most recent|previous|first)';
const TRADE = '(buy|purchase|trade|sale|sell|order)';
/** One or two words that can name a holding. */
const NAME = '((?!(?:my|the|a|an|of|i|we|for|in|on|single|one)\\b)[a-z&.$-]+(?: (?!(?:my|the|a|an|of|i|we|for|in|on)\\b)[a-z&.-]+)?)';
const TOLD = /\b(?:dividends?|divs?|income|payouts?)\b/i;

const NOUN_OF = { bought: 'buy', purchased: 'buy', added: 'buy', buying: 'buy', adding: 'buy', sold: 'sale', selling: 'sale', traded: 'trade', trading: 'trade', deposited: 'deposit', withdrew: 'withdrawal' };

const RULES = [
  [/\bhow many (money|cash|dollars)\b/gi, 'how much $1'],

  [/\bhow many (?:percent|%)(?= )/gi, 'what percent'],
  [/\bhow'?d (?=(?:i|we|my|the|it|[a-z.]+) (?:do|go|perform|end|finish|close)\b)/gi, 'how did '],
  [/\bnet (?=(?:change|gain|gains|loss|losses|return|returns|move|result|p&l|pnl)\b)/gi, ''],
  [/\b(week|month|quarter|year) (?:over|on) \1\b(?: (change|growth|gains?|returns?|performance))?/gi, (_, u, what) => `${what ? `${what} ` : ''}this ${u} vs last ${u}`],
  [/\b(?:what|anything) happened (?=(?:on|in|last|this|yesterday|today|over|during|since) )(?!in my\b)(?!.*\b(?:to|with)\b)/gi, 'how did my account do '],
  [/^(\W*(?:so )?what)(?: all| else)? (?:did|have) (?:i|we) (?:do|done)(?= (?:on|last|this|yesterday|in|over|during|since)\b)(?!.*\b(?:account|portfolio)\b)/i, '$1 activity'],
  [/^(\W*)(?:everything|anything|all|whatever)(?: i (?:own|have|hold))?(?: that| which)? (went|goes|is|was|are|were|has gone|has been) (up|down)\b/i, '$1which holdings $2 $3'],
  // "How much lower am I than on Monday": down since then.
  [/\bhow much (lower|less|higher|more|further down|further up) (am i|are we|is (?:my )?[a-z.]+(?: account| portfolio| balance)?) than (?:(?:it|i|we) (?:was|were) )?(?:on |in |at )?(?=(?:the )?(?:last|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|start|beginning|end|\d|an?\b))/gi, (_, w, who) => `how much ${who} ${/lower|less|down/i.test(w) ? 'down' : 'up'} compared to `],
  [/\b(is|are|am) (.+?) (higher|worth more|lower|worth less|better off|worse off) than (?:(?:it|they|i|we) (?:was|were) )?(?:on |at )?(?=(?:the )?(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|start of|beginning of|end of|last (?:mon|tue|wed|thu|fri|sat|sun))[a-z]*\b)/gi, (w, v, who, x) => (/off$/i.test(x) ? w : `${v} ${who} ${/lower|less/i.test(x) ? 'down' : 'up'} compared to `)],
  [/\b(what|which (?:stocks?|holdings?|etfs?|funds?|one|positions?)|who) (?:has |have )?contributed (?:the )?most to my (gains?|growth|profits?|returns?|loss|losses|drop)\b/gi, (_, w, g) => `${w} ${/^(?:loss|drop)/i.test(g) ? 'hurt' : 'helped'} me the most`],
  [/\bhow far back (?:do|does|did|is|are|can) .*\b(?:go|goes|going|have|start|starts|reach|see|know)\b.*$/gi, 'how far back'],
  [/\bhow much (was|is) in there\b/gi, 'how much $1 in my account'],

  // ---- Periods ----
  // "How much has my account grown in 30 days", "in one month": counting back from today.
  [new RegExp(`\\b(?:in|over|for) (?:a period of )?${N} (days?|weeks?|months?|years?)(?=\\s*[?.!]*$| (?:for|on|of|with|did|has|have)\\b)`, 'gi'), (w, n, u, ...rest) => { const s = rest.at(-1); return HAPPENED.test(s) && !NOT_YET.test(s) && !(unitOf(u) === 'day' && /^(?:an?|one|1)$/i.test(n)) ? `in ${back(n, u)}` : w; }],
  [new RegExp(`^(\\W*(?:my )?(?:account|portfolio|total|overall|balance)?(?: |^)(?:growth|gains?|returns?|change|performance|p&l|pnl|profit)(?: (?:in|on|of) (?:my )?(?:account|portfolio))?) ${N} (days?|weeks?|months?|years?)(?=\\s*[?.!]*$)`, 'i'), (_, s, n, u) => `${s} in ${back(n, u)}`],
  [/^(\W*)(\d{1,2}) ?(d|w|m|mo|y|yr) (returns?|change|performance|gains?|p&l|pnl|growth|move)(?=\s*[?.!]*$)/i, (_, a, n, u, what) => `${a}${what} in ${back(n, u)}`],
  // "What did I start the month with", "where did we end November".
  [/\b(?:what|how much|where) did (?:i|we|my (?:account|balance|portfolio)|it) (start|begin|open|end|close|finish) (?:off )?(?:the )?((?:this |last )?(?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: 20\d\d)?)(?: (?:with|at|on))?(?=\s*[?.!]*$)/gi, (_, v, p) => `how much did i have at the ${/^(?:start|begin|open)/i.test(v) ? 'start' : 'end'} of ${/^(?:week|month|quarter|year)$/i.test(p) ? 'the ' : ''}${p}`],
  [/\b(opening|starting|beginning|closing|ending) (balance|value|account value|account balance)(?: (?:of|for|in|on))? (?:the )?((?:this |last )?(?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: 20\d\d)?)(?=\s*[?.!]*$)/gi, (_, v, what, p) => `${what} at the ${/^(?:clos|end)/i.test(v) ? 'end' : 'start'} of ${/^(?:week|month|quarter|year)$/i.test(p) ? 'the ' : ''}${p}`],
  [/\bwhen (?:the )?((?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*) (started|began|ended|finished)\b/gi, (_, p, v) => `at the ${/^(?:start|beg)/i.test(v) ? 'start' : 'end'} of ${/^(?:week|month|quarter|year)$/i.test(p) ? 'the ' : ''}${p}`],

  // "Was last week a good week": how it went; whether that is good isn't said.
  [/^(\W*)(?:was|is|has) (yesterday|today|(?:this|last) (?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)(?: been)? (?:an? )?(?:good|bad|great|rough|decent|ok|okay|terrible|positive|negative|red|green|up|down|losing|winning)(?: (?:day|week|month|quarter|year|one))?(?: for (?:me|us|my (?:account|portfolio)))?(?=\W*$)/i, '$1how did i do $2'],
  [/\b(?:ahead of|above|better than|over|past) where (?:i|we|my account) (?:was|were|am|started|began)(?: at)?(?= )/gi, 'up compared to'],
  [/\b(?:behind|below|under|worse than) where (?:i|we|my account) (?:was|were|started|began)(?: at)?(?= )/gi, 'down compared to'],
  [/\bwhere (?:was|were) (?:i|we|my (?:account|balance|portfolio))(?: at)?(?= (?!in\b(?! (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))))/gi, 'how much was my account worth'],
  [/\bwhat (?:did|does) my (account|portfolio|balance) look like(?= )/gi, 'how much was my $1 worth'],
  [/\bsince ((?:the |this )?(?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*) (?:started|began)\b/gi, (_, p) => `since ${/^(?:the |this )?(?:week|month|quarter|year)$/i.test(p) ? `the start of ${p.replace(/^(?!the|this)/i, 'the ')}` : p}`],
  [/\b(first|last|biggest|largest|smallest|best|worst) ((?:\w+ )?(?:trade|buy|purchase|sale|deposit|dividend|withdrawal|day|week|month)) of the (week|month|quarter|year)\b/gi, '$1 $2 this $3'],

  [/\b(dividends?|income|deposits|spending|trades|buys|gains?|performance|returns?|interest)( (?:i|we) (?:got|made|received))? (vs\.?|versus|compared to|than|against) last (week|month|quarter|year)(?=\W*$)/gi, (w, what, who, v, u, at, all) => (/\b(?:this|today|yesterday|last|since|in)\b/i.test(all.slice(0, at)) ? w : `${what} this ${u} ${v} last ${u}`)],
  [/\b(?:am|are) (i|we) (deposit|spend|buy|earn|gett?|invest|withdraw|sell|receiv|mak|contribut)(?:e)?ing (more|less)( [a-z ]+?)? than last (week|month|quarter|year)\b/gi, (_, who, v, more, what, u) => `did ${who} ${{ gett: 'get', receiv: 'receive', mak: 'make', contribut: 'contribute' }[v.toLowerCase()] ?? v} ${more}${what ?? ''} this ${u} than last ${u}`],

  [/^(\W*)(?:what(?:'s|s| is| was) )?the damage(?= |\W*$)/i, '$1how did i do'],
  [/\bhow much (richer|better off|wealthier|poorer|worse off) (?:am i|are we) than (?:(?:i|we) (?:was|were) )?(?=(?:a|an|one|two|three|\d+) )/gi, (_, x) => `how much am i ${/rich|better|wealth/i.test(x) ? 'up' : 'down'} since `],
  [/\bdid (?:i|we) have (more|less)(?: money| cash)? (?:on |in |at )?(?=(?:the )?(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d|last|start|end|a )[^?]* than (?:now|today|i do(?: now)?|we do(?: now)?)\W*$)(.*?) than .*$/gi, (_, x, at) => `is my account ${/more/i.test(x) ? 'down' : 'up'} compared to ${at}`],
  [/\bany days? (over|above|under|below|with more than|better than|of more than) (?=\$?\d)/gi, 'any days i gained over '],

  [/\b(?:what kind of|how good (?:a|of a)|what sort of) (week|month|quarter|year|day) (?:am i having|do i have|have i had|is it|has it been)\b/gi, (_, u) => `how am i doing ${u === 'day' ? 'today' : `this ${u}`}`],
  [/^(\W*)how(?:'s|s| is| has) (?:my|the) (week|month|quarter|year|day)(?: (?:going|been|looking|doing))*(?: so far)?(?=\W*$)/i, (_, a, u) => `${a}how am i doing ${/day/i.test(u) ? 'today' : `this ${u}`}`],
  [/\bhow (?:did|does|do) (this|last) (week|month|quarter|year) compare (?:to|with|against) (this|last|the)(?: (?:one|week|month|quarter|year|previous|prior|before))+(?=\W*$)/gi, (_, a, u, b) => `compare ${a} ${u} with ${/this/i.test(a) ? 'last' : 'this'} ${u}`],
  [/\b(an?|one|two|three|\d+) (days?|weeks?|months?|years?) before (?:today|now)\b/gi, '$1 $2 ago'],
  // "Day P&L" is today's, "week change" this week's.
  [/(?<!\b(?:one|single|biggest|largest|best|worst|average|avg|each|per|every|a|\d+|last|this|past|same|up|down|good|bad|to|of|typical|mean) )\b(day|week|month)(?:'s)? (p&l|p\/l|pnl|change|gains?|loss|returns?|performance)\b(?! (?:today|this|last|yesterday|per|in|over))/gi, (_, u, what) => `${/day/i.test(u) ? 'today' : `this ${u}`} ${what}`],
  [/\b(this|last) (week|month|quarter|year)((?:,| and|, and) )(?=(?:week|month|quarter|year)\b(?! ago))/gi, '$1 $2$3$1 '],
  [/\bdid my (dividends?|income) (go up|go down|increase|rise|grow|fall|drop|decrease|decline|change)(?: from| since| over| vs\.?| compared to| in)? (?:this|last) (month|quarter|year)\b/gi, (_, x, v, u) => `did i get ${/down|fall|drop|decr|decl/i.test(v) ? 'less' : 'more'} ${x} this ${u} than last ${u}`],

  // "Biggest gainer in my port today": all of them are in it.
  [/\b(gainers?|losers?|winners?|movers?|performers?)(?: (?:in|of|from|on) (?:my |the )?(?:port|portfolio|account|holdings))\b/gi, '$1'],

  [/^(\W*)how did ((?:the |my |this |last )?(?:(?:first|second|third|last) )?(?:day|week|month|quarter|year)(?: of [a-z]+)?|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|[a-z]+ week) go\b/i, '$1how did i do $2'],

  // ---- Highs, days ----
  [/(?<!\b(?:days|weeks|long|time)(?: has it been| is it| it's been)? )\bsince (its|my|the|their) (high|peak|top|ath|all[- ]time high|highest)\b/gi, 'from $1 $2'],
  [/\bat my (best|worst)\b(?! (?:day|week|month))/gi, (_, x) => `at my ${/best/i.test(x) ? 'peak' : 'low'}`],
  [/\b(up|down|green|red|good|bad|winning|losing) days in the (last|past) (\d+)(?=\W*$)/gi, '$1 days in the $2 $3 days'],
  [/\b(longest|biggest|best|worst) (?:stretch|run|string) of (green|up|winning|positive|good|red|down|losing|negative|bad)(?: days?)?\b/gi, (_, x, side) => `longest ${/green|up|win|pos|good/i.test(side) ? 'winning' : 'losing'} streak`],
  [/\b(which (?:stocks?|holdings?|etfs?|one)|what|who) (?:saved|carried|rescued) (?:me|my (?:account|portfolio|week|month|day))\b/gi, '$1 helped me the most'],
  [/\b(?:graph|chart|plot|timeline|log) of (?:my )?(account|portfolio|balance|account balance|account value|[a-z.]+(?='s price| price))(?:'s)?(?: price)?\b/gi, (w, x) => (/^(?:account|portfolio|balance|account balance|account value)$/i.test(x) ? 'my balance history' : `${x} price history`)],
  [/\b(did|has|have) (?:everything|all (?:of )?my (?:stocks|holdings|positions)|all of them|every (?:stock|holding|position)) (?:go|gone|went|drop|dropped|fall|fell|rise|rose|been)(?: (up|down))?(?= (?:today|yesterday|this|last|since)\b)/gi, (w, v, dir) => `which holdings went ${dir ?? (/drop|fall|fell/i.test(w) ? 'down' : 'up')}`],
  [/\bthe (most|least) (?:that )?(?!i\b|we\b)((?:my )?[a-z.]+(?: (?:account|portfolio))?) (?:has|have|was|is|had)(?: ever)?(?: been)? worth\b/gi, (_, x, who) => (/\b(?:account|portfolio)$/i.test(who) ? `the ${/most/i.test(x) ? 'highest' : 'lowest'} value ${who} has been` : `the ${/most/i.test(x) ? 'highest' : 'lowest'} price of ${who.replace(/^my /i, '')}`)],
  [/\b(?:how volatile|how bumpy|how choppy) (?:is|has|was|are|have) (my (?:account|portfolio)|[a-z.]+)(?: been)?\b/gi, 'average daily change of $1'],
  [/\bmy (daily|weekly|monthly) average\b(?! (?:deposit|dividend|income|buy|spend))/gi, 'my average $1 change'],
  [/\b(?:from|below|under|off|at|near|to) (?:my|its|the|our) (?:very )?top(?=\s*[?.!]*$)/gi, (w) => w.replace(/top$/i, 'peak')],
  [/\bhow close (am i|are we|is my (?:account|portfolio|balance)|is it|to)(?: to)? (?=(?:being )?(?:back )?(?:at |to )?(?:my|its|our|the|an?) (?:[a-z-]+ )*(?:highs?|peak|record|ath|high point)\b|ath\b)/gi, (_, who) => (/^to$/i.test(who) ? 'how far from ' : `how far ${who} from `)],
  [/\b((?:\d+|two|three|four|five|six|seven) days) (?:running|on end|consecutively|back to back)\b/gi, '$1 in a row'],
  [/\b(\d+|two|three|four|five|six|seven) (?:straight|consecutive) (up |down |red |green |losing |winning )?days\b/gi, (_, n, side) => `${side ?? ''}${n} days in a row`],
  [/\b(\d+|two|three|four|five|six|seven) (up|down|red|green|losing|winning) days (?:in a row|straight|running)\b/gi, '$2 $1 days in a row'],

  // ---- Which one did better, with nothing to compare it with: the best ----
  [/^(\W*(?:so |and )?(?:which|what|who)\b(?!.*(?:\b(?:than|or|vs\.?|versus|will|would|should|could|to (?:buy|own|have|hold)|if|or worse|or better|month|week|day|quarter|year) (?:did|was|is|were)\b|\b(?:than|or|vs\.?|versus|will|would|should|could|fees?|if)\b|\bbetter (?:for|to|buy|choice|off)\b)).*?)\b(better|worse|more|less)\b(?=.*\b(?:today|yesterday|this|last|past|since|in|week|month|year|quarter)\b)/i, (w, s, x) => (/\b(?:did|do|doing|done|perform\w*|went|gone|is|are|was|were|has|up|down|gained|lost|made|rose|fell|moved)\s*(?:the )?$/i.test(s) && (/^(?:better|worse)$/i.test(x) || /\b(?:up|down|gained|lost|made|rose|fell|moved|dropped)\s*$/i.test(s)) && !/\bhow (?:much|many)\b/i.test(s) ? `${s}${{ better: 'best', worse: 'worst', more: 'the most', less: 'the least' }[x.toLowerCase()]}` : w)],

  [/^(\W*(?:so |and )?(?:which|what|who)(?: of my)? ?(?:stocks?|holdings?|etfs?|funds?|one|positions?|crypto|coins?)?) (?:lagged|trailed|underperformed|struggled|did (?:poorly|badly)|suffered(?: the most)?)(?= (?:today|yesterday|this|last|in|over|since|the)\b)/i, '$1 did worst'],
  [/^(\W*(?:so |and )?(?:which|what|who)(?: of my)? ?(?:stocks?|holdings?|etfs?|funds?|one|positions?|crypto|coins?)?) (?:led|won|outperformed|shined|shone|did well|carried me)(?= (?:today|yesterday|this|last|in|over|since|the)\b)/i, '$1 did best'],
  [/\b(top|best|worst|bottom)( (?:\d{1,2}|two|three|four|five|ten))? perform(?:ers|ing (?:stocks|holdings|positions))\b/gi, (_, w, n) => `${/top|best/i.test(w) ? 'best' : 'worst'}${n ?? ''}${n ? ' stocks' : ' stock'}`],
  [/\bhow much (did|has) ((?!i\b|we\b)(?:my )?[a-z.]+) (?:add|added|contribute|contributed|bring|brought) (?:to|in to|into) (?:my |the )?(?:account|portfolio|gains?|total|balance)\b/gi, 'how much $1 $2 make me'],

  [/\b(?:what|how much) did ((?!i\b|we\b)(?:my )?[a-z.]+) contribute(?= (?:today|yesterday|this|last|in|over|since)\b|\W*$)/gi, 'how much did $1 make me'],

  [/\b(?:average |typical )?(?:time|gap|days) between (?:my )?(deposit|contribution)s\b/gi, 'how often do i deposit'],
  [/\b(?:did|has|have) (?:anyone|anybody|any (?:stocks?|compan(?:y|ies)|holdings?|of my stocks))(?: (?:pay|paid))(?: me)?\b/gi, 'did i get any dividends'],
  [/\bnext pay ?(?:day|date|check|cheque)\b/gi, 'next dividend'],
  [/\b(?:what|how much) do (?:i|we) (?:get|make|earn|receive) from (?!(?:my )?(?:dividends?|interest|income|lending)\b)([a-z.]+) (a|per|every|each) (day|week|month|quarter|year)\b/gi, 'how much dividends do i get from $1 per $3'],
  [/\b(?:what|how much)(?: interest)? do (?:i|we) (?:get|make|earn|receive)(?: from| in| of)? interest (?:a|per|every|each) year\b/gi, 'how much interest did i get in the last 12 months'],

  [/\b(biggest|largest|most|smallest|least)(?: amount| sum)?(?: of money| money)? (?:that )?(?:i|we)(?:'ve| have)?(?: ever)? (deposited|put in|added|withdrawn|withdrew|taken out|took out|pulled out)\b/gi, (_, x, v) => `${/small|least/i.test(x) ? 'smallest' : 'biggest'} ${/^(?:depo|put|add)/i.test(v) ? 'deposit' : 'withdrawal'}`],
  [/\bwhen did (?:any )?(?:money|cash) last (?:come|go) in\b/gi, 'when was my last deposit'],

  // ---- Money in and out ----
  [/\b(deposit|trade|buy|purchase|sale|dividend|withdrawal|order|payment) size\b/gi, '$1'],
  [/\b(?:show|list|see)?(?: me)?(?: all)?(?: of)?(?: my| the)? ?\b(deposit|withdrawal|interest) (?:history|log|record|list|records)\b/gi, (_, x) => ` when were my ${x}${/interest/i.test(x) ? ' payments' : 's'}`],
  [/^(\W*)(?:list|show)(?: me)?(?: all| each| every)?(?: of)?(?: my| the)? (deposit|withdrawal)s?\b/i, '$1when were my $2s'],
  [/\b(put in|deposited|added) (vs\.?|versus|compared to|against) what (?:it's|its|it is|i have|my account is|i've got)(?: worth)?(?: now| today)?/gi, 'deposited $2 my account value'],
  [/\bhow much (?:did|have) (i|we) saved?(?= (?:in|this|last|since|so far)\b)/gi, 'how much did $1 deposit'],
  [/\b(?:did|has) (?:the|my) (\$?\d[\d,.]*k?)(?: deposit| transfer)? (?:go in|go through|gone in|gone through|arrived?|landed?|cleared?|hit|come in|came in)(?: yet)?\b/gi, 'did i deposit $1'],
  [/^(\W*)(?:is|did|has) (?:my|the) (?:last |latest )?(deposit|transfer) (?:in|go in|go through|gone through|arrived?|landed?|cleared?|there|posted)(?: yet| already)?(?=\W*$)/i, '$1when was my last deposit'],
  [/\bthe last (?:money|cash) (?:that |to )?(?:came|come|coming) in\b/gi, 'my last deposit and my last dividend'],
  [/\bhow much (?:did (?:i|we) get|came|did i receive) from ([a-z.]+) (?:the )?last time\b/gi, 'my last dividend from $1'],
  [/\b(?:dividend|payout|payment) (?:schedule|calendar)\b/gi, 'upcoming dividends'],
  [/\b(?:new|fresh|extra|outside) (money|cash)\b/gi, '$1'],
  [/\bwhere (?:did|has) (?:all )?(?:of )?my cash (?:go|gone)\b/gi, 'how much did i spend'],
  [/\b(?:size|amount|value) of (?:my |the )?(last|latest|biggest|largest|smallest|first|next) (?=(?:deposit|dividend|withdrawal|trade|buy|purchase|sale|payment)\b)/gi, 'my $1 '],
  [/\b(deposits|withdrawals|trades|buys|purchases|sales|transactions) (?:have|did) (?:i|we) (?:ever )?(?:made|make|done|do|placed?)\b/gi, '$1'],
  [/\b(?:have|did) (i|we) (?:put in|put|add|added|deposit|deposited)(?: in)?(?: any)? (more|less)(?: money)? than (?:i|we)(?:'ve| have)? (?:took|taken|take|pulled?|withdrew|withdrawn)(?: out)?\b/gi, 'did $1 deposit $2 than withdraw'],
  // "Deposits vs gains this month": how much of the growth is each.
  [/\b(?:deposits|contributions|new money) (?:vs\.?|versus|or|compared to) (?:my )?(?:gains?|growth|returns?|market gains?|price gains?|earnings from the market)\b(.*)$/gi, 'how much of my growth$1 is deposits'],
  [/\b(?:gains?|growth|returns?) (?:vs\.?|versus|or|compared to) (?:my )?(?:deposits|contributions)\b(.*)$/gi, 'how much of my growth$1 is deposits'],

  // ---- Dividends ----
  [/\b(dividends?|income) (?:left|remaining|still left)\b/gi, '$1 still to come'],
  [/\bhow much more (?:in |of )?(dividends?|income)(?: (?:will|should|can|do) (?:i|we) (?:get|receive|expect|collect))?(?= (?:this|by|before|until|in) )(?!.*\b(?:than|if|from last)\b)/gi, 'how much $1 still to come'],
  [/\b(don't|do not|dont|doesn't|doesnt|never) pay(?: me| us)? (?:anything|any|nothing|a dime)\b/gi, "don't pay dividends"],
  [/^(\W*)what paid me\b/i, '$1who paid me'],
  [/\b(?:come|came|coming|gone|went|go) in ?to (?:my|the|our|this) (?:robinhood )?(?:account|portfolio|robinhood)\b/gi, 'came in'],
  [/^(\W*)(?:(?:did|has|have) )?(?:any|anything|any money|some money|any cash) (?:come|came) in\b/i, '$1how much money came in'],
  [/\b(?:all (?:of )?|how much )?(?:the )?(?:money|cash)(?: that| which)? (?:has |have )?(?:came|come) in\b/gi, 'how much money came in'],
  [/\b(?:total|all|all the) (?:money|cash) in (?=(?:this|last|so far|since|today|yesterday)\b)/gi, 'how much money came in '],
  [/\bnet (?:money|cash) in\b/gi, 'net deposits'],
  [/\b(?:money|cash)? ?(?:(?:that|which) )?(?:has |have )?(?:left|gone out of|went out of|came out of) (?:my|the|our) (?:account|portfolio)\b/gi, ' withdrawn'],
  [/\b(?:how much|what) (?:money |cash )?(?:has |have )?(?:went|gone|came|come) out\b(?! (?:to|on|for))/gi, 'how much was withdrawn'],
  [/\b(?:how much|what) (?:money |cash )?(?:has |have )?(?:went|gone) in\b(?! (?:to|on|for)\b)(?! and\b)/gi, 'how much came in'],
  [/\b(?:put|putting|added|deposited|moved)(?: money)? in(?:to it)? and (?:take|took|taken|taking|pull|pulled)(?: money)? out\b/gi, 'money in and out'],
  [/\b(?:what |how much )?(?:money |cash )?(?:has |have )?(?:went|gone|going|came|come|comes) in and (?:what |how much )?(?:has |have )?(?:went |gone |going |came |come |comes )?out\b/gi, 'money in and out'],
  // "I sent how much in December": money sent here is a deposit. "To my friend" isn't.
  [/\b(how much|what|total|how many times|when)( money| cash)?( did| have| has| was| were)?( i| we)?( last)? (?:sent|send|transferred|transfer|wired|wire|move|moved)( money| cash| funds)?(?: (?:over|in|here))?( ?(?:in)?to (?:my |the |this |our )?(?:robinhood|account|robinhood account))?(?=\s*(?:[?.!]*$|(?:this|last|in|on|since|today|yesterday|so far|during|over)\b))(?!.* (?:from|out)\b)/gi, (w, a, m1, did, i, last, m2, to) => ((i || /was|were/i.test(did ?? '')) && (!/\bmoved?\b/i.test(w) || m1 || m2 || to) ? `${a}${m1 ?? ''}${did ?? ''}${i ?? ''}${last ?? ''} ${did && /did/i.test(did) ? 'deposit' : 'deposited'}` : w)],
  [/\b(?:i|we) (?:sent|transferred|wired|moved) (how much)(?: money| cash)?\b/gi, '$1 did i deposit'],
  [/\b(?:money|cash) (?:sent|transferred|wired|moved)(?: ?(?:in)?to (?:my |the |our )?(?:robinhood|account))?(?=\s*(?:[?.!]*$|(?:this|last|in|since|today|yesterday)\b))/gi, 'deposits'],
  [/\bi (?:sent|transferred|wired|moved)(?: in)?(?=\s*(?:[?.!]*$|(?:this|last|in|since|today|yesterday)\b))/gi, 'i deposited'],
  [/\blast (?:transfer|bank transfer)(?= in\b|\s*[?.!]*$)( in)?/gi, 'last deposit'],
  [/\bwhat did (i|we) add to (?=(?:the|my|our) account\b)/gi, 'how much did $1 deposit in '],

  [/\b(?:miss|missed|skip|skipped) (?:a|any|some) months?(?: of)?(?: (?:deposits?|depositing|contributions?|contributing))?\b/gi, 'miss deposit months'],
  [/\b(?:was|were|is) there (?:a|any) months? (?:that |when |where |in which )?(?:i|we) (?:didn't|did not|didnt|never) (?:deposit|deposited|contribute|add(?:ed)? money|put money in|add anything)\b/gi, 'did i miss deposit months'],

  [/\b(?:where|what) did (?:i|we) spend (?:the )?most(?: of my)?(?: money)?(?: on)?\b/gi, 'what was my biggest buy'],
  [/\bwhat (?:has|have) my (income|dividends?) been(?: like)?\b/gi, 'how much $1 did i get'],
  [/\bover last year\b(?! (?:to|than|vs))/gi, 'over the last year'],

  [/\b(put in|deposited|added) (?:minus|less) (?:what |how much )?(?:i |we )?(?:'?ve |have )?(?:took|taken|taking|pulled|withdrew|withdrawn)(?: out)?\b/gi, 'deposited minus withdrawn'],
  [/\b(deposited|withdrawn|withdrew|contributed|added|received|made|earned|bought|sold|spent)\b(.*?) (?:yet|already)(?= (?:this|so far|in|since|today)\b)/gi, '$1$2'],
  [/\bhow much(?: money)? (?:did|have) (i|we) (?:add|added)(?= (?:in|on|this|last|since|yesterday|today|over|so far)\b| *[?.!]*$)/gi, 'how much were my deposits and buys'],

  [/^(\W*)(?:(?:is|are) (?:there )?)?(?:anything|something|any (?:orders?|trades?|transactions?|transfers?))(?: still)? pending\b/i, '$1pending transactions'],

  [/\blast time (i|we) (?:touched|messed with|did anything with|moved)\b/gi, 'last time $1 traded'],
  [/\bhow much do (?:i|we) (?:usually|normally|typically|generally) (buy|sell|spend|invest|put in|deposit)(?: (?:at a time|at once|each time|every time|per (?:trade|buy|purchase)|on a (?:trade|buy|purchase)))\b/gi, (_, v) => `what is my average ${{ sell: 'sale', 'put in': 'deposit', deposit: 'deposit' }[v.toLowerCase()] ?? 'buy'}`],

  [/\b(?:the )?price (?:that )?(i|we) (?:got|received|get) for (?:my |the )?([a-z.]+)/gi, 'price $1 sold $2 at'],

  [/\bhow much was my (last|latest|biggest|largest|smallest) (sale|buy|purchase|trade) worth\b/gi, 'how much was my $1 $2'],

  // ---- Trades ----
  [/\b(?:did|do|have|am) (i|we) (buy|bought|sell|sold|buying|selling) or (?:sell|sold|buy|bought|selling|buying) more\b/gi, (_, who, v) => (/^b/i.test(v) ? `how much more did ${who} buy than sell` : `how much more did ${who} sell than buy`)],
  [/\bnet (?:buys|purchases|buying|bought|investing|invested|trades)\b/gi, 'net bought vs sold'],
  [/\bhow active (?:was|were|have|am|are) (?:i|we)(?: been)?\b/gi, 'how many trades did i make'],
  [/\bhow much (?:money |cash )?(?:has |have )?(?:went|gone|go|goes) into (?=(?:my )?(?:stocks|etfs|crypto|funds|[a-z.]+)\b(?! account))(?!(?:my|the) (?:account|robinhood))/gi, 'how much did i put into '],
  [/\b(cheapest|lowest|least|best|highest|most)(?: price)? (?:that )?(i|we)(?:'ve| have)?(?: ever)? (bought|paid for|sold) ([a-z.]+)(?: (?:at|for))?(?=\W*$| (?:this|last|in|since)\b)/gi, (_, x, who, v, name) => `${/cheap|low|least/i.test(x) || (/best/i.test(x) && !/sold/i.test(v)) ? 'lowest' : 'highest'} price ${who} ${/sold/i.test(v) ? 'sold' : 'bought'} ${name} at`],
  [/^(\W*)(?:the |my )?(?:total |amount |total amount |money )?spent on(?= )/i, '$1how much did i spend on'],
  [/\b(trades?|purchases?|buys?|sales?|orders?|transactions?|deposits?|withdrawals?) (?:that |which )?(?:i|we)(?: have|'ve)? (?:ever )?(?:made|placed|done|did)\b/gi, '$1'],
  [/\bon (?:the )?(last|latest|most recent) (?:thing|stock|one|shares?|holding) (?:i|we)(?: have|'ve)? (?:bought|purchased|got)\b/gi, 'on my $1 buy'],
  [/\b(?:what|which) price did (i|we) (?:get|pay for) ([a-z.]+) (?:at |for )?(?:the )?last time\b/gi, 'at what price did $1 last buy $2'],
  [/(?<!\b(?:last|latest|first|recent|average|avg) )\bmy ([a-z.]+) (?:buy|buying) price\b/gi, 'my $1 average cost'],
  // "The last NVDA lot" is the last buy; "tax lots" are something else.
  [new RegExp(`\\b${LAST} (?:${NAME} )?lots?\\b(?! of (?:land|money))`, 'gi'), (w, l, name) => (/\btax\b/i.test(w) ? w : `${l} ${name ? `${name} ` : ''}buy`)],
  // "Since my last NVDA buy", "before the last AAPL sale".
  [new RegExp(`\\b(since|before|after) (?:my |the )?${LAST} ${NAME} ${TRADE}\\b`, 'gi'), (w, s, l, name, t) => (/\b(?:last|latest|recent)$/i.test(name) ? w : `${s} my ${l} ${t} of ${name}`)],
  [/\bsince (i|we) (?:sold|(bought)(?= (?:more|some|again)\b))(?: more| some| any| a few| again)?\b(?! (?:it all|everything))/gi, (_, who, b) => `since ${who} last ${b ? 'bought' : 'sold'}`],
  [/\bfirst (?:own|have|hold|get|got|owned|held)\b/gi, 'first buy'],
  [/\b(since|before) (?:i|we) (?:last|most recently) (bought|sold|traded|purchased|added|deposited|withdrew)(?: more| some| to)?( it| them| that| money)?\b(?= (?!(?:how|what|is|did|has|have|am|was|this|and|up|down|in|on)\b)[a-z.]+)?/gi, (w, s, v, it, at, all) => `${s} my last ${NOUN_OF[v.toLowerCase()]}${/^ (?!(?:how|what|is|did|has|have|am|was|this|and|up|down|in|on)\b)[a-z]/i.test(all.slice(at + w.length)) ? ' of' : ''}`],
  // "How many did I have before I sold", "before buying more".
  [/\bbefore (?:(?:i|we) )?(bought|sold|traded|purchased|added|buying|selling|adding|trading)(?: more| some| to| any)?( it| them| that)?\b/gi, (w, v, it, at, all) => (/\b(?:did|had|was|were)\b/i.test(all) && !/\b(?:if|should|would|will)\b/i.test(all) ? `before my last ${NOUN_OF[v.toLowerCase()]}${/^ (?!(?:how|what|is|did|has|have|am|was|this|and)\b)[a-z]/i.test(all.slice(at + w.length)) ? ' of' : ''}` : w)],
  [/\bbefore (?:the |my )?(?:last |latest |most recent )?(buy|sale|purchase|trade|deposit)\b/gi, 'before my last $1'],
  [/\b(?:my |the |our )?([a-z.]+) (?:purchase|buy|buying|bought) prices\b/gi, 'list my $1 buys'],
  [/\b(sale|sold|sell|selling) prices\b/gi, '$1 price'],
  [/\b(price|cost|paid)\b(.*) for (?:my|the) last ([a-z.]+) (buy|purchase)\b/gi, '$1$2 for my last buy of $3'],
];
/** Dividends "if nothing changes" is what an estimate at today's yields assumes. */
const STEADY = /,? *(?:\b(?:if|assuming|provided)(?: that)? (?:nothing changes|nothing else changes|(?:they|it|things|everything|dividends?|yields?|the dividends?) (?:stays?|remains?|keeps?)(?: (?:the same|as is|as they are|flat|constant|like this|like that|where they are))|(?:they|it) (?:doesn't|don't|dont) change)|\bat (?:this|the current|current|today's|the same|present|the present) (?:rate|pace|yields?))\b,? */gi;

/** The question with its past put plainly. The same text comes back when no rule applies. */
export function plainPast(text) {
  let s = text;
  for (const [re, to] of RULES) s = s.replace(re, to);
  if (TOLD.test(s)) {
    const steady = s.search(STEADY) >= 0;
    s = s.replace(STEADY, (w) => (/dividend/i.test(w) && !/dividend/i.test(s.replace(w, '')) ? ' dividends ' : ' ')).replace(/\b(dividends?|divs?|income) (?:adds?|amounts? to|nets?(?: me)?|(?:are |is )?worth(?: to (?:me|us))?|bring(?: us)?|brings(?: us)?)(?= (?:a|per|each|every|in a|over|for) )/gi, '$1 pay')
      .replace(new RegExp(`\\b(?:over|for|${steady ? 'in|' : ''}during)(?: the next)? ${N} (years?|yrs?)(?=\\s*[?.!]*$| (?:from|with|on|for)\\b)`, 'gi'), (w, n, u) => (HAPPENED.test(s) || /^(?:an?|one|1)$/i.test(n) ? w : `for ${n} ${u}`));
  }
  s = s.replace(/\s+/g, ' ').trim();
  return s || text;
}
