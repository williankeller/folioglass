// Puts a question in plainer words before Ask's calculator reads it: takes off
// what people say around a question ("hey, can you pull up"), and turns a few
// roundabout ways of asking into the direct one ("for how much is Apple
// selling" is "what is the price of Apple").
//
// Every rule must keep the meaning exactly. A word that could change the answer
// is never dropped here: what isn't matched stays, and a word the reader doesn't
// know still means a decline. Pure functions, no browser APIs.

import { said } from './calc-said.js';

/** What asking to see something sounds like, after "can you", "I want to" or on its own. */
const SEE = '(?:see|seem|view|check(?: on| out)?|look (?:at|up|over|into)|take a (?:quick )?look at|have a (?:quick )?look at|know|find out|hear|review|read|pull up|bring up|go over|learn|be told|be shown|figure out|look)';
const SHOW = '(?:tell(?: me| us)?|show(?: me| us)?|give(?: me| us)?|let (?:me|us) (?:know|see|look at|have|check)|read (?:off|out|back)?(?: ?(?:to|for) (?:me|us))?|read (?:me|us)|display|pull up|bring up|pull(?= (?:my|the)\\b)|(?:get|send|bring|fetch)(?: me| us)(?! (?:\\$?\\d|an? (?:share|coin|stock)|one|two|three|four|five|ten|some|more)\\b)|find(?: me| out)?|provide(?: me| us)?(?: with)?|look up|look at|go over|run through|walk me through|go through|check(?: on| out)?|review|remind me(?: of)?(?! to\\b))';
/** "Get" and "have" also mean buying and holding: only with something to look at after them. */
const NOUN = '(?:(?:my|the|an?|all|some|any|more|current|recent|latest|last|full|total|of) )*(?:lists?|transactions?|trades?|purchases|orders?|history|activity|balances?|price|prices|quote|value|total|info|information|data|details|summary|overview|breakdown|update|rundown|look|amount|numbers|statement|income|dividends?|portfolio|account|holdings|positions)\\b';
const POLITE = '(?:(?:please|pls|plz|kindly|just|also|quickly|maybe|possibly|really|actually|first|now) )*';
const HELLO = /^\W*(?:(?:hey|hi|hello|hiya|yo|ok|okay|yes|yeah|yep|yup|sure|great|perfect|awesome|alright|sorry|oh|excuse me|good (?:morning|afternoon|evening|day)|thanks|thank you|please|pls|plz)(?: there| again| buddy| mate| bro| dude| man| everyone| all)?\b[\s,!.:;-]+)(?=\S)/i;
const BOTS = 'alexa|cortana|olly|bixby|siri|jarvis|claude|chatgpt|gemini|robinhood|folioglass|assistant|computer';
const ASKING = "(?:what|whats|what's|how|hows|how's|when|whens|when's|which|who|where|is|are|am|do|does|did|has|have|was|were|can|could|would|will|please|tell|show|give|list|check|pull|bring|read|find|get|let|display|i|my)\\b";
/** "Hey Google" is a phone's assistant, "Google" alone a company. "Siri" is a ticker unless a question follows. */
const BOT = new RegExp(`^\\W*(?:(?:hey|ok|okay|hi|hello|yo)\\W+(?:google|${BOTS})\\b[\\s,!.:;-]+(?=\\S)|(?:${BOTS})\\b[\\s,!.:;-]+(?=${ASKING}))`, 'i');

const LEADS = [
  `(?:can|could|would|will|can't|couldn't) (?:you|u|we|ya) ${POLITE}(?:be able to )?${POLITE}(?=${SHOW}\\b|list\\b|calculate\\b|compute\\b|work out\\b|explain how much\\b)`,
  `(?:would|do) you mind (?=(?:telling|showing|giving|checking|pulling|reading)\\b)`,
  `(?:telling|showing|giving) (?:me|us) `,
  `(?:are you able to|is it possible for you to|if you (?:can|could|would)|i(?:'d| would) appreciate it if you (?:can|could|would)|i (?:want|need|would like|'d like) you to) ${POLITE}(?=${SHOW}\\b)`,
  `(?:can|could|may|might) (?:i|we) ${POLITE}(?:${SEE}|(?:get|have)(?= ${NOUN})) `,
  `(?:i|we)(?:'d| would|'ll| will)? ?${POLITE}(?:want|wanna|need|have|like|love|wish|gotta|am trying|'m trying|was trying|was hoping|am hoping|am looking|'m looking|was looking|have got)(?: to)? ${POLITE}(?:${SEE}|get(?= ${NOUN})) `,
  `(?:i am|i'm|im|i was|just|was)? ?${POLITE}(?:wondering|curious|asking)(?: about| to know)? (?!about)`,
  `(?:do you (?:happen to )?know|do you have any idea|any idea|any chance you know|you know|i don't know|i dont know|i wonder|i forgot|i forget|can't remember|i can't remember|i do not know) (?=(?:what|how|when|which|if|whether|where|my)\\b)`,
  `${POLITE}${SHOW} ${POLITE}(?=(?:my|the|an?|all|some|any|more|what|whats|what's|how|when|which|if|whether|where|who|about|something|every|each|on|of|i|is)\\b|\\S)`,
  `${POLITE}(?:show(?: me)?|display|pull up|bring up|fetch|give me|provide(?: me with)?|read (?:off|out)(?: to me)?|find) `,
  `(?:i|we)(?:'d| would)? ${POLITE}(?:need|want|like) (?=${NOUN})`,
  `(?:let's|lets|let us) ${POLITE}${SEE} `,
  `(?:please|kindly|just) `,
  `(?:something|anything|everything|a (?:bit|little)(?: more)?|more|all) about (?=(?:my|the)\\b)`,
].map((s) => new RegExp(`^\\W*${s}`, 'i'));
/** Leads after which "if" asks a yes-or-no question instead of supposing something. */
const WHETHER = /\b(?:tell(?: me| us)?|know|see|check|wondering|curious|wonder|find out|idea|say|look|remember|forgot|forget|figure out)\W*$/i;

const TAILS = /[\s,]+(?:(?:if|when(?:ever)?) you (?:can|could|may|please|want|will|don'?t mind|do not mind|get a chance|have a (?:minute|moment|second|chance))|if (?:possible|that's ok|that is ok|it's possible|you please)|real quick|really quick|asap|by any chance|please|pls|plz|thanks(?: a lot| so much| in advance)?|thank you(?: so much| very much)?|thx|buddy|mate|bro|dude|alexa|cortana|olly|ok|okay)(?=\s*[?.!]*\s*$)/i;

/** "Whether my account is up" -> "is my account up". Left alone when the verb isn't found. */
function asked(s) {
  const m = s.replace(/^(\W*(?:if|whether)(?: or not)? i)'?m\b/i, '$1 am').match(/^\W*(?:if|whether)(?: or not)? (i|we|there|my [a-z' -]+?|the [a-z' -]+?|[a-z.$]+(?: [a-z]+)?) (am|are|is|was|were|has|have|had|own|hold|made|lost|got|will|did|do|does)\b(.*)$/i);
  // "If NVDA is down 10%, what do I lose" supposes; it doesn't ask.
  if (!m || /\b(?:what|how|would|could)\b/i.test(m[3])) return s;
  const [, who, verb, rest] = m;
  const v = verb.toLowerCase();
  if (/^(own|hold)$/.test(v) || (v === 'have' && /^(i|we)$/i.test(who) && !/^ (?:been|made|gained|lost|got|gotten|received|earned|sold|bought|paid|spent)\b/i.test(rest))) return `do ${who} ${verb}${rest}`;
  if (v === 'had') return s; // "if I had sold" is a past that didn't happen
  if (/^(made|lost|got)$/.test(v)) return `did ${who} ${{ made: 'make', lost: 'lose', got: 'get' }[v]}${rest}`;
  return `${verb} ${who}${rest}`;
}

/** How people type in a hurry. Only forms that are no ticker and no other word where they stand. */
const QUICK = [
  // "What'd I pay": did, unless something is supposed.
  [/^(?!.*\bif\b)(.*?)\b(what|how much|how many|when|where|who|how)(?:'d| d) (i|we|it|my|he|she|they)\b(?! (?:have|like|be|get)\b)/i, '$1$2 did $3'],
  [/\bam i having\b/gi, 'do i have'], [/\bi(?:'m| am) having\b/gi, 'i have'],
  [/\bgimme\b/gi, 'give me'], [/\blemme\b/gi, 'let me'], [/\btryna\b/gi, 'trying to'], [/\balot\b/gi, 'a lot'], [/\bhowmuch\b/gi, 'how much'], [/\bhowmany\b/gi, 'how many'],
  [/^(\W*)(?:wut|wht|wat)(s?)\b/i, '$1what$2'], [/\bshw\b/gi, 'show'], [/\bspnd\b/gi, 'spend'], [/\b(do|go)in\b/g, '$1ing'], [/\b(?:2day|tdy|2dy)\b/gi, 'today'], [/\bacc(?:n?t)\b/gi, 'account'], [/\bamt\b/gi, 'amount'], [/\b(?:txns|trxns)\b/gi, 'transactions'],
  [/\b(how|what|where|which|who|when) r\b/g, '$1 are'], [/\b(can|could|would|will|do|did|have) u\b/g, '$1 you'], [/ rn(?=\s*[?.!]*$)/g, ' right now'], [/\btill?\b/g, 'until'], [/\b(how much|how many|what)(?: do)? (?:u|you) think (?=(?:i|we|my)\b)/gi, '$1 '],
];

/** What people throw in while typing: no question needs it. In capitals it may be a ticker. */
const NOISE = '(?:lol|lmao|lmfao|rofl|haha(?:ha)*|hehe|omg|tbh|ngl|smh|bruh|bro|dude|yo|homie|ugh+|damn|dang|wow|whoa|umm*|hmm+|uh+|well|man|geez|jeez|sheesh|oof|welp|honestly|serious question|real question|dumb question|stupid question|noob question|random question|just curious|out of curiosity|no rush)';
const NOISE_FIRST = new RegExp(`^\\W*${NOISE}\\b(?:[\\s,!.:;-]+but\\b)?[\\s,!.:;-]+(?=${ASKING}|\\$?[a-z.]+\\b)`);
const NOISE_LAST = new RegExp(`(?<=\\S \\S.*)[\\s,]+(?:lol|lmao|lmfao|rofl|haha(?:ha)*|hehe|omg|tbh|ngl|smh|bruh|bro|dude|fam|yo|homie|ugh+|tho|though|btw|fyi|man)(?=\\W*$)`);
/** Only where a question word or two more words follow, so that "bro price" stays a question about BRO. */
const noise = (s) => {
  let out = s;
  for (let was; was !== out;) {
    was = out;
    const m = out.match(NOISE_FIRST);
    const rest = m ? out.slice(m[0].length) : '';
    if (m && (new RegExp(`^${ASKING}`, 'i').test(rest) || (/[,!.:;-]/.test(m[0]) && /\S/.test(rest)) || rest.split(' ').length >= 3 || !/\b(?:bro|yo|man|dude|well)\b/.test(m[0]))) out = rest;
    out = out.replace(NOISE_LAST, '');
  }
  return out;
};

/** Two people with one account: "are we up", "our balance". WE is a company. */
const HOUSEHOLD = [[/\b[Aa]re we\b/g, 'am i'], [/\b[Ww]ere we\b/g, 'was i'], [/\b[Ww]e are\b|\b[Ww]e're\b/g, 'i am'], [/\b[Ww]e were\b/g, 'i was'], [/\b(?:[Ww]e|(?<=\b(?:do|did|have|can|would|should|will|had) )us)\b/g, 'i'], [/\b[Oo]ur\b/g, 'my']];

/** "1w", "3mo", "30d" in full. "1m" stays: a month, or a million? */
const SHORT_UNIT = { d: 'day', w: 'week', wk: 'week', mo: 'month', mth: 'month', yr: 'year', y: 'year' };
const spans = (s) => s.replace(/(?<![\d$.,])(\d{1,3}) ?(d|w|wks?|mos?|mths?|yrs?|y)\b(?! ?[/.'])/gi, (_, n, u) => { const unit = SHORT_UNIT[u.toLowerCase().replace(/(?<=..)s$/, '')] ?? SHORT_UNIT[u.toLowerCase()]; return `${n} ${unit}${n === '1' ? '' : 's'}`; });
/** "NVDA 1 week", "2 week p&l": the last week. Only next to a name or a word for a change. */
const SPAN = /(?<!\d )\b(\d{1,3}|one|two|three|four|five|six|twelve) (day|week|month|quarter|year)s?\b/i;
const CHANGES = /^(?:my|the|total|overall|account|portfolio|port|stocks?|etfs?|crypto|holdings?|price|return|returns|performance|gains?|loss|losses|change|moves?|p&l|pnl|p\/l|pl|on|in|of|for|dividends|and|or)$/i;
function lastSpan(s) {
  const m = s.match(SPAN);
  if (!m) return s;
  const rest = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.replace(/[?.!]+\s*$/, '').replace(/\s+/g, ' ').trim();
  const words = rest.replace(/^(?:what's|whats|what is|show) (?=(?:my|the)\b)/i, '').split(' ').filter(Boolean);
  if (!words.length || words.length > 6 || /[\d,;?]|\b(?:last|past|next|previous|first|every|each|this)\b/i.test(rest) || words.filter((w) => !CHANGES.test(w)).length > 1) return s;
  return `${rest} last ${m[1]} ${m[2]}${/^(?:1|one)$/i.test(m[1]) ? '' : 's'}`;
}

const DAYS_PL = '(p&l|p/l|pnl|pl|gains?|loss(?:es)?|returns?|change|move|performance)';
const OTHER_TIME = '(?!.*\\b(?:yesterday|today|last|this|past|since|ago|per|by|each|every|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\b)';
/** What isn't a holding in "how much X do I have left". */
const NOT_LEFT = '(?!(?:money|cash|time|room|space|more|income|dividends?|interest|days?|weeks?|months?|do|will|would|is|of|profit|buying|have|did|am|can|could|was|had)\\b)';
const COUNTED = '(?:holding|position|stock|etf|fund|investment|company|coin|asset)';
/** Whole questions people type, before anything is taken off the front. */
const EVERYDAY = [
  // ---- What do I own ----
  [/^\W*(?:(?:list|show|display|see|view|give|pull up)(?: me| us)? )?(?:(?:all|all of) )?my (?:stuff|things)\s*[?.!]*$/i, 'what do i own'],
  [/^\W*(?:list|show|display|view)(?: me| us)? (?:everything|it all|all of it|all of them|them all|all|the lot|the whole thing)(?: (?:that )?i(?: own|'ve got| have| hold| got))?\s*[?.!]*$/i, 'what do i own'],
  [/^\W*what(?:'s| is|s)? (?:all )?(?:in|inside) (?:here|there|this account)\s*[?.!]*$/i, 'what do i own'],
  [/^(\W*what(?: stocks| things| all)? do i) (?:actually|really|even) (own|have|hold)(?=\s*[?.!]*$)/i, '$1 $2'],
  // ---- Each one ----
  [new RegExp(`\\b(?:how much|what)(?: money)?(?: is| are|'s|s)? (?:each|every)(?: single)?(?: one)?(?: of)?(?: my)? ?(${COUNTED})?s?(?: i (?:own|have|hold))?(?: is| are)? (?:worth|valued at)\\s*[?.!]*$`, 'i'), (_, x) => `value of each ${x ?? 'holding'}`],
  [new RegExp(`\\bhow much(?: money| cash)?(?: do i have| i have| have i got| is)? in (?:each|every)(?: one)?(?: of)?(?: my)? ?(${COUNTED})?s?\\s*[?.!]*$`, 'i'), (_, x) => `value of each ${x ?? 'holding'}`],
  [new RegExp(`\\bhow much of (?:each|every)(?: one)?(?: of)?(?: my)? ?(${COUNTED})?s? (?:do i|i) (?:own|have|hold)\\s*[?.!]*$`, 'i'), (_, x) => `value of each ${x ?? 'holding'}`],
  [new RegExp(`\\b(?:value|worth) (?:per|by|for each|of every) (${COUNTED})s?\\s*[?.!]*$`, 'i'), 'value of each $1'],
  [new RegExp(`\\b(?:how much|what) are (?:all )?(?:of )?my (${COUNTED})s worth (?:individually|separately|each|one by one)\\s*[?.!]*$`, 'i'), 'value of each $1'],
  [/^\W*(?:break down|breakdown(?: of)?) (?:what|how much) (?:each|every)(?: one)? is worth\s*[?.!]*$/i, 'value of each holding'],
  // "How many shares of each".
  [new RegExp(`\\bhow (?:many|much)(?: shares)? of (?:each|every)(?: one)?(?: of)?(?: my)? ?(${COUNTED})?s?(?: do i (?:have|own|hold)| i (?:have|own|hold))?\\s*[?.!]*$`, 'i'), (_, x) => `list shares of each ${x ?? 'holding'} i have`],
  // ---- Counting shares ----
  [/\b(?:total |the )*(?:number|count|sum|total)(?: number)? of (?:all )?(?:of )?(?:my |the |stock )?shares(?= (?:i |of |in |across |do )|\s*[?.!]*$)/i, 'how many shares'],
  [/\bhow many shares (?:in|across|over) (?:all )?(?:of )?my\b/i, 'how many shares of my'],
  [/^\W*how many shares\s*[?.!]*$/i, 'how many shares do i have'],
  [/^\W*(?:how many|total(?: number of)?|number of) (etf|stock|fund) shares(?: do i (?:have|own))?\s*[?.!]*$/i, 'how many shares of $1s do i have'],
  // ---- What's left of a holding: what you have, unless a sale is supposed ----
  [new RegExp(`^(?!.*\\b(?:if|after|sell|selling|sold|buy|buying|of my|until|till)\\b)(\\W*how (?:much|many)(?: shares of)? ${NOT_LEFT}.+?) (?:do i (?:still )?have|do i (?:still )?own|i(?:'ve| have)? got|i have|have i got|is|are|remains?)(?: still)? left(?: over)?(?: (?:in|on) my (?:account|portfolio))?\\s*[?.!]*$`, 'i'), '$1 do i have'],
  [new RegExp(`^(?!.*\\b(?:if|after|sell|selling|sold|buy|buying|of|until|till)\\b)(\\W*how (?:much|many) ${NOT_LEFT}\\S+(?: \\S+)?) (?:left|remains?|remaining)(?: over)?\\s*[?.!]*$`, 'i'), '$1 do i have'],
  [/^(\W*how much(?: money)? do i have) left in (?!(?:my )?(?:account|robinhood|portfolio|cash|buying|the bank|total|all)\b)(\S+(?: \S+)?)\s*[?.!]*$/i, '$1 in $2'],
  [/^\W*(?:do i have|is there) (?:any|some) (?!(?:money|cash|room|time|dividends?|buying)\b)(\S+(?: \S+)?) left\s*[?.!]*$/i, 'do i have any $1'],
  [/^\W*(?:what's|whats|what is|how much is) left of my (?!(?:money|cash|deposits?|dividends?|account|income|budget|profits?|gains?)\b)(\S+(?: \S+)?)\s*[?.!]*$/i, 'how much $1 do i have'],
  [/^\W*(?:my )?(?:remaining (\S+)(?: shares)?|(\S+) shares (?:left|remaining))\s*[?.!]*$/i, (m, a, b) => (/^(?:cash|money|buying|dividends?|income|my|days?|months?|balance|the|etf|stock)$/i.test(a ?? b) ? m : `how much ${a ?? b} do i have`)],
  // ---- Today ----
  [new RegExp(`^(?!.*\\b(?:avg|average|best|worst|biggest|largest|single|one|good|bad|\\d+) (?:day|daily))${OTHER_TIME}(.*?)\\b(?:day'?s?|daily|intraday)(?:'s)? (?:total )?${DAYS_PL}\\b`, 'i'), "$1today's $2"],
  [new RegExp(`^${OTHER_TIME}(.*\\b${DAYS_PL}\\b.*) (?:for|on) the day(?=\\s*[?.!]*$)`, 'i'), '$1 today'],
  // ---- Your own list of winners: "in my portfolio" says nothing more ----
  [/\b((?:gainer|loser|winner|mover|performer)s?|(?:best|worst)(?: performing)? (?:stock|holding|position|etf|one|investment)|(?:best|worst) performing) (?:in|of|from|on) (?:my |the )?(?:whole |entire )?(?:portfolio|port|account|acct|folio)\b/gi, '$1'],
  [/\b(best|worst)( performing| performer)? thing\b(?: (?:in|of) my (?:portfolio|port|account))?/gi, '$1$2 holding'],
  [/\bwhich (stock|etf|holding|position|coin|fund) in my (?:portfolio|port|account)\b/gi, 'which of my $1s'],
  [/^\W*how(?:'s|s| is| are) (?:my|the) (?:portfolio|port|folio|account|acct)\s*[?.!]*$/i, 'how is my portfolio doing'],
  // ---- What you have in an index ----
  [/\b(?:that |which )?(?:tracks?|follows?|mirrors?) (?=(?:the )?(?:s&p|sp ?500|nasdaq))/gi, 'is in '],
  [/^\W*(?:what(?:'s| is)|whats)? ?(?:my )?(?:total )?(?:stock )?market exposure\s*[?.!]*$|^\W*(?:what(?:'s| is) )?my exposure to the (?:stock )?market\s*[?.!]*$/i, 'how much do i have invested'],
  // ---- Two indexes or holdings measured against each other ----
  [/\bhow many (?:x|times) (?:is|are) (.+?) (?:compared to|compared with|vs\.?|versus|bigger than|larger than|the size of) (.+?)(?=\s*[?.!]*$)/i, 'how many times bigger is $1 than $2'],
  // ---- How far to an amount ----
  [/\bhow (?:much|far)(?: more| further| longer)? (?:till?|until|before|to go (?:to|until|till)|to|further to)(?: i(?:'m| am)?)?(?: hit| get to| reach| have| at)? (?=\$?\d)(?!\S+ ?%)(?!\S+ (?:shares|coins|percent))/i, 'how far am i from '],
  [/\bhow close (is|are) (?!(?:my|the) (?:account|portfolio|balance|port|total|net worth)\b)(.+?) (?:to|from)(?: hitting| reaching| getting to)? (?=\$?\d)/i, 'how far $1 $2 from '],
  [/\bhow (?:close|far along) (?:am i|is (?:my|the) (?:account|portfolio|balance|port|total|net worth))(?: right now)? (?:to|from|toward|towards)(?: having| reaching| hitting| getting to| being at| a)* (?=\$?\d)/i, 'how close to '],
  [/\bwhat (?:percent|percentage|%) of (\$?[\d,.]+ ?(?:k|m|thousand|million|mil)?) (?:do i have|have i got|am i at|is my (?:account|portfolio|balance))\b/i, 'percent of the way to $1'],
  [/^\W*am i (?:at|over|past|above) (\$?\d[\d,.]*(?:k|m| thousand| grand)?)(?: yet| already| now)\s*[?.!]*$/i, 'is my account over $1'],
  [/^(\W*(?:have|did) i (?:hit|reached?|passe?d?|crosse?d?|gotten to|got to) \$?\d[\d,.]*(?:k|m| thousand| grand)?) (?:yet|already|now)\s*[?.!]*$/i, '$1'],
  // ---- What you paid and what it is now ----
  [/\b(and|vs\.?|versus) (?:what(?:'s| is)|how much is) (?:it|that)(?: at| worth)?(?: right)? now(?=\s*[?.!]*$)/i, '$1 what is it worth'],
  [/\bwhat its worth\b/gi, "what it's worth"],
  // ---- The account, in a few words ----
  [/^\W*(?:(?:so )?where (?:do i stand|am i at|are things at|do things stand|does my (?:portfolio|account|money) stand)|(?:how|hows|how's) (?:things|everything)(?: is| are)? (?:look|looking|going|doing)?|(?:what's|whats|what is) (?:my|the) (?:situation|overall picture|big picture|financial picture))(?: with my (?:money|portfolio|account|investments))?(?: overall| right now)?\s*[?.!]*$/i, 'my portfolio summary'],
  [/^\W*(?:(?:a|an|the|my|quick|short|brief|full|simple) )*(?:version|picture|snapshot|gist|tl;?dr|lowdown|skinny|recap|breakdown and summary|big picture|health check|check[- ]?up|look) (?:of|on|at|for) (?:my|the) (?:whole )?(?:portfolio|account|money|investments|holdings)\s*[?.!]*$/i, 'my portfolio summary'],
  [/\b(?:what's|whats|what is|how bad is|how's|hows) the (?:damage|carnage|bleeding)\b/i, 'how much am i down'],
  [/\b(?:did|have|has|are|is|was) ((?:my )?[a-z.&' ]+?) (?:have|had|having) (?:an? )?(?:good|bad|rough|great|nice|decent|terrible|solid|tough|ok|okay)(?: or (?:good|bad))? (day|week|month|year)(?: today)?(?=\s*[?.!]*$)/i, (_, x, u) => `how did ${x} do ${u.toLowerCase() === 'day' ? 'today' : `this ${u}`}`],
  [/\b(?:who|what)(?:'s|s| is| are)? (?:carrying|holding up|propping up|doing (?:all )?the heavy lifting (?:in|for)|pulling (?:its|their) weight in) (?:my |the )?(?:portfolio|port|account)\b/i, 'what made me the most'],
  // ---- How a holding has worked out ----
  [/\b(?:how )?(?:has|have|did|is) ((?:my )?[a-z.&']+(?: stock| shares)?) (?:been (?:good|bad|kind|worth it)(?: (?:to|for) (?:me|us))?|(?:treat|treated|treating|been treating) (?:me|us)(?: well| right| good| ok| okay| badly)?|(?:work|worked|working|pan|panned|panning) out(?: (?:for|okay|ok|well) ?(?:me)?)?|pa(?:y|id|ying) off(?: for me)?)(?=\s*[?.!]*$)/i, 'how much am i up on $1'],
  [/\bhow much (?:did|does|has|have) (.+?) (?:add(?:ed)?|contributed?|bring|brought) to my (?:total |overall |all time )?(gains?|profits?|returns?)(?=\s*[?.!]*$)/i, 'how much of my $2 is from $1'],
  [/[- ](percent|percentage|%)[- ]?wise\b/gi, ' in percent'], [/[- ](?:dollar|dollars|money)[- ]?wise\b/gi, ' in dollars'],
  [/(?<!\b(?:the|mr|ms|dark|light) )\bgreen\b(?! (?:days?|energy|etf|fund|stock|candles?|thumb|card))/gi, 'in the green'],
  [/^\W*(?:what(?:'s|s| is| are)?|who(?:'s| is)) (?:all )?(?:in the (green|red)|(red|down|losing|losing money))(?=(?: today| yesterday| this (?:week|month)| right now| rn)?\s*[?.!]*$)/i, (_, a) => `which of my holdings are ${a?.toLowerCase() === 'green' ? 'up' : 'down'}`],
  [/\bmy (?:own )?(?:stock )?picks\b/gi, 'my stocks'],
  [/\b(?:my )?(stocks|etfs|crypto|funds) only,? (?:no|not|without) (?:my )?(?:stocks|etfs|crypto|cash|funds)(?: or (?:stocks|etfs|crypto|cash))?[, ]+(?:what(?:'s| is)|whats|how much is) (?:the |my )?(?:total|value|balance)\b/i, (_, g) => `how much are my ${/^stocks$/i.test(g) ? 'individual stocks' : g} worth`],
  // ---- Toward a goal the question gives: arithmetic, not advice ----
  [/\b(how (?:much|many)\b.*?) should i (sell|buy|trim|add|cut)\b(?=.* to (?:get|reach|hit|be|bring|match|meet|stay)\b.*(?:\d ?%|\d percent|\btargets?\b))/i, '$1 do i need to $2'],
  [/\bhow many (?=(?:etfs|stocks|crypto|funds) do i need to (?:buy|sell) to (?:hit|reach|meet|get))/i, 'how much '],
  [/\bhow much (?:more )?(?:do i need to|should i|do i have to|would i need to) (?:put|add|invest)(?: more)?(?: money)? (?:in|into|to) (?:my )?(etfs|stocks|crypto|funds) to (?=(?:hit|reach|meet|match|get to|be at|be on|get back to) (?:my )?(?:target|goal))/i, 'how much $1 do i need to buy to '],
  [/\b(rebalanc)(?:e|ing) (?:numbers|plan|trades|amounts|math|moves|figures|calculation)\b/gi, '$1e'],
  [/\bwash sales? (?:problems?|issues?|trouble|violations?)\b/gi, 'wash sales'],
  [/\b(diversified|concentrated|spread out) enough\b/gi, '$1'],
  // ---- In order, with their sizes ----
  [new RegExp(`^\\W*(?:(?:put|arrange|order|sort|line up|list) )(?:all )?(?:of )?my (${COUNTED}s?)(?: in order)?,? (?:(?:of|by|from) )(?:value|size|worth|weight|how big (?:they are|each is)|(?:biggest|largest|highest) to (?:smallest|lowest))\\s*[?.!]*$`, 'i'), 'rank my $1 by value'],
  [new RegExp(`^\\W*(?:are|is|do i have|have i got|did any)(?: there)? any(?: of my| single| one| my)? (${COUNTED})s?(?: that(?:'s| is| are)| which is| worth)? ((?:over|above|more than|bigger than|larger than|under|below|less than|smaller than|at least) \\$?\\d.*)$`, 'i'), 'which of my $1s are $2'],
  [/\b(?:with|and|plus) their (?=(?:values?|prices?|percentages?|percents|weights?|sizes?|shares|worth)\b)/gi, 'and '],
  // ---- How a day or a week went ----
  [/\bhow (?:did|does|was|is) (today|yesterday|this week|last week|this month|last month|the (?:day|week|month)) (?:go|going|turn out|end up|treat me)(?: for me)?(?=\s*[?.!]*$)/i, (_, t) => `how did i do ${t.toLowerCase() === 'the day' ? 'today' : t.replace(/^the /i, 'this ')}`],
  [/^\W*what (?:did|has) (my (?:account|portfolio|stocks|etfs|crypto|holdings)|(?!i\b|my\b)[a-z.&']+) (?:do|done|been doing)\b/i, 'how did $1 do'],
  [/^\W*(?:how(?:'s|s| is| has) )?(?:my|the|this) (day|week|month|year)(?: been)?(?: (?:so far|going|looking|shaping up|been))+\s*[?.!]*$/i, (_, u) => `how did i do ${u.toLowerCase() === 'day' ? 'today' : `this ${u}`}`],
  [/^\W*(?:show )?my (?:portfolio|account|holdings|money) broken down(?: (?:by|into) (?:asset )?(?:type|kind|category|class|types|classes|categories))?\s*[?.!]*$/i, 'what is my allocation'],
  [/\b(split|breakdown|broken down|break down|divided|mix|allocation|spread)( up)? (?:by|across) (?:asset )?(?:type|kind|category|class|types|kinds|categories|classes)(?: of (?:asset|holding|investment))?s?\b/gi, '$1'],
  [/^(\W*how much more) (?:in )?(etfs?|stocks?|crypto|funds?) do i need\s*[?.!]*$/i, (_, a, g) => `how much ${/s$|^crypto$/i.test(g) ? g : `${g}s`} do i need to buy to hit my target`],
  [/\bhow much (?:money )?(?:have|did|do) i (?:put|have) in (?:vs\.?|versus|against|compared (?:to|with)|and) (?:what|how much) (?:it's|its|it is|i have|they're|they are)(?: all)? worth(?: now)?(?=\s*[?.!]*$)/i, 'how much do i have invested'],
  [/\b(dividends?|payouts?) (?:(?:date|day) and (?:amount|how much)|amount and (?:date|when))\b/gi, '$1'],
  // ---- Returns, however they were come by ----
  [/\bwhat(?:'s the| is the)?( %| percent| percentage)? (returns?|gains?|profits?)(?: in percent)? (?:have|did) i (?:gotten|got|get|had|have|made|make|see|seen)(?: so far)? (on|from|with|in) /i, (_, p, w) => `what is my${p ? ' percent' : ''} ${w} on `],
  [/\b(?:gave|given|got|gotten|made|has given|earned) me the (best|biggest|highest|largest|worst|lowest)( percentage| percent| %)? (gain|return|profit|loss)\b/gi, 'has the $1$2 $3'],
  [/\b(best|worst|biggest|top)( performing)? (stock|investment|holding|position|performer|loser|winner|pick|etf|coin) (?:ever|of all[- ]time|all[- ]time)\b/gi, '$1$2 $3'],
  [/\bhow much am i out (?:on|with|from)\b/i, 'how much have i lost on'],
  [/\bdiff\b/gi, 'difference'], [/\btlh\b/gi, 'tax loss harvest'], [/\b(tax[- ]loss harvest)(?:ing)? (?:opportunit(?:y|ies)|candidates?|ideas?|potential|possibilities)\b/gi, '$1'],
  [/\bmy next pay ?day\b/gi, 'my next dividend'],
  [/^(\W*(?:(?:what(?:'s| is)|whats|how much is|calculate|show(?: me)?) )?)(?:a|one) (quarter|fifth|tenth) of (?=my\b)/i, (_, a, w) => `${a}${{ quarter: 25, fifth: 20, tenth: 10 }[w.toLowerCase()]}% of `],
  [/^\W*(?:if i )?(?:risk|risking|only risk) (\d[\d.]* ?%|\d[\d.]* percent) of (?:my |the )?(account|portfolio)(?:,? (?:how much|what) is that)?\s*[?.!]*$/i, 'how much is $1 of my $2'],
  // ---- Put another way ----
  [/^\W*(?:retrieve|search(?: for| through)?|fetch|find|look for|i want to search(?: for| through)?|let me search(?: for)?) (?=(?:me )?(?:my|the|all)\b)/i, ''],
  [/\bwhat (?:has|have) (my (?:income|dividends?|returns?|gains?|spending)) been like\b/i, 'how much is $1'],
];

const DROP = '(?:loss|drop|fall|decline|dip|crash|decrease)';
const BACK = '(?:recover (?:from|after)|make up(?: for)?|makes up(?: for)?|undo|undoes|offset|offsets|come back from|get back from|break even (?:after|from))';
const SUM = '(\\$[\\d,.]+k?(?: dollars)?|[\\d,.]+k? (?:dollars|bucks))';

const META = '(?:information|info|data|details?|specifics|rundown|figures|facts)';
const NAME = "([a-z0-9&.$'-]+(?: [a-z0-9&.$'-]+)?(?: and [a-z0-9&.$'-]+)?)";
const EASY = [
  // "The total of all without bitcoin", "total without cash".
  [/^\W*(?:make me |give me )?(?:the |my )?total(?: of)?(?: all| everything)? (without|excluding|except(?: for)?|minus|not counting) (?!losers|winners)([a-z0-9.&' -]+?)[?.!\s]*$/i, 'how much do i have excluding $2'],
  [/\b(today'?s? (?:total )?(?:loss|losses|drop|gains?|change|move|decline)) (?:came from|comes from|was from|is because of|is due to|is caused by|was caused by|was because of)\b/gi, '$1 is from'],
  [/\bget back (?=what i lost)/gi, 'make back '],
  [/\b(am|are) (i|we) able to\b/gi, 'can $2'],
  // ---- Sizes ----
  [/\b(portfolio|account|money|holdings) (?:that|which)(?: is| are|'s) (?=(?:not |in |my )*(?:etfs?|stocks?|crypto|cash|funds)\b)/gi, '$1 '],
  [/\b(?:cut|reduce|lower|pare|scale) (?:back |down )?((?:my )?[a-z.]+(?: position| holding)?) (?:back |down )?(?=(?:to|under|below) \d[\d.]* ?%)/gi, 'trim $1 '],
  [/\b(?:number|no\.?|#) ?([2-5]) (?=(?:biggest |largest )?(?:holding|position|stock|etf)\b)/gi, (_, n) => `${{ 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' }[n]} biggest `],
  [/\b(second|third|fourth|fifth|[2-5](?:nd|rd|th)) biggest (?:biggest|largest) /gi, '$1 biggest '],
  [/^(is (?:my )?[a-z.]+) double (?:the size of |the value of )?((?:my )?[a-z.]+)(?=\s*[?.!]*$)/i, '$1 twice $2'],

  // ---- Stutters and words people run together ----
  [/\b((?!\d)[a-z']+(?: (?!\d)[a-z']+){1,5}) \1\b/gi, '$1'],
  [/\b(the|is|my|how|what|much|in|to|do|a) \1\b/gi, '$1'],
  [/\b(yesterday|today|tomorrow)s\b/gi, '$1'],
  [/\b(this|last|next) (week|month|quarter|year)'?s (?=[a-z])/gi, '$1 $2 '],
  [/\b(this (week|month|quarter|year)) (than|vs\.?|versus|compared to|compared with|or|and) last(?= *[?.!]*$)/gi, '$1 $3 last $2'],
  // "May transactions for the last 2 days": dictated "my".
  [/^may (?=(?:recent |latest )?(?:transactions?|trades|purchases|activity|balance)\b.*\b(?:last|past|this|yesterday|today)\b)/i, 'my '],

  [/\b(?:is|was|are|were) my (income|dividends?|spending) (up|higher|more|down|lower|less) (?:from|than|vs\.?|versus|compared to|compared with) last (week|month|quarter|year)\b/gi, (_, x, w, u) => `${/spend/i.test(x) ? 'did i spend' : `was my ${x}`} ${/up|higher|more/i.test(w) ? 'more' : 'less'} this ${u} than last ${u}`],
  // "Excluding NVDA, how did I do this month": what is left out goes last, as the reader expects.
  [/^\W*(?:exclude|excluding|leave out|leaving out|without|not counting|ignoring|ignore|other than|except(?: for)?) ([^,?]+?), (.+?)[?.!\s]*$/i, '$2 excluding $1'],

  // ---- Words about the answer, not the question ----
  [new RegExp(`^\\W*(?:(?:some|any|more|all|the|an?|my|full|detailed|quick|brief|latest|current|recent) )*${META} (?:on|of|about|for|regarding|concerning|around|behind) (?=\\S)`, 'i'), ''],
  [new RegExp(`^\\W*(?:what|which)(?: is|'s|s| are)? (?:the |some |my )?${META} (?:on|of|about|for|regarding) (?=\\S)`, 'i'), ''],
  [new RegExp(`(?<=\\b(?:transactions?|trades?|dividends?|income|holdings?|positions?|stocks?|purchases?)) ${META}(?=\\s*[?.!]*$)`, 'i'), ''],
  [/^\W*(?:(?:something|anything|more|everything) )?(?:about|on) (?!(?:the )?\d|cost\b|what i paid\b)(?=\S)/i, ''],
  [/^\W*(?:(?:a|the|my|full|quick|brief) )*(?:summary|overview|rundown|recap) (?:of|for|on) (?=(?:my |the |all )*(?:recent )?(?:trades|transactions|dividends|income|purchases|spending|activity)\b)/i, ''],
  [/\b(dividend|transaction|trade|income)s? (?:information|info|data|details|summary) (?:for|on|about|of|from)\b/gi, '$1s for'],
  [/\b(?:stock|share) (?:information|info|data|details) (?:for|on|about|of) /gi, ''],
  // An update or a summary of the account, or of a holding: how it is doing.
  [/^\W*(?:what(?:'s| is) )?(?:(?:an?|the|my|quick|brief|latest|current|full|any|some) )*(?:updates?|summary|overview|status|state|snapshot|rundown|recap) (?:on|of|for|in|about|with) my (?:whole |entire )?(?:account|portfolio|holdings|investments|money)\s*[?.!]*$/i, 'my portfolio summary'],
  [/^\W*(?:what(?:'s| is) )?(?:(?:an?|the|my|quick|brief|latest|current|full|any|some) )*(?:updates?|status|state|latest|trend|performance) (?:on|of|for|in|about|with) (?:the )?(?:stocks? (?:for|of|in) )?(my (?:account|portfolio|holdings|investments|stocks|money|etfs|crypto))\s*[?.!]*$/i, 'how is $1 doing'],
  [/^\W*(?:my )?(portfolio|holdings|investments?) (?:summary|overview|status|update|recap)\s*[?.!]*$/i, 'my portfolio summary'],
  [/^\W*(?:my )?(?:account|robinhood) (?:summary|overview|status|update|recap)\s*[?.!]*$/i, 'my portfolio summary'],
  [new RegExp(`^\\W*(?:what(?:'s| is) )?(?:(?:an?|the|quick|latest|current|any|stock|share) )*(?:updates?|latest|trend|status) (?:on|of|for|in|with) (?:the (?:stocks? (?:for|of|in) )|my (?=[a-z.&]+ (?:stock|stocks|shares|position|holding)\\b))?(?!the\\b|my\\b|market|stock|(?:my |an? )?(?:order|orders|trades?|deposits?|transfers?|withdrawals?|transactions?|dividends?|refunds?|payments?|account)\\b)${NAME}(?: stocks?| shares| position| holding)?\\s*[?.!]*$`, 'i'), 'how is $1 doing'],
  [/\bwhat(?:'?s| is) (?:going on|happening|up) with ([a-z.&]+|my [a-z]+) today\s*[?.!]*$/i, 'how is $1 doing today'],
  [/\bwhat(?:'s| is) (?:going on|happening|up) with (my (?:account|portfolio|stocks|holdings|investments|money|etfs|crypto|[a-z.&]+(?= (?:stock|shares|position)))|(?!my\b)[a-z.&]+)(?: stock| shares| position)?\s*[?.!]*$/i, 'how is $1 doing'],
  [/\btrending\b/gi, 'doing'],
  [/^\W*how(?:'s|s| is| are| does| do) (.+?) (?:looking|look)( today)?(?=\s*[?.!]*$)/i, 'how is $1 doing$2'],
  [/^\W*how(?:'s|s| is| are) (?:my|the) (stocks|etfs|crypto|investments|holdings|coins)(?=\s*[?.!]*$)/i, 'how are my $1 doing'],
  [/\bhow far (up|down) (is|are|am) (.+?)(?=(?: today)?\s*[?.!]*$)/i, 'how much $2 $3 $1'],
  // How a day ended, for a holding: what it did that day.
  [/\bdid (.+?) (?:close|finish|end)(?: the day)? (up|down|higher|lower)\b/gi, (_, x, w) => `did ${x} go ${/up|higher/i.test(w) ? 'up' : 'down'}`],
  [/^\W*how did (.+?) (?:close|finish|end)(?: the day)?(?= (?:yesterday|today|on|last)\b|\s*[?.!]*$)/i, 'how did $1 do'],

  // ---- Prices ----
  [/\b(?:latest|most recent|newest|up to date) (?=(?:stock |share |market |account )?(?:price|prices|value|balance|quote|quotes)\b(?! i paid))/gi, ''],
  [/\bfor how much (?:is|are|does|do) (?:one |an? )?(?:shares? of |stocks? of )?(.+?) (?:currently |now )?(?:selling|trading|going|sell|trade|go)\b(?: for| at)?/i, 'what is the price of $1'],
  // "What does Apple sell" is about its business: "for" or "at" makes it the price.
  [/\b(how much|what) (?:is|are|does|do) (?!(?:i|we|my)\b)([^,]+?) (?:currently |now )?(?:(?:selling|sell|go|going|trading|trade) (?:for|at)|(?<=how much .*)(?:selling|going|trading))(?= (?:today|now|right now|at the moment)|\s*[?.!]*$)/i, 'what is the price of $2'],
  [/\b(?:what|how much)(?: would| does| will| is| do)?(?: it| the)? costs?(?: me| us)?(?: to (?:buy|get|purchase|own)| of| for)(?: buying)? (?:(?:one|1|an?|a single|some) )?(?:shares?|stocks?)(?: of| in| from)? (?!i\b)(.+?)(?= (?:right now|now|today)\b|\s*[?.!]*$)/i, 'what is the price of $1'],
  [/\b(?:what(?:'s| is)|whats) (?:the )?(?:current |going |latest )?(?:stock|share|ticker) (?:of|for|on) (.+?)(?= (?:right now|now|today)\b|\s*[?.!]*$)/i, 'what is the price of $1'],
  [/\bwhat price (?:is |are )?(?!i\b|did|do)(.+?) (?:up to|at)(?: now| right now| today)?(?=\s*[?.!]*$)/i, 'what is the price of $1'],
  [/\b(?:an?|one) stock of\b/gi, 'a share of'],
  [/\b(?:value|worth) of (?:one|a single|1) (?!shares?\b|of\b|my\b)(?=[a-z]+\s*[?.!]*$)/gi, 'price of '],
  [/(?<!\b(?:interest|dividend|exchange|tax|inflation|growth|return|apy) )(?<!\b(?:interest|dividend|tax) )\b(?:going |current )?rate (?:of|for) (?!return|interest|inflation|growth|tax|my|the (?:account|portfolio))(?=\S)/gi, 'price of '],
  [/\b(stock|share) rates?\b/gi, '$1 price'],
  [/\bhow (?:expensive|pricey|costly|cheap) (was|were|is|are)\b(?! (?:my (?:account|portfolio|stocks|holdings)|the market|stocks\b))/gi, 'how much $1'],
  [/\b(?:most expensive|priciest) (?=(?:purchase|buy|trade|transaction|order)\b)/gi, 'biggest '],
  [/\b(?:least expensive|cheapest) (?=(?:purchase|buy|trade|transaction|order)\b)/gi, 'smallest '],
  [/\bhow much would (?!i\b|it\b|we\b|my\b)([^,]+?) cost(?: me)?(?=(?: today| now| right now)?\s*[?.!]*$)/gi, 'how much does $1 cost'],
  // "Higher than yesterday" is up today; "higher than last week" is up since then.
  [/\b(higher|up|more expensive|worth more|lower|down|cheaper|worth less)(?: today| now)? (?:than|vs\.?|versus|compared to|compared with|from)(?: it was)? yesterday\b/gi, (_, w) => `${/lower|down|cheaper|less/i.test(w) ? 'down' : 'up'} today`],
  [/\b(is|are|am) (.+?) (higher|worth more|lower|worth less)(?: today| now)? than(?: (?:it|they) (?:was|were))? ((?:last|a) (?:week|month)(?: ago)?)(?=\s*[?.!]*$)/gi, (_, v, who, w, t) => `${v} ${who} ${/lower|less/i.test(w) ? 'down' : 'up'} since ${t}`],
  [/^((?!.*\b(?:spen[dt]|spending|dividends?|income|buy|bought|deposit|sold|transactions?|trades?)\b).*)\btoday (?:vs\.?|versus|compared to|compared with|against) yesterday\b/i, '$1today'],
  // What changed between yesterday's price and today's is today's change.
  [/\bdifference between (?:the )?yesterday (?:and|to|vs\.?) (?:the )?today\b/gi, 'change today in'],
  [/\bdifference between (?:the )?today (?:and|to|vs\.?) (?:the )?yesterday\b/gi, 'change today in'],
  [/\bdifference in (.+?) (?:between|from) yesterday (?:and|to) today\b/gi, 'change today in $1'],
  [/\bfrom yesterday to today\b/gi, 'today'],
  [/\b(?:in|on) the (?:stock )?market(?= (?:today|now)|\s*[?.!]*$)(?<=\b(?:doing|do|done|performing|did|trading) (?:today )?(?:in|on) the (?:stock )?market)/gi, ''],

  [/\bdifference (?:in|of) (.+?) between ((?:last |this )?[a-z0-9]+(?: 20\d\d)?) and ((?:last |this )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|month|quarter|year|q[1-4])[a-z]*(?: 20\d\d)?)(?=\s*[?.!]*$)/i, 'difference in $1 $2 vs $3'],

  // ---- Buying power of a sum ----
  [/\bhow much (?:would|will|does|do) (?:it|that) cost(?: me| us)? to (buy|get|purchase) (?=\d|one |two |three |an? )/gi, 'how much to buy '],
  [/^(?:if|say|suppose|let's say) (?:i|we) (?:have|had|got|have got) (\$?[\d,.]+k?(?: dollars| bucks)?),? (how (?:many|much) .+? can i (?:buy|get|afford))(?=\s*[?.!]*$)/i, '$2 with $1'],
  [/\b(shares?|much|many)\b(.*?)\bcan i get (?:for|with) (?=\$?\d)/i, '$1$2can i buy with '],
  [/\b(how (?:many|much)\b.*?) (?:can|will|would|does|do) (\$?[\d,.]+(?:k|\$| dollars| bucks)?) (?:buy|get)(?: me)?\b/i, '$1 can i buy with $2'],

  // ---- What happened, what is held ----
  [/\bput in(?:to it)? (vs\.?|versus|and|compared to|minus) (?:taken|took|taking|pulled|withdrawn?)(?: out)?\b/gi, 'deposited $1 withdrawn'],
  [/\b(how much|what percent(?:age)?|what part|what portion|%) of my balance\b/gi, '$1 of my account'],
  [/\bwhat(?:'s| has)? happened (?:to|with) (my (?:account|portfolio|money|stocks|holdings|investments))\b(?=.*\S.*\b(?:\d|today|yesterday|week|month|quarter|year|since|on)\b|.*\bthe \d)/gi, 'how did $1 do'],
  [/\bwhat(?:'s| has)? happened (?:in|on) (my (?:account|portfolio))\b/gi, 'activity in $1'],
  [/\bhow much (?:is|are) (?:each|every one)(?: one)? of (my [a-z]+) worth\b/gi, 'list all $1'],
  [/^\W*(?:how much|what)(?: money| cash)? (?:do i have|have i got|is)(?: still)? (?:left|remaining|left over)(?= (?:in|on) my (?:account|robinhood)|\s*[?.!]*$)/gi, 'how much cash do i have'],
  [/\b(?:did|has|have) (?:any|some|much|more) money (?:come|came|go|gone|went) (?:in|into) my account\b/gi, 'how much money did i deposit'],
  [/\bwhat (?:do i (?:need|have) to do|would i (?:need|have) to do|do i need|does it take) to (?=rebalance)/gi, ''],
  // "Have Nvidia shares gone up": "have" only helps the verb.
  [/^(?:have|has) (?=(?!i\b|we\b|you\b).+\b(?:gone|been|increased|risen|fallen|dropped|declined|changed|moved|done|performed|gained|lost|made)\b)/i, 'did '],
  [/^list (?:me )?(?=(?:the |a )?(?:\w+ )?(?:(?:stock|share) )?(?:price|value|worth) of (?!each|all|every|my))/i, ''],
  [/\bas of (?:right )?now\b/gi, 'now'],
  [/\b(transactions?|trades|purchases|activity)(?: that| which)?(?: have| has| were| was)? (?:happened|occurred|took place|gone through|went through|posted|cleared|been made|made)(?! by me| money)(?= (?:in|on|this|last|yesterday|today|during|over|since|for|from)\b|\s*[?.!]*$)/gi, '$1'],
  [/\b(?:the )?(stocks|shares|holdings|investments|etfs|funds|coins)(?: which| that) (?:i|i've|ive)(?: am| have)?(?: (?:own|owned|hold|have|got|invested|invested in))? (?=(?:is|are|do|does|did|has|have|were|was|doing|going|up|down|today)\b)/gi, 'my $1 '],
  [/\b(?:is|are) there (?:any |some )?money(?= in my (?:account|robinhood|portfolio)\s*[?.!]*$)/gi, 'how much money do i have'],
  [/\b(?:is|are) there (?:any |some )?(?:money|cash)(?: left| available)?(?: to (?:spend|invest|use))?(?= (?:in my (?:account|robinhood|portfolio))|\s*[?.!]*$)/gi, 'how much cash do i have'],
  [/\b(?:any|some|much) money left(?: over)?\b/gi, 'cash left'],
  [/\bhow much(?: money| cash)? (?:is|do i have) available(?: to (?:spend|invest|use|trade))?(?=\s*[?.!]*$)/gi, 'how much cash do i have'],
  [/\benough (cash|money) for (?=\d|an? |one |two |three )/gi, 'enough $1 to buy '],
  [/\b(transactions?|trades?|activity|purchases) (?:involving|regarding|concerning|related to|relating to|that involve)\b/gi, '$1 with'],
  [/\bbalance (?:inquiry|enquiry|check|request|update)(?=\s*[?.!]*$)/gi, 'balance'],
  [/\bwhere is (?:all )?(?:of )?my money (?:invested|parked|sitting|going|in|held)(?: right now| now)?(?=\s*[?.!]*$)/i, 'what do i own'],
  [/\bmoney (?:that )?(?:went|came|has come|has gone|coming|going) (?:in(?:to)?) (?=my account|robinhood)/gi, 'money deposited in '],
  [/\bmoney (?:that )?(?:went|came|has come|has gone) out of (?=my account|robinhood)/gi, 'money withdrawn from '],

  [/\bwhat (stocks|holdings|etfs|positions|investments)(?: of mine| do i have that)? (?=(?:are|went|have|did) (?:gone |go )?(?:up|down|doing|losing|making|gaining|falling|rising)\b)/gi, 'which $1 '],
  [/\bhow many (purchases|buys|sales) (?:did|have) i (?:make|made)\b/gi, 'how many of my $1'],
  [/^\W*(?:list )?(?:everything|all) (?:that )?i(?:'ve| have)? (bought|sold|purchased)\b(?! (?:is|has|was))/i, 'what i $1'],
  [/\bhow much(?: money| cash)? (?:did|have) i received?(?= (?:today|yesterday|this|last|in|since|over|on)\b(?!.*\b(?:from|in dividends|in interest)\b))/gi, 'how much came in'],
  [/\bamount of money\b/gi, 'total money'],
  [/\bhow much funds\b/gi, 'how much money'],

  // ---- Spending ----
  [/^\W*(?:what|who|where) did i last (?:spend(?: money)?|pay)(?: on| for)?(?=\s*[?.!]*$)/i, 'what was my last purchase'],
  [/\blast thing i (?:spent(?: money)? on|paid for)\b/gi, 'last thing i bought'],
  [/\b(spent|spend|made|make|lost|lose|earned) (?:a lot|lots|much|too much)(?: of money| money)?(?= (?:today|yesterday|this|last|in|on|over|recently|lately)\b|\s*[?.!]*$)/gi, '$1'],
  [/^(?:total |overall )?(?:spendings?|expenditures?)\b(?! (?:power|limit|account|money))/i, 'how much i spent'],
  [/\bwhere (?:did|has) (?:all )?(?:of )?my money (?:go|gone)\b/gi, 'how much did i spend'],
  [/\bhow much(?: money| cash)? (have|did) i (?:just )?(?:dropp?(?:ed)?|blown?|blew|splurged?|shell(?:ed)? out|la(?:y|id) out|fork(?:ed)? over|part(?:ed)? with)\b/gi, (_, v) => `how much ${v} i ${v.toLowerCase() === 'did' ? 'spend' : 'spent'}`],
  [/\bwhat (?:have|has|were|are|was|is) (?:my|our) (?:total )?(?:expenditures?|spendings?)(?: been| like)?\b(?! (?:power|limit|money|account))/gi, 'how much have i spent'],
  [/\bmy (?:total |recent )?(?:expenditures?|spendings?) (?:history|record|list|log|activity)\b/gi, 'my last 10 purchases'],
  [/\bmy (?:total )?(?:expenditures?|spendings?)\b(?! (?:power|limit|money|account))/gi, 'how much i spent'],

  // ---- Income ----
  [/\bmy next pay ?out\b/gi, 'my next dividend'],
  [/\b(?:estimated|projected|expected) (annual|yearly) income\b/gi, 'estimated $1 dividends'],
  [/\b(?:am|are) (i|we) (?:currently |now )?earning\b/gi, 'do $1 earn'],
  [/\bi(?:'m| am) (?:currently )?earning\b/gi, 'i earn'],
  [/\bshould i (?:get|receive|be paid|see|make) (?=(?:in |from )?(?:my )?(?:dividends?|income|interest)\b)/gi, 'should i expect '],
  [/\b(dividends?|income) should i (?:get|receive|make|see)\b/gi, '$1 should i expect'],
  [/\bhow much should (?:my|the) (?:total )?(income|dividends?|payouts?) be\b/gi, 'how much $1 should i expect'],
  [/\bmonthly pay ?outs?\b(?=(?: (?:from|on|of|for) [a-z.' -]+)?\s*[?.!]*$)/gi, 'average dividends per month over the last 12 months'],
  [/\b(?:what(?:'s| is| are| were| was) |whats )?my (?:total|overall|all time|lifetime) earnings\b(?! (?:report|call|date|calendar|season|week|day))(?=(?: so far| to date| (?:this|last) (?:week|month|quarter|year)| today| in total)?\s*[?.!]*$)/i, 'how much have i earned'],

  // ---- Rhetorical ----
  [/\bhow (?:much|far|close)(?: more)?(?: money)?(?: do i need| am i| away| off| do i have to go| is left| would i need)*(?: to| until i| till i| before i| from)(?: (?:be|become|being|becoming|am|'m))? an? millionaire\b/i, 'how much more do i need to reach $$1,000,000'],

  // ---- After a loss ----
  [/^if (i|we) lose half(?: of)?(?: (?:my|our) (?:money|portfolio|account|investments?))?(?=.*\b(?:recover|break ?even|back|gain)\b)/i, 'if $1 lose 50%'],
  [/^(if (?:i|we) lose [\d.]+ ?%.*?)\bget (?:it|that|my money|it all) (?:all )?back\b/i, '$1break even'],
  [new RegExp(`^(?:how much|how big|what|whats|what's)(?: (?:percent|percentage|gain|return|rise|growth|rate|of|is|it|take|takes|does|do|would|i|you|we|need|needed|needs|have|has|a|the|my|portfolio|account|stock|must|and|to))* ${BACK} (?:a |an |losing |my )?([\\d.]+ ?%)(?: ${DROP})?\\s*[?.!]*$`, 'i'), 'if i lose $1 what gain do i need to break even'],
  [new RegExp(`^(?:my |the |a |an )(?:stock|portfolio|account|holding|position|etf|fund|investment) (?:is |has |was )?(?:down|dropped|fell|fallen|lost|declined|crashed)(?: by)? ([\\d.]+ ?%)[,.]? (?=.*\\b(?:break ?even|recover|back to even|get even)\\b)`, 'i'), 'if i lose $1 '],

  // ---- A sum after a percent ----
  [new RegExp(`^(?:so )?(?:what|whats|what's|how much)(?: is|'s)? ${SUM} (?:after|with|plus) (?:a |an )?([\\d.]+ ?%) (?:gain|rise|increase|return|jump|growth)\\s*[?.!]*$`, 'i'), 'if i invest $1 and it goes up $2 how much do i have'],
  [new RegExp(`^(?:so )?(?:what|whats|what's|how much)(?: is|'s)? ${SUM} after (?:a |an )?([\\d.]+ ?%) ${DROP}\\s*[?.!]*$`, 'i'), 'if i invest $1 and it goes down $2 how much do i have'],
  [new RegExp(`^(?:if|say|suppose) (?:i|we) (?:have|had|put in|start with|started with|invest|put) ${SUM} and (?:it|i|we|that) (?=(?:gains?|goes|rises|grows|drops|falls|loses?|lost|increases|decreases|makes?|earns?|returns)\\b)`, 'i'), 'if i invest $1 and it '],
  [/^(if i invest \$[\d,.]+k?(?: dollars)? and it .*[\d.]+ ?%),? (?:(?:how much|what) (?:is that|will it be worth|would it be worth|is it worth|will i have|would i have)|what(?:'s| is) (?:left|that)|what (?:will|would|do) i (?:have|end up with))(?: now| then| left| in total)?\s*[?.!]*$/i, '$1 how much do i have'],  [/^after (?:i lose |losing |a |an )(?:a |an )?([\d.]+ ?%)(?: loss| drop| fall| decline| dip)?,? (?=.*\b(?:break ?even|recover|get back|back to even|get even)\b)/i, 'if i lose $1 '],

  // ---- Halves and quarters as a limit ----
  [/\b(more|less) than half(?: of)?(?= (?:my|the|our|of)\b)/gi, '$1 than 50% of'],
  [/\b(over|under|above|below|at least) half(?: of)?(?= (?:my|the|our|of)\b)/gi, '$1 50% of'],
  [/\b(more than|less than|over|under|above|below|at least) (?:a|one) (?:quarter|fourth) of(?= (?:my|the|our)\b)/gi, '$1 25% of'],
  [/50% of of\b/gi, '50% of'],
];


/** What a question asks for, put in a way that was once read as something else. */
const MISREAD = [
  [/\b(?:over or under|under or over|above or below|below or above|on or off) (?:my |the )?(targets?|plan|goals?)\b/gi, 'over my target'],
  // "Under one eighty": 180.
  [/\b((?:to|from|at|under|over|above|below|hits?|reach(?:es)?|goes|is) )(one|two|three|four|five|six|seven|eight|nine) (twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?! (?:thousand|hundred|grand|k|percent|shares))/gi, (_, a, h, t) => `${a}${'one two three four five six seven eight nine'.split(' ').indexOf(h.toLowerCase()) * 100 + 100 + 'ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').indexOf(t.toLowerCase()) * 10 + 10}`],
  // "How much VOO could I get if I sold my Disney": getting is buying here.
  [/\b(how (?:much|many)(?: shares)?(?: of)?) ([a-z.$&' ]+?) (could|can|would|will|do) i get (if i (?:sold|sell|dumped?|liquidated?|cashed? out)\b)/i, '$1 $2 $3 i buy $4'],
  // "My Apple is from what price": what was paid.
  [/^\W*(?:my )?(\S+(?: \S+)?) (?:is|are|was|were) from (?:what|which) price\W*$/i, 'average cost of $1'], [/^\W*(?:from|at) (?:what|which) price (?:is|are|am i in|did i get(?: into)?) (?:my )?(\S+)\W*$/i, 'average cost of $1'],
  // "What did I put in, purchases still held": the cost of what is held, not a year of buys.
  [/^\W*(?:what|how much) (?:did|have) i (?:put in|pa(?:y|id)|spent|spend|invest(?:ed)?)(?: then)?,?(?: in total| in all| altogether)?,? (?:for |on |in )?(?:(?:only )?(?:the |my )?)?(?:purchases|buys|shares|things|stuff|stocks|holdings|positions)(?: that)? (?:i )?(?:still|currently) (?:held|hold|holding|own|owned|have)\W*$/i, 'how much did i pay for all my holdings'],
  // Everything in order, not its two ends.
  [/^.*\b(?:names?|list|all|everything|holdings|each)\b.*,? from (?:the )?(?:greatest|biggest|largest|highest|most) (?:down )?to (?:the )?(?:least|smallest|lowest|littlest)\W*$/i, 'list all my holdings from biggest to smallest'],
  // "Anything green": which ones, not the total.
  [/^\W*(?:is |are |do i have |there )*(?:there )?any(?:thing| of (?:them|it|my (?:stocks|holdings)))(?: that(?:'s| is))? (?:in the )?(green|up|positive|winning|red|down|negative|losing)(?: at all)?((?: today| yesterday| this (?:week|month))?)\W*$/i, (_, w, t) => `which of my holdings are ${/green|up|pos|win/i.test(w) ? 'up' : 'down'}${t}`],
  // Two things about one holding.
  [/^(?:.*\b(?:wants?|needs?|asks? for|asked for|asking for) )?(?:the |a )?value of (?:the |my )?(\S+(?: \S+)?) (?:holding|position|stock|shares) and (?:what|how much) (?:was|i|did i|have i) ?(?:paid?|pay) for (?:it|them)\W*$/i, 'how much is my $1 worth? how much did i pay for $1'],
  [/^\W*(?:how much|what) (?:was )?(?:the |my )?(\S+) (?:was )?(?:at|worth|trading at) when i sold(?: it)?,? and (?:what(?:'s| is) it |where is it |how much )?(?:right )?now\W*$/i, 'last sale of $1? share price of $1'],
  // "The lot" is everything; "the December lot" a purchase. Only a "tax lot" is one.
  [/\b(of|sell|sold|flog|dump|for) the (?:whole )?lot\b(?! of)/gi, (_, w) => (w.toLowerCase() === 'of' ? 'of my portfolio' : `${w} everything`)],
  [/\ba (third|quarter|fifth|sixth|tenth) of (?=my (?:portfolio|account)\b)/gi, (_, w) => `${{ third: '33.33', quarter: 25, fifth: 20, sixth: '16.67', tenth: 10 }[w.toLowerCase()]}% of `],
  [/^\W*(?:is|are) any (?:one |single |of my )*(?:shares?|stocks?|holdings?|positions?) (?=(?:more|over|above|bigger|larger|greater)\b.*%)/i, 'which of my holdings are '],
  [/\bthe (january|february|march|april|may|june|july|august|september|october|november|december) lot\b/gi, 'the $1 purchase'],
  // "ER" is an earnings report next to a holding or a date, and a fund's expense ratio next to a fund.
  [/\b((?:days?|weeks?|how long) (?:until|til|till|to)|when(?:'s| is)?|next) ([a-z.$]+) er\b/gi, '$1 $2 earnings'], [/^\W*([a-z.$]+) er (date|when)\W*$/i, '$1 earnings $2'],
  // How a week went.
  [/\bhow(?:'d| did| have) i (?:come out|make out|fare|get on)\b/i, 'how did i do'],
  // A form's words for the account.
  [/^.{0,50}?["“]?(?:current |total )?(?:fair )?market value of (?:the |my |your |this )?(?:brokerage |investment )?account["”]?.{0,30}$/i, 'how much is my account worth'],
  // "Sitting there not doing anything": cash.
  [/^\W*(?:so )?(?:what|how much)(?:'s|s| is)? (?:just )?(?:sitting|lying) (?:there|here|around)(?: (?:not )?doing (?:anything|nothing))\W*$/i, 'how much cash do i have'],
  [/,? so (?:that )?there(?:'s| is) no (?:gain|tax|profit)(?=\W*$)/i, ''],
  // "That Vanguard, the safe one": which one is meant, not what is safe.
  [/,? the (?:safe|good|boring|big|old|other|cheap) one(?=\W*$)/i, ''], [/\b(in|of|on) that (?=(?:vanguard|invesco|ishares|schwab|apple|tesla|[A-Z]{2,5})\b)/g, '$1 '],
];

/** The question in plainer words. The same text comes back when no rule applies. */
export function plain(text) {
  let s = String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  for (let before; before !== s;) { before = s; s = s.replace(TAILS, ''); }
  for (const [re, to] of MISREAD) s = s.replace(re, to);
  s = said(s);
  s = noise(s);
  for (const [re, to] of [...QUICK, ...HOUSEHOLD]) s = s.replace(re, to);
  s = spans(s);
  for (const [re, to] of EVERYDAY) s = s.replace(re, to);
  let whether = false;
  for (let n = 0; n < 8; n++) {
    const before = s;
    for (const re of [BOT, HELLO, ...LEADS]) {
      const m = s.match(re);
      // Taking the lead off must leave a question.
      if (!m || !/[a-z0-9]/i.test(s.slice(m[0].length))) continue;
      whether = WHETHER.test(m[0]);
      s = s.slice(m[0].length);
      break;
    }
    if (s === before) break;
  }
  if (whether) s = asked(s);
  // Again, now that nothing stands before the question.
  for (const [re, to] of EVERYDAY) s = s.replace(re, to);
  s = lastSpan(s);
  for (const [re, to] of EASY) s = s.replace(re, to);
  s = s.replace(/\s+/g, ' ').trim();
  return s || String(text ?? '').trim();
}
