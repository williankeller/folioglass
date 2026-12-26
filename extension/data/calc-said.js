// Everyday ways of asking, put in the words the calculator reads: idioms ("how's
// Tesla treating me"), other names for things ("my depot"), and a subject set
// off by a comma ("Coke stock, what did I pay for it"). Like calc-phrase.js,
// every rule has to keep the meaning exactly. Pure functions, no browser APIs.

import { plainly } from './calc-plainly.js';
import { spelt } from './calc-tidy.js';

const X = "((?:my |the |our )*[a-z][a-z0-9&.'-]*(?: (?!(?:for|to|in|on|so|this|last|today|now|lately|me|and|or|if|when|since)\\b)[a-z][a-z0-9&.'-]*)?)";
const WHEN = '((?: (?:today|lately|recently|now|this \\w+|last \\w+|so far|since .+|overall))?)';

const RULES = [
  // ---- Around the question ----
  // Words that only open a question, whoever talks: "omg wait", "lowkey", "tax man asks".
  [/^\W*(?:(?:omg|omfg|wait|lowkey|highkey|low key|aight|ight|alright|bruh|bro|dude|yo|hun|hon|babe|mate|sis|fam|ngl|tbh|istg|lol|lmao|haha|hey|hi|hello|ok|okay|so|right|well|now|and|good (?:morning|evening|afternoon|day)|quick (?:one|question)|real quick|random but|serious question|dumb question|sorry)\b[\s,.!:;-]*)+(?=(?:what|whats|what's|how|hows|how's|which|who|whos|who's|when|where|is|are|am|do|does|did|if|was|were|has|have|can|show|give|list)\b)/i, (m) => (/^\W*(?:(?:hey|hi|ok|okay|so|right|well|now|and|sorry)\b\W*)+$/i.test(m) ? m : '')],
  [/^\W*(?:in|using) (?:plain|simple|normal|regular) (?:english|words|terms|language)[\s,.:-]+/i, ''], [/,? (?:in|using) (?:plain|simple|normal|regular) (?:english|words|terms|language)(?=\W*$)/i, ''],
  [/^\W*(?:the )?(?:tax ?man|irs|tax (?:guy|lady|person|people)|bank|bookkeeper|form|spreadsheet)(?: (?:form|here))? (?:is asking|asks?|asked|wants to know|wants|needs(?: to know)?|says it needs|is asking for)(?: me)?(?: for| about)?[\s,:]+(?=(?:what|how|which|when|if|my|the)\b)/i, ''],
  [/^\W*(?:please |kindly |can you |could you )*(?:teach|enlighten|inform|update|remind|fill) me (?:in )?(?:on |about |of |what is |what's )?(?=(?:my|the|how|what)\b)/i, 'what is '], [/^what is (?=(?:how|what)\b)/i, ''],
  [/^\W*(?:i(?:'d| would) like to know|i need to know|i want to know|i(?:'m| am) (?:trying to (?:find out|figure out|work out|see|understand)|wondering)|lemme (?:see|know)|let me (?:see|know)|tell me|any idea)[\s,]+(?:if|whether) (?=[a-z.' -]+ (?:has|is|did|was|are|have)\b)/i, 'tell me if '],
  [/^\W*(?:lemme|let me|let's) (?:see|know|check|find out)[\s,]+(?=(?:what|how|which|when|who)\b)/i, ''],
  [/^.{0,40}?\b(?:just )?(?:want|need|give me|after|checking) the usual[\s,:.!-]+(?=\S+ \S)/i, ''],
  [/ (?:on|in) (?:the )?stock market(?=(?: (?:right )?now| today)?\W*$)/i, ''],
  // ---- One thing said another way ----
  // "What is my balance, and how has it changed": the account, when nothing else was named.
  [/^(?!.*\b(?:cash|dividends?|holding|stock|fund|etf|crypto|position|deposit|buy|bought|sale|sold)s?\b)(.*\b(?:my|the) (?:account(?: balance| value)?|portfolio|balance)\b[^?]*?,? and (?:how|what|by how)\b[^?]*?)\bit\b/i, '$1my account'],
  // "By ticker", "each holding's gain" and "profit by ticker all time" are for each holding, winners and losers.
  [/\b(by|per|for each|for every|each|every) (?:ticker|symbol)s?\b/gi, '$1 holding'], [/^(\W*)(?:each|every) (holding|stock|position)(?:'?s)? (gains?|profits?|loss(?:es)?|returns?|p&l|change|move|performance)\b/i, '$1$3 by $2'], [/\b(each|every) (holding|stock|position)'s\b/gi, '$1 $2'],
  [/\b(by (?:holding|stock|position|company)),? (?:all[- ]time|overall|in total|since (?:the )?(?:start|beginning))(?=\W*$)/i, '$1'],
  [/\bin (percent|percentage|dollar|money|cash) terms\b/gi, (_, k) => (/^perc/i.test(k) ? 'in percent' : 'in dollars')], [/,? (?:i forg[eo]t|i can'?t remember|remind me|i don'?t remember)(?=\W*$)/i, ''],
  [/\b(?:stocks and (?:funds|etfs)|(?:funds|etfs) and stocks)\b(?=.*\b(?:since|this|last|in)\b)/i, 'investments'], [/\b(?:any|did) interest (?:post|posted|hit|land|landed|drop|dropped)\b/i, (m) => m.replace(/(?:post(?:ed)?|hit|land(?:ed)?|drop(?:ped)?)$/i, 'come in')],
  [/\b(?:gave|earned|got|made) me the (?:highest|most|biggest|best) earnings?\b/i, 'made me the most money'],
  // "Like" said on the way to the question.
  [/([,;?.!]\s*)like,? (?=(?:what|whats|what's|how|hows|which|when|who|is|are|the|my|etfs|stocks|funds)\b)/gi, '$1'],
  [/,? (?:in|by) (?:date|chronological|time) order(?=\W*$)/i, ''], [/\b(?:single|individual) asset\b/gi, 'holding'], [/\bmy assets?\b/gi, 'my account'],
  [/^\W*(?:what (?:was|is|were) )?(?:the |my )?realized (?:gain|loss|p\/?l|profit)(?:s)?(?: (?:or|and) (?:loss|gain))?(?:es)? (?:on|from|for) (?:the |my )?([a-z.&']+(?: [a-z.&']+)?) (?:sale|sell|sales)(?: (?:in|on|last|this) [a-z0-9 ]+)?(?=\W*$)/i, 'how much did i make on the $1 i sold'],
  [/^(\W*(?:what(?:'?s| is)|how(?:'?s| is)) (?:my|the) (?:account )?balance) looking(?: like)?(?: (?:now|today))?(?=\W*$)/i, "what's my balance"],
  [/^\W*(?:how|where) (?:do|can) i (?:get|see|find|check|look up|pull up) (?=(?:the|my) (?:(?:total |current |overall )?(?:portfolio|account|return|returns|balance|gains?|profit|dividends?|cash))\b)/i, 'what is '],
  [/^\W*i(?:'d| would)? (?:want|like|need) (?:my|the) (?:account|portfolio|balance) (?:at|to (?:be|hit|reach|get to|be at|be worth)|to be worth|worth) (\$?[\d.,]*\d ?[km]?)\b[\s,.;?!]+(?:so )?how (?:far|close|much)\b.*$/i, 'how far am i from $1'],
  [/^(\W*)([a-z.$&' ]{1,20}?),? how much (?:is it )?(?:up |down |up or down )?today(?=\W*$)/i, (w, a, n) => (/\b(?:up|down|i|we|did|have|has|cash|dividends?|my|the|account|interest|and|so)\b/i.test(n) ? w : `${a}how much is ${n} up or down today`)],
  [/\bhow much (?:would|will|does) it (?:cost|take)(?: me)? to (?:get|go|bring me|take me)(?: up)? to (\d[\d.]*) (?:shares? of |of )?(?=[a-z$])/i, 'how many more shares to have $1 '],
  [/\b(spend|spent|put) (?:on )?(?:buying|purchasing) (?:stocks?|shares|things|stuff|investments)\b/i, '$1 on buys'],
  [/^(\W*)(?:my |the )?(?:single )?(?:biggest|largest|greatest)(?: single)? (gain|win|loss)(?: so far)?(?:,? (?:in|by) (?:dollars?|money|cash))(?=\W*$)/i, (w, a, k) => `${a}which holding ${/loss/i.test(k) ? 'lost' : 'made'} me the most money`],
  [/\bwhat was i paid (?:the )?last time (?:the |my )?([a-z.&' ]+?) (?:check|dividend|payment|money) (?:came|arrived|hit|landed)(?: in)?(?=\W*$)/i, 'what was my last $1 dividend'],
  [/^(\W*)(?:the )?(?:top|biggest) gainer today,? and how much (?:i|we) made (?:off|on|from) (?:it|that)(?=\W*$)/i, '$1which holding is up the most today'],
  [/\bmonthly pay out\b/i, 'monthly payout'],
  [/^\W*how much(?: (?:cash|money|of it|of my cash|of my money|of that))? (?:can|could|may|would|will|am|are) (?:i|we)(?: be)?(?: (?:able|allowed) to)? (?:take out|pull out|withdraw|cash out|get out|move out|transfer out)(?: of (?:here|it|this|my account|robinhood))?(?: (?:right now|now|today|at once|immediately|straight away|this week))?(?: without (?:selling|touching|having to sell)(?: [a-z ]+)?)?\W*$/i, 'how much cash can i take out'],
  [/^\W*how much(?: (?:cash|money))? (?:can|could|may) (?:i|we) (?:spend|use|have)(?: (?:right now|now|today))? without (?:selling|touching|having to sell)(?: [a-z ]+)?\W*$/i, 'how much cash can i take out'],
  [/^\W*(?:what(?:'?s| is) (?:the )?|how much is (?:the |my )?|show me )?(?:my )?(?:(?:the )?(?:most|max(?:imum)?)(?: (?:cash|money|amount))?(?: that)? (?:i|we) can (?:withdraw|take out|pull out)|withdrawable (?:cash|money|balance|amount)|(?:cash |money |balance |amount )?available (?:to withdraw|for withdrawal))(?: (?:right now|now|today))?\W*$/i, 'how much cash can i take out'],
  [/\b(?:is |was )?(?:my |the )?(?:dividend|payment|check) from ([a-z.&']+(?: [a-z.&']+)?) (?:more|less|bigger|smaller|higher|lower) this time than (?:the )?last(?: time| one)?\b/i, 'how did the $1 dividend change from payment to payment'],
  [/^(\W*)worst day (?:lately|recently)(?=\W*$)/i, '$1what was my worst day'], [/^(\W*)best day (?:lately|recently)(?=\W*$)/i, '$1what was my best day'],
  [/\bwhich (holding|stock|one|fund|position)s? (?:contributed|added|helped|brought in|gave)(?: me)?(?: the)? most to ((?:this|last) (?:week|month|quarter|year))'s (?:gains?|growth|profit)\b/i, 'what was my best $1 $2'],
  [/\bput in back in (?=(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i, 'deposit in '], [/\b(?:receipts|proceeds) (?=by (?:month|quarter)\b)/i, ' '], [/\bdividend (?=by (?:month|quarter)\b)/i, 'dividends '],
  [/\b(?:rank|sort|order|list) (?:my |all my |the )?(?:holdings|stocks|stuff|positions|investments|everything) by (?:how much (?:it'?s|they'?ve|it has|they have|i'?ve)(?: been)? made(?: me)?(?: on (?:it|them|each))?|(?:total )?(?:return|gain|profit)s?)(?: ?%| percent| percentage| in percent)?(?=\W*$)/i, 'how much have i made on each holding'],
  [/\b(?:unrealized|paper) losses(?: available)?(?: (?:across|in|on|for) (?:all )?(?:my |the )?(?:positions|holdings|account|portfolio))?(?=\W*$)/i, 'which holdings are down'],
  [/\bbalance (?:and|&|\+|plus) (?:how (?:we|i) did|today(?:'s| s)? (?:change|chg|move|gain|loss)) today\b/i, 'how much is my account worth and how much am i up or down today'], [/^\W*(?:acct|account|portfolio)(?: total| value| balance)? (?:\+|and|&|plus) today'?s? (?:chg|change|move|gain|p\/?l)(?=\W*$)/i, 'how much is my account worth and how much am i up or down today'],
  [/^\W*(?:score|scoreboard|tally|count)(?: for)? today\b.*\b(?:winners|up|green|gainers)\b.*\b(?:losers|down|red)\b.*$|^\W*(?:number of )?(?:winners|gainers|losing|losers|gaining|up)(?: stocks| holdings)?(?: today)? ?(?:\/|vs\.?|versus|and|against|to) ?(?:winners|gainers|losers|losing|gaining|down)(?: stocks| holdings)?(?: count)?(?: today)?(?=\W*$)/i, (m) => (/\btoday\b/i.test(m) ? 'how many holdings are up and how many are down today' : m)],
  [/\b(if i|have i|i) got rid of\b/gi, '$1 sold'], [/\b(how much cash would i) (?:end up with|be left with|be sitting on|wind up with)\b/i, '$1 have'],
  // What was made since the buy never counts dividends.
  [/^(.*\b(?:gains?|profits?|returns?|made|up)\b.*?),? (?:without|not|excluding|before) (?:counting |including )?(?:the |my |any )?dividends(?=\W*$)/i, '$1'],
  [/\b(what|how much|how many|when|which|who)'d i (?=(?:get|make|earn|buy|sell|pay|receive|deposit|lose|spend|put|take|do|own|have)\b(?!.*\bif\b))/gi, '$1 did i '],
  [/\b(mid|early|late)-(?=(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/gi, '$1 '],
  [/^\W*(?:so )?what(?:'?s| is) the bottom line[\s,:;?.-]+(?=\S+ \S+)/i, ''],
  [/\b(am i|are we) (?:ahead or behind|behind or ahead)(?=\W*$)/i, '$1 up or down'],
  [/\bif (?:you|i|we) (?:just )?(?:forget(?: about)?|ignored?|leave out|left out|take out|took out|exclude|skip|don'?t count|set aside) (?=[a-z]\S*(?: [a-z]\S*)?\W*$)/i, 'without '], [/^(\W*(?:(?:and|but|so) )?)by how much,? (?=(?:without|excluding|except)\b)/i, '$1'],
  [/^(.*\b(?:if|suppose|assuming|say)\b.*?)\bhow much of (?=(?:my|the) (?:account|portfolio) (?:would|will|is|does)\b)/i, '$1what percent of '], [/\bhow much of (?=(?:my|the) (?:account|portfolio) (?:would|will)\b.*\bif\b)/i, 'what percent of '], [/^(\W*)(?:wots|wats|wot's|wuts)\b/i, '$1whats'],
  [/\b(last|latest|most recent|past) (few|several|couple(?: of)?) (?=(?:dividends?|payments?|payouts?|trades|buys|purchases|sales|deposits|withdrawals|transactions)\b)/i, (_, a, n) => `last ${/^couple/i.test(n) ? 2 : 5} `],
  [/^\W*dear (?:sir|madam|sirs|team|folio\w*|friend|assistant|robinhood)(?: (?:or|and|\/) (?:madam|sir))?[\s,.:;-]+(?=\S)/i, ''], [/^(\W*)(?:please )?(?:inform|advise|notify|update|enlighten) me (?:of|on|about|as to) (?=\S)/i, '$1'],
  [/\bis it (?:true|right|correct|the case) that (.+?) (is|are|was|were|has|have) (.+?)(?=\W*$)/i, '$2 $1 $3'],
  [/,? (?:didn'?t|haven'?t|don'?t|isn'?t|aren'?t|wasn'?t|hasn'?t|doesn'?t) (?:i|it|we|they)(?=\W*$)/i, ''], [/,? while (?:i|we) (?:was|were) (?:away|gone|out|asleep|sleeping|on (?:holiday|vacation)|at work|travell?ing)\b/i, ''],
  [/\b(?:my |a |the )?(?:little|tiny|small) bit of (?=(?:my )?[a-z.]+)/gi, ''], [/,? from (?:all|every|any) (?:sources?|kinds?|types?)\b/i, ''], [/,? (?:and so on|and so forth|etc|and the like|and all that)\b\.?/gi, ''],
  [/^\W*(?:my |our |the )?[a-z]+ (?:set (?:this|it) (?:all )?up|opened (?:this|it)|handles (?:this|it)|looks after (?:this|it)|gave me (?:this|it))(?: for (?:me|us))?[,.]? (?:and |so |but )?(?=(?:how|what|is|do|did|am|are)\b)/i, ''],
  [/^(\W*)(?:is everything|everything) (?:ok|okay|alright|all right|fine|good)(?: (?:with|in) (?:my |the )?(?:account|portfolio|money|stocks|investments))?(?=\W*$)/i, '$1how is my account doing'], [/^(\W*)(?:is everything|everything) (?:ok|okay|alright|all right|fine|good)(?: (?:with|in) (?:my |the )?(?:account|portfolio|money|stocks|investments))?[?.!,]+ (?=\S+ \S+)/i, '$1'],
  [/\bdid (?:it|my account) (drop|fall|go down|go up|rise)(?=\W*$)/i, (m, v, at, all) => (/account|portfolio/i.test(all) || at < 12 && !/\bit\b/i.test(m) ? `did my account ${v} today` : m)],
  [/^(\W*how much(?:'s|s| is| are)?)(?: (?:money|cash and stocks))? in (?:it|here|there|this|this thing)(?: (?:now|today|right now|altogether|in total))?(?=\W*$)/i, '$1 my account worth'],
  [/^(\W*)(?:my |the )?(?:portfolio|account) (?:in (?:one|a) (?:sentence|nutshell|line|word)|at a glance|in brief|in short)(?=\W*$)/i, '$1how is my account doing'],
  // ---- Compared with before, taken out ----
  [/^(\W*)is there (more|less) (?:money |value )?in (?:here|there|it|my account|the account|my portfolio) than (?=\S)/i, '$1is my account worth $2 than '],
  [/\bcan i (?:take|pull|get|draw)(?: out)? (\$?\d[\d,.]*k?)(?: dollars| bucks)?(?: out)? without (?:selling|touching|having to sell)(?: (?:anything|any(?: of my)?|my|the))?(?: (?:stocks?|shares|investments|holdings))?(?=\W*$)/i, 'can i withdraw $1 without selling anything'],
  [/\bhow much of (?:what(?:'s| is)|the money|everything|the total) (?:that's |that is )?(?:in (?:here|there|it|my account|the account)) is (?:just )?(?:my own|mine|my money|money i|what i|actually mine)\b[^?]*/i, 'how much of my account is money i put in vs growth'],
  [/\bhow (?:far |deep |badly |much )?(?:under ?water|in the red|in the hole) (?:is|are|am i (?:on|in|with)) (?:my |the )?/i, 'how much am i down on '], [/\babove water (?=(?:on|with)\b)/i, 'up '],
  [/\bhow (?:much of|big(?: of)?|bad) (?:a )?(?:hit|bite|beating|knock|loss|hammering|haircut) (?:did|have) (?:i|we|my account) (?:take|taken|took|get|suffer)(?=(?: (?:today|yesterday|this|last)\b.*)?\W*$)/i, 'how much did i lose'],
  [/\b(?:when(?:'s|s| is) (?:my |the )?(?:next )?pay ?day|when (?:do|will) i get (?:my )?(?:next )?money)(?=\W*$)/i, 'when is my next dividend'], [/\b(?:when|what day) (?:do|will|does|am i|should) (?:i )?(?:get(?:ting)?|receive) (?:the |my )?([a-z][a-z.&-]*) (?:money|check|cheque|cash)(?=\W*$)/i, 'when is the next $1 dividend'],
  [/\b(?:did|has) (?:the|my) deposit (?:from|of|i made)? ?((?:yesterday|today|last \w+|this \w+|on \w+)) (?:arrive|arrived|land|landed|go through|gone through|show up|clear|cleared|come in|came in|get here)(?=\W*$)/i, 'did i deposit anything $1'],
  [/^(\W*)(?:what(?:'s| is| was) )?(?:the |my )?(?:total )?(?:money|profits?|gains?|amount)?(?: i(?:'ve| have)?)? ?(?:made|earned|got)? ?(?:from|by|on) selling (?:stuff|stocks?|things|shares|anything)(?=\W*$)/i, '$1how much did i make on everything i sold'],
  // ---- A drop said as a noun ----
  [/\bwhat (?:would|does|will) (?:a|an|another) (?:[a-z0-9-]+ ){0,2}?(?:crash|drop|fall|correction|dip|decline) (?:of )?(\d+(?:\.\d+)? ?%)? ?(?:do|mean|cost)(?: to| for)? (?:me|my (?:account|portfolio))(?=\W*$)/i, (m, n) => (n ? `if everything drops ${n} how much do i lose` : m)],
  [/\bhow much (?:is|would be|money is) (?:a |an )?(\d+(?:\.\d+)? ?%) (drop|fall|rise|gain|dip|loss)(?: (?:in|for|to|in dollars|in money|for me|to me|on my (?:account|portfolio)|of my (?:account|portfolio)|dollars))*(?=\W*$)/i, (_, n, w) => `if everything ${/rise|gain/i.test(w) ? 'rises' : 'drops'} ${n} how much do i ${/rise|gain/i.test(w) ? 'gain' : 'lose'}`],
  // ---- Cash into shares, shares by name ----
  [/^(\W*)how many (?:more )?([a-z][a-z.&-]*) (?:shares )?(?:can|could) i (?:get|buy|afford)(?=\W*$)/i, (m, a, x) => (/^(?:shares|more|stocks|of|days|times)$/i.test(x) ? m : `${a}how many shares of ${x} can i buy with my cash`)],
  [/^(?!.*\b(?:if|sell|sold|buy|bought|more|add)\b)(.*)\bmy \d+(?:\.\d+)? ([a-z][a-z.&-]*) shares\b/i, '$1my $2 shares'],
  [/^(\W*)([a-z][a-z.&-]*(?: (?:plus|\+|and|&) [a-z][a-z.&-]*)+),? (?:as a|in|what) (?:percent(?:age)?|%|share)(?: of (?:my |the )?(?:account|portfolio|total|whole|everything))?(?=\W*$)/i, (_, a, x) => `${a}what percent of my portfolio are ${x.replace(/ (?:plus|\+|&) /gi, ' and ')}`],
  [/\bhow many (?:more )?([a-z][a-z.&-]*) shares (?:do i need |would i need |would it take )?to (?:get to|have|reach|own|be at|be worth|make) \$?(\d[\d,]*k?) ?(?:dollars|bucks)?(?: worth)?(?=\W*$)/i, (m, x, n) => (/\$|dollars|bucks|worth/i.test(m) ? `how much ${x} do i need to buy to have $${n} of ${x}` : m)],
  [/\bsince (?:i last|the last time i) (?:put (?:any )?money in|deposited|added (?:any )?money|made a deposit)\b/i, 'since my last deposit'],
  [/\bdoing (?:most of |all )?the heavy lifting\b/i, 'the best performer'], [/ of the (?:bunch|lot|pack)(?=\W*$)/i, ''],
  [/\bwhich (?:one |ones )?(?:of my )?(stocks?|holdings?|etfs?|funds?)(?: of mine| i own)? (?:has|have) (?:more than|at least|over) (doubled|tripled)(?=\W*$)/i, (_, w, v) => `which ${/etf|fund/i.test(w) ? 'etfs' : 'holdings'} are up more than ${/doubled/i.test(v) ? 100 : 200}%`],
  [/\bmy ([a-z][a-z.&-]*) stake\b/i, 'my $1 position'], [/\bhave i paid more for (?:my )?([a-z][a-z0-9&.' -]*?) than (?:it's|its|it is|they are|they're) worth(?: now)?(?=\W*$)/i, 'am i down on $1'],
  [/\bdid (?:my |the )?(dividends?|income) (?:beat|top|exceed) last (month|quarter|year)(?=\W*$)/i, 'did i get more $1 this $2 than last $2'], [/\b(?:what|which) (?:companies|stocks) are (?:in|held by|inside) both (?:of )?my (?:funds|etfs)\b/i, 'what do my funds have in common'],
  // ---- Funds' fees, targets ----
  [/\bhow much (?:do|are|is|does) (?:my |the |these |those )?(funds?|etfs?) (?:skim(?:ming)?|tak(?:e|ing)|shav(?:e|ing)|eat(?:ing)?|charg(?:e|ing)|pocket(?:ing)?)(?: (?:off|from|out of|away))*(?: (?:me|us|my (?:money|account|returns?)))?(?=\W*$)/i, 'how much do my funds cost a year in fees'],
  [/\bis my (?:allocation|mix|balance of stocks and funds) (?:off|out of (?:whack|line|balance)|still (?:ok|right|on target)|ok|right)(?=\W*$)/i, 'how far am i from my targets'], [/\bhow much (crypto|cash|(?:in )?(?:stocks|etfs|funds)) (?:am i supposed to|should i|did i (?:plan|want) to) (?:have|hold|own|be in)(?: (?:by|according to) my targets?)?(?=\W*$)/i, 'what is my target for $1'],
  [/^(\W*)(?:show |list |which are |what are |give me )?(?:me )?(?:the |my )?(?:ones|anything|any(?: (?:stocks?|holdings?))?|something) (?:that |which )?(?:are |is |has |have |was |were )?(up|down|fell|dropped|rose|gained|lost|climbed)(?: by)? (?=(?:more than|over|at least) \d)/i, (_, a, v) => `${a}which holdings are ${/up|rose|gain|climb/i.test(v) ? 'up' : 'down'} `],
  // ---- How something is doing ----
  [new RegExp(`\\b(?:how(?:'s|s| is| has| have)|is|are) ${X} (?:been )?treating (?:me|us|my (?:wallet|money|account|portfolio))( well| good| ok| okay| badly)?${WHEN}(?=\\W*$)`, 'i'), 'how is $1 doing$3'],
  [new RegExp(`\\b(?:what(?:'s|s| is)) (?:cooking|good|happening|going on|the (?:deal|story|word|latest)|up|new|poppin(?:g|')?) with ${X}${WHEN}(?=\\W*$)`, 'i'), 'how is $1 doing$2'],
  [new RegExp(`\\bhow(?:'d| did) ${X} turn out(?: for me)?(?=\\W*$)`, 'i'), 'how is $1 doing'], [new RegExp(`\\bhow(?:'s|s| is) ${X} (?:holding up|getting on|getting along|coming along|looking|faring|making out)(?: for me)?${WHEN}(?=\\W*$)`, 'i'), 'how is $1 doing$2'],
  [new RegExp(`\\b(?:is|are|was|were) ${X} (?:being )?(?:good|kind|nice|bad|mean) to me${WHEN}(?=\\W*$)`, 'i'), 'how is $1 doing$2'],
  [/^(\W*)how (?:bad|good|rough|ugly|great|awful|terrible) (?:was|is|were) (yesterday|today|this week|last week|this month|last month|it today|it yesterday|the damage today|the damage)(?=\W*$)/i, (_, a, w) => `${a}how did my account do ${w.replace(/^(?:it|the damage) ?/i, '') || 'today'}`],
  // ---- Made and lost ----
  [/\bhow much (?:did |do |have |has )?(?:i |we )?w[io]n (?=(?:with|on|from|in)\b)/i, 'how much did i make '], [/\bhow much (?:have i|did i|i have|i've|i) (?:won|win)\b/i, 'how much did i make'],
  [/\bhow much (?:did|has|have) ([a-z][a-z0-9&.' -]*?) (?:take|took|taken|cost(?= me (?:today|yesterday|this|last))|eat|eaten|knock(?:ed)?|shave|shaved|wipe|wiped|burn|burned) (?:away |off )?(?:from |of )?(?:me|us|my account|my portfolio)(?= (?:today|yesterday|this|last|so far)|\W*$)/i, 'how much did i lose on $1'],
  [/\bhow much (?:did|has|have) ([a-z][a-z0-9&.' -]*?) (?:add|added|put|bring|brought|given|give|hand|handed) (?:to )?(?:me|us|my account|my portfolio)(?= (?:today|yesterday|this|last)\b)/i, 'how much did i make on $1'],
  [/\b(?:biggest|worst|greatest|main) (?:disappointments?|duds?|flops?|letdowns?|let[- ]downs?|laggards?|stinkers?|mistakes?|regrets?|problem child|weak(?:est)? link|headaches?)\b/i, 'worst performer'], [/\b(?:my|the) (?:disappointments?|duds?|flops?|stinkers?|weakest link|problem child)\b/i, 'my worst performer'],
  [/\b(?:the |my )?(?:mvp|star performer|superstar|crown jewel|star of the show|golden goose|best horse|top dog|all[- ]star)\b(?: (?:of|in) (?:my|the) (?:portfolio|account|holdings))?/i, 'my best performer'],
  [/\brentabilit(?:y|ies)\b/gi, 'return'], [/\bbenefits? (?=(?:on|from|with) (?:my |the )?[a-z.]+\W*$)/i, 'gain '],
  [/\b(gain(?:ed)?|made|make|earned|up|profit|return|grown|lost)\b(.*?)\bsince (?:the )?(?:very )?(?:beginning|start|outset|day one)\b(?! of)/i, '$1$2since i bought'],
  [/\bhow much (?:did |have |has )?(?:my |the )?(?:portfolio|account|money|investments?) (?:gained|grown|made) (?:in total|overall|altogether)\b/i, 'how much am i up overall'],
  // "How much I have invested", "how much I gained".
  [/^(\W*)how much i (gain(?:ed)?|made|make|lost|lose|earned|earn|spent|spend|paid|pay|received|receive|deposited|deposit|withdrew|withdraw|bought|buy|sold|sell|put)\b/i, (_, a, v) => `${a}how much did i ${{ gained: 'gain', made: 'make', lost: 'lose', earned: 'earn', spent: 'spend', paid: 'pay', received: 'receive', deposited: 'deposit', withdrew: 'withdraw', bought: 'buy', sold: 'sell' }[v.toLowerCase()] ?? v.toLowerCase()}`],
  [/^(\W*)how (much|many) ((?!(?:do|did|does|would|could|can|should|will|might|may|must|had|if|that|of|is|are|was|have)\b)[a-z]+ )?i (have|own|hold)\b(?! (?:to|been|made|paid|got|gotten|put|spent|lost|earned|invested|deposited|received|bought|sold|withdrawn|gained|saved|added|taken)\b)/i, '$1how $2 $3do i $4'], [/^(\W*)(what|when|where) i (bought|sold|deposited|got)\b/i, (_, a, w, v) => `${a}${w} did i ${{ bought: 'buy', sold: 'sell', deposited: 'deposit', got: 'get' }[v.toLowerCase()]}`],
  // ---- The account and what is in it ----
  [/\b(?:my|the) (?:whole |entire )?(?:depot|trading depot|broker(?:age)? depot|securities account)\b/gi, 'my account'], [/\b(?:my )?liquidit(?:y|ies)\b(?! (?:ratio|of))/gi, 'my cash'], [/\bmy actions\b/gi, 'my stocks'], [/\b(in|of|on) (?:some|any|an|my) action\b(?=\W*$)/i, '$1 my stocks'],
  [/^(\W*)(?=.*\b(?:how much|money|balance|funds)\b)(?:(?:how much|what|whats|what's|the|all|my|total)(?: is| of)?(?: the| my)? )?(?:money|cash and stocks|balance|funds|stuff)?(?: (?:do i have|have i got|i have|i've got|is|there is|is there))? ?(?:in|on|inside|with) (?:my |the |this )?(?:robinhood|rh|app|here)(?: account| app)?(?: right now| now| today| currently| in total| altogether)?(?=\W*$)/i, '$1how much is my account worth'],
  [/\bwhat (?:does|do) (?:my |the )?(portfolio|account|holdings) (?:consist of|contain|comprise|look like|have in it|hold)\b/i, 'what do i own'], [/\bwhat (?:is|'s) (?:my |the )?(?:portfolio|account) (?:made (?:up )?of|composed of|comprised of)\b/i, 'what do i own'],
  [/\bhow (?:much|many)(?: money| cash)? (?:can|could|may) i (?:pull|take|withdraw|get|draw)(?: out)?( today| now| right now| tomorrow)? (?:without selling(?: anything| stocks| any(?:thing)?(?: stocks?)?)?|right away|immediately|straight away|as is)(?=\W*$)/i, 'how much cash do i have'],
  [/\b(?:account|portfolio|balance) (?:now|rn|right now|atm|at the moment)(?=\W*$)/i, 'account value'],
  [/\bhow many (?:different |separate |distinct |individual |single )*(?:companies|stocks|businesses)( do i (?:own|hold|have)| have i got)(?: (?:shares )?(?:directly|outright))\b/i, 'how many individual stocks do i have'],
  [/\b(did|has|have) (?:any |some |all )?(?:of my |my )?(?:money|cash|funds?|anything) (?:leave|left|gone out of|go out of|come out of|exit(?:ed)?) (?:the |my |this )?(?:account|portfolio|robinhood)\b/i, 'did i withdraw anything'],
  [/\bhow much (?:money )?(?:went|is|has gone|have i got) (?:in|into|sitting in) (?:the )?(?:market|stocks and funds|investments)(?:,? (?:vs\.?|versus|and how much|compared (?:to|with)|against|and) )(?:(?:just |is )?(?:sitting |lying |left )?(?:in |as )?cash)\b/i, 'how much do i have invested and how much cash do i have'],
  [/\b(?:invested|investments) (?:vs\.?|versus|against|compared (?:to|with)) (?:my )?cash\b/i, 'how much do i have invested and how much cash do i have'],
  [/^(\W*)(?:the |my )?(?:proportion|percentage|percent|share|fraction|number) of (?:my )?(holdings|stocks|positions|investments) (?:with (?:a )?(?:positive|gain|gains|profit|profits)(?: (?:total )?(?:returns?|gains?))?|in profit|in the green|making money)/i, '$1what percent of my $2 are up'],
  // ---- What was paid ----
  [/\b(what|how much)(?:'d| did) (i|we) give for\b/i, '$1 did $2 pay for'], [/\b(what|how much) did (?:i|we) (?:shell|fork|lay) out (?:for|on)\b/i, '$1 did i pay for'],
  [/\b(?:what(?:'s| is| was| were)?|where|at what(?: price)?) (?:did )?(?:i|my|we)? ?(?:buy|bought|get|got|come|came)[ -]in(?: price)?(?: at)? (?:on|for|with|to|of) (?=\S)/i, 'what is my average cost of '], [/\b(?:what price|at what price) did i (?:get|buy) into ([a-z][a-z0-9&.' -]*?)(?: at)?(?=\W*$)/i, 'what is my average cost of $1'],
  // ---- Dividends ----
  [/\bdividend (?:checks?|cheques?|money|deposits?)\b/gi, 'dividends'], [/\bhow much (?:did i get |have i (?:got|gotten|received|had) |came in |do i have |has come in )?from (?!(?:[a-z' ]* )?(?:interest|lending|loans|dividends?|sales?|selling|deposits?)\b)([a-z][a-z0-9&.' -]*?),? (?:so far )?((?:in |during |for )?(?:20\d\d|this (?:year|month|quarter|week)|last (?:year|month|quarter|week)|january|february|march|april|may|june|july|august|september|october|november|december|q[1-4](?: 20\d\d)?|(?:the )?(?:first|second|third|fourth) quarter)(?: so far)?)(?=\W*$)/i, 'how much dividends did i get from $1 $2'],
  [/^(\W*(?:what were |show |list |give me )?(?:the |my )?last (?:two|three|four|five|\d+) (?:dividends?|payments|payouts))[,;:]? (?:and )?(?:from )?(?:who|whom|which (?:companies|stocks|ones))(?: (?:from|were they(?: from)?|paid(?: them| me)?|are they(?: from)?))?(?=\W*$)/i, '$1'],
  [/\bbetween (?:now|today) and (?=\S)/i, 'by '], [/\bfrom (?:now|today) (?:until|till|to|through) (?=\S)/i, 'by '],
  // ---- Company inside a fund, or with them ----
  [/,? (?:including|counting|with|plus|and also|incl\.?) (?:what|whatever|the part|the bit|the shares|those) (?:(?:is |that is |that's )?(?:in|inside|held by|through|owned by) )?(?:my |the )?(?:[a-z]{2,5}|funds|etfs)(?:(?: and|,| &) (?:my |the )?[a-z]{2,5})*(?: (?:hold|holds|have|has|own|owns|contain|contains)(?: of it| too)?)(?=\W*$)/i, ' including through my funds'],
  [/\b(?:a )?(bigger|larger|smaller) (?:part|share|piece|slice|chunk|portion|weight) of (?=[a-z]{2,5} (?:or|than|vs))/i, '$1 percent of '],
  // ---- Targets ----
  [/\bhow much more (?:of )?([a-z][a-z .&-]*?) (?:do i need |would i need |should i buy |must i buy )?to (?:get|be|reach|hit|have)(?: (?:to|at|up to))?( \d+(?:\.\d+)? ?%) ([a-z]+)\b/i, 'how much $1 do i need to buy to be at$2 $3'],
  // ---- A share up by so much ----
  [/^(\W*(?:is|are) my [a-z][a-z0-9&.' -]*? )(up|down) (?=\d+(?:\.\d+)? ?(?:%|percent)(?: (?:yet|already|now|since i bought(?: it)?))?\W*$)/i, '$1$2 at least '],
  // ---- The highest day ----
  [/\b(?:which|what) day(?: (?:in |of )?(this|last) (week|month|year))? (?:was|were) (?:it|my account|i|the account|my portfolio) (?:at (?:its|the|my) )?highest(?: in (?:the )?(\w+))?(?=\W*$)/i, (_, a, b, c) => `what was the highest value of my account${a ? ` ${a} ${b}` : ''}${c ? ` in ${c}` : ''}`],
  // ---- The most ever paid ----
  [/\b(?:what(?:'s| is| was)?|whats) the (most|least|highest|lowest) (?:i(?:'ve| have)?(?: ever)? paid|i ever paid) for (?:a |one |an )?(?:share|unit|coin)?(?: of)? ?(?:my )?([a-z][a-z0-9&.'-]*)(?=\W*$)/i, (_, a, b) => `what is the ${/most|high/i.test(a) ? 'highest' : 'lowest'} price i paid for ${b}`],
  [/\b(?:what(?:'s| is)|whats|how much is) (?:my )?([a-z][a-z0-9&.' -]*?) worth (?:now )?(?:compared (?:to|with)|vs\.?|versus|against) (?:when i (?:bought|got) (?:it|them)|what i paid(?: for (?:it|them))?)(?=\W*$)/i, 'how much is my $1 worth and what did i pay for it'],
  [/,? (?:and )?not (?:in )?(?:percent(?:ages?)?|%|dollars|\$)(?=\W*$)/i, ''],
  [/\b(?:average|avg) (?:amount|sum|size) (?:that )?i (deposit|withdraw|buy|sell)(?:ed)?(?: each time| at a time)?(?=\W*$)/i, (_, v) => `average ${{ deposit: 'deposit', withdraw: 'withdrawal', buy: 'buy', sell: 'sale' }[v.toLowerCase()]}`],
  [/\bhow much of my (?:portfolio|account|money) is (?:losing money|in the red|under ?water|down|in losers?)(?=\W*$)/i, 'how much are my losing holdings worth'], [/\bhow much of my (?:portfolio|account|money) is (?:making money|in the green|in profit|up|in winners?)(?=\W*$)/i, 'how much are my winning holdings worth'],
  [/\bhow much (?:money )?(?:do i have|have i got|is) (?:tied up |sitting |stuck )?in (?:my )?(losers|losing (?:stocks|positions|holdings)|winners|winning (?:stocks|positions|holdings))(?=\W*$)/i, (_, w) => `how much are my ${/^los/i.test(w) ? 'losing' : 'winning'} holdings worth`],
  [/^(\W*)which (stock|holding|one|fund|etf|company|position)(?: of mine)? (?:has|have) (?:hurt|cost|burned|killed|damaged) me (?:the )?most(?=\W*$)/i, '$1which $2 lost me the most since i bought'],
  // ---- Lists put in order ----
  [/^(\W*)(?:rank|sort|order|list) (?:all )?my (holdings|stocks|positions|etfs|funds) (?:by|from|in order of) (?:total )?(?:gains?|returns?|profits?|performance|best to worst|gain or loss)(?=\W*$)/i, '$1how much have i made on each holding'],
  [/^(\W*(?:list |show |give me )?(?:my |all )?(?:holdings|stocks|positions))(?: (?:sorted|ranked|ordered|in order))? (?:by|of) (?:today'?s?|daily|the day'?s?) (?:% |percent(?:age)? |biggest )?(?:change|move|moves|gain|gains|performance)(?=\W*$)/i, 'how much is each holding up or down today'],
  // ---- What was paid in, what is paid out ----
  [/^(\W*)how much (?:did|have) i invest(?:ed)?(?: (?:in total|altogether|overall|all together|in all|so far))+(?=\W*$)/i, '$1how much did i pay for all my holdings'],
  [/\b(?:throw|threw|thrown|toss|tossed|cough up|coughed up|hand|handed|slip|slipped|kick|kicked) (?:me|my way|over to me|at me)\b/i, 'pay me'],
  [/\bwhich (?:one )?(?:of my )?(funds?|etfs?) (?:costs?|charges?|is charging|is costing)(?: me)? (?:the )?most(?: (?:in fees|a year|to (?:own|hold)))?(?=\W*$)/i, 'how much do my funds cost a year in fees'],
  [/\b(?:how much|what (?:part|portion|share|percent(?:age)?)) of my (?:portfolio|account|money|holdings) (?:pays?|gives?|earns?|makes?|is paying)(?: me)?(?: out)? (?:a )?dividends?(?=\W*$)/i, 'how much do i have in dividend payers'],
  [/^(\W*)(?:everything|all(?: of it)?|my (?:account|portfolio|holdings|stuff)) (?:except(?: for)?|but|besides|without|minus|excluding|not counting|other than|apart from) ([^,?]+?),? (?:what(?:'s|s| is| are)?|how much(?:'s| is| are)?) (?:it|that|they|those)(?: all)? worth(?=\W*$)/i, '$1how much is my account worth without $2'],
  [/\b(?:what|how much) (?:did i pay|i paid|i pay|have i paid|do i pay) on average (?:for|per) (?:each|every)(?: one)?(?: of my| of the)? ?(?:stocks?|holdings?|positions?|investments?|shares?|company|companies)?(?=\W*$)/i, 'what is my average cost for each holding'],
  // ---- Somebody else's word for it ----
  [/^\W*(?:my |our |the )?[a-z]+ (?:thinks|says|said|reckons|claims|believes|swears|is sure|insists) (?:that )?(?:we|i)(?:'ve| have)? (lost|made) (?:some )?money((?: (?:today|yesterday|this \w+|last \w+|on [a-z.]+))*),? (?:did|have|is that right|right|is it true|true)(?: (?:we|i|so))?(?=\W*$)/i, (_, v, t) => `did i ${/lost/i.test(v) ? 'lose' : 'make'} money${t}`],
  [/^(\W*)how (?:is|are) going (.+?)(?=\W*$)/i, '$1how is $2 doing'], [/^(\W*)how goes (?:it with )?(.+?)(?=\W*$)/i, '$1how is $2 doing'],
  [new RegExp(`^(\\W*)(?:what(?:'s|s| is| does)) ${X} (?:looking|look) like${WHEN}(?=\\W*$)`, 'i'), '$1how is $2 doing$3'],
  [/^(\W*)(?:rate|grade|score|review|recap|sum up) (?:my |the )(day|week|month)(?=\W*$)/i, (_, a, w) => `${a}how did my account do ${w.toLowerCase() === 'day' ? 'today' : `this ${w}`}`],
  [/^(\W*(?:did|has|have) (?:my )?[a-z][a-z0-9&.' -]*?) moon(?:ed)?(?= |\W*$)/i, '$1 go up'],
  // ---- How fresh the numbers are ----
  [/^\W*how (?:old|fresh|recent|current|up[- ]to[- ]date) (?:is|are) (?:this|the|these|those|your|my|that)(?: (?:info|information|data|numbers?|figures?|prices?|stuff|account data|snapshot|reading))?(?: (?:you(?:'re| are)? (?:using|have|showing)|here))?\W*$|^\W*when (?:was|were|did) (?:this|the|these|those|your|my|that|you)(?: (?:info|information|data|numbers?|figures?|prices?|account|page))?(?: (?:you(?:'re| are)? (?:using|have|showing)|here))?(?: last)? (?:updated?|refresh(?:ed)?|read(?: my account)?|checked|synced|pulled|loaded)(?: last)?\W*$/i, 'data freshness'],
  // ---- Small things around a question ----
  [/^(\W*)dose (?=[a-z.]+)/i, '$1does '],
  [/^(\W*)(?:please )?(?:state|provide|specify|indicate|name|report|present|display|supply|furnish|disclose|confirm|calculate|compute|determine|tell|give)(?: (?:me|us))?(?: with)? (?=(?:the|my|all|total|average|how|what)\b)/i, '$1'],
  [/,? (?:i think|i believe|i guess|i reckon|maybe|probably|i want to say) (?:it was |that was |it's |on |it )*(?:on )?(?:a )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?=\W*$)/i, ''],
  [/,? (?:i )?(?:need|want|require) (?:at least )?\d+(?: shares)? (?:for|to (?:do|write|sell|run)) (?:a |my |some )?(?:covered calls?|options?|calls?)(?=\W*$)/i, ''], [/ (?:for|to (?:write|sell|do)) (?:a |some )?covered calls?(?=\W*$)/i, (m, at, s) => (/\b(?:enough|at least|100)\b/i.test(s) ? ' for 100 shares' : m)],
  [/^\W*(?:i'?m |i am )?not (?:really |quite )?sure (?:how|if|where) (?:to|i can|i should) (?:ask|say|put|word|phrase|start)(?: (?:this|it|that))?(?: right| properly)?,? ?(?:but|so|and)?,? (?=\S+ \S+)/i, ''],
  [/\byear[- ]to[- ]date\b/gi, 'ytd'], [/,? (?:sorted |ordered |ranked |in )?(?:descending|high(?:est)? to low(?:est)?|big(?:gest)? to small(?:est)?)(?: order)?(?=\W*$)/i, ''], [/\bacross (?=(?:all )?(?:of )?(?:my|the) )/gi, 'of '], [/\ba new (?=[a-z.]+ share\b)/gi, 'a '],
  [/\bi\.?e\.?,? /gi, ''], [/^(\W*(?:what|how|which|who|when|where)\b.*?),? again(?=\W*$)/i, '$1'], [/\b(?:good old|good ol'?|lil|ole) /gi, ''],
  [/\bsince (?:the )?summer\b/i, (m, at, s) => 'since sep 1'],
];

const CHAT = /^\W*(?:my|our) (?:late )?(?:husband|wife|son|daughter|dad|father|mom|mother|grandson|granddaughter|kids?|brother|sister|ex) (?:set (?:this|it) up|handled|used to handle|did|took care of|opened|gave me|bought me)\b[^?]*$|^\W*(?:good )?(?:morning|evening|afternoon)\W*$|^\W*(?:(?:hi|hey|hello|hiya|yo|ok|okay|oh|ah|well|so|right|great|good|nice|interesting|curious|funny|cool|lovely|perfect|awesome|sweet|damn|dang|ugh|hmm+|wow|whoa|yes|yeah|yep|no|nope|sure|fine|thanks|thx|cheers|sorry|please|lol|haha|there|again|everyone|all|dear|you|guys)[\s,]*)+\W*$|^\W*(?:thank(?:s| you)\b.*|(?:it'?s |its )?me again|i bet\b.*|(?:i )?wish i\b.*|i'?m (?:not|no) (?:very |so |too |any )?(?:good|great) (?:with|at)\b.*|(?:ok |okay )?(?:it'?s|its|it has|been) (?:been )?a (?:long )?while|long time no see|hope you'?re well|how are you.*|good call|just (?:checking|wondering|curious)|i (?:can'?t|cannot|don'?t|do not) (?:remember|recall)|no idea|never mind|(?:i )?hope (?:that|this) makes sense|(?:i )?just (?:got|came) (?:back|home|in)\b.*|bear with me.*|not (?:good|great).*|(?:ok |okay )?i'?m back|you know what|by the way|btw|quick (?:one|question))\W*$/i;
/** The text without sentences that only greet, thank or sigh. Null when there are none, or nothing would be left. */
export function withoutChat(text) {
  const parts = String(text).split(/(?<=[.!?;])\s+|\s+(?=(?:and|but|so)? ?(?:what|how|which|when)\b.*\?)(?<=[.!?,;]\s+)/).filter(Boolean);
  if (parts.length < 2) { const m = String(text).match(/^([^,.;!?]{2,40}),\s+(.+)$/); return m && CHAT.test(m[1]) && /\S+ \S+/.test(m[2]) ? m[2] : null; }
  const kept = parts.filter((p) => !(CHAT.test(p) && !/\d/.test(p)));
  return kept.length && kept.length < parts.length ? kept.join(' ') : null;
}

/** The question with everyday wordings put plainly; the same text when none applies. */
export function said(text) {
  let s = spelt(String(text));
  for (const [re, to] of RULES) s = s.replace(re, to);
  return plainly(s.replace(/\s+/g, ' ').trim());
}

const ASK = /^\W*(?:how|what|whats|what's|which|when|whens|who|where|is|are|am|do|does|did|was|were|has|have|had|can|could)\b/i;
const ASKED = /\b(?:how|what|whats|which|when|who|where|is|are|am|do|does|did|was|were|has|have|had|can|could|would|will|if|should|show|list|compare|sell|sold|buy|bought)\b/i;
const POINTS = /\b(?:its|it's|it|that one|that|this one|this(?! (?:day|week|month|quarter|year))|they|them|those|these|he|she|him|her|his|the thing)\b/i;
/**
 * "Coke stock, what did I give for it?", "SCHD vs VOO, which made me more
 * money": the subject put into the question. read: readQuestion for a text.
 * Null when the text isn't one subject and then one question.
 */
export function joined(text, read) {
  const m = String(text).match(/^\W*((?:[^,:;.?!]|\.(?=\S)){2,48}?)(?:\s*[,:;?]|\s*\.(?=\s)|\s+-)\s+(.+)$/);
  if (!m) return null;
  const [, head, tail] = m;
  if (!ASK.test(tail) && !/\b(?:how much|how many|what|when|worth)\b/i.test(tail) || ASKED.test(head) || /[;?!.]\s+\S/.test(tail) || / (?:and|then) (?:how|what|which|when)\b/i.test(tail)) return null;
  const h = read(head.replace(/^(?:and|so|ok|about|regarding|for|on|as for|the|my|our|of|out of) /i, ''));
  const real = h.tokens.filter((t) => t.tag !== 'FILL');
  if (!real.length || h.unknown.length || h.note || h.nums.length || !real.every((t) => ['SYM', 'GROUP', 'TIME', 'THAN', 'SHARES', 'HOLDINGS', 'PORTFOLIO', 'ALL', 'TOTAL', 'CASH'].includes(t.tag))) return null;
  const only = (...tags) => real.every((t) => tags.includes(t.tag));
  const q = tail.replace(/[?.!\s]+$/, '');
  const t = read(q);
  const end = (x) => [x.replace(/\s+/g, ' ').trim()];
  const names = h.syms.map((s) => s.symbol);
  if (only('SYM', 'THAN', 'SHARES', 'GROUP') && names.length + h.groups.length > 0) {
    if (t.syms.length || t.groups.length) return null;
    const who = names.length ? names.join(' and ') : `my ${real.find((x) => x.tag === 'GROUP').text}`;
    if (names.length === 2 && /\bwhich\b|\bmore\b|\bbetter\b/i.test(q)) return end(`${q}, ${names[0]} or ${names[1]}`);
    if (names.length + h.groups.length > 1 && !names.length) return null;
    if (POINTS.test(q)) return end(q.replace(POINTS, (w) => (/^(?:its|his|her)$/i.test(w) ? `${who}'s` : who)));
    return [`${q} ${who}`, `${q} on ${who}`, `${q} from ${who}`, `${q} of ${who}`];
  }
  if (only('TIME') && !t.time) return end(`${q} ${real[0].text}`);
  if (only('HOLDINGS', 'ALL', 'TOTAL', 'PORTFOLIO') && (POINTS.test(q) || /^\W*(?:which|how many)\b/i.test(q))) return POINTS.test(q) ? end(q.replace(POINTS, 'my holdings')) : end(q.replace(/^(\W*(?:which|how many))(?: one| ones)?\b/i, '$1 of my holdings'));
  return null;
}
