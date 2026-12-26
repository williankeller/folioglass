// What Ask's calculator can't answer although its words look like something it
// can: another account, what a company itself earns, what a term means, an order
// that is still open, what will happen. Said plainly, before anything is worked
// out. And what it can only work out, not do: place a trade, or choose for you.
//
// By kind of question, not by wording: each pattern names a sort of thing that
// isn't in the account. Pure functions, no browser APIs.

const BROKERS = "vanguard|fidelity|schwab|charles schwab|e-?trade|etrade|td ameritrade|ameritrade|merrill(?: lynch| edge)?|webull|coinbase|kraken|binance|gemini|sofi|public(?:\\.com)?|m1(?: finance)?|acorns|stash|wealthfront|betterment|cash app|venmo|paypal|chase|wells fargo|bank of america|bofa|citi(?:bank)?|capital one|ally|discover|american express|amex|visa|mastercard|interactive brokers|ibkr|tiaa|empower|morgan stanley|goldman|marcus|treasury ?direct|revolut|chime|usaa|navy federal";
const HOLDS = 'accounts?|brokerage|portfolio|balance|login|app|ira|roth|401\\(?k\\)?|money market|savings|checking|card|bank';
const OTHER = [
  // "What's in my Vanguard account", "my balance at Fidelity", "my crypto on Coinbase".
  new RegExp(`\\b(?:${BROKERS})(?:'s)? (?:${HOLDS})\\b`, 'i'),
  new RegExp(`\\b(?:${HOLDS}|crypto|stocks|shares|money|cash|investments|holdings|coins|funds)\\b[^?.]*\\b(?:at|in|on|with|over at) (?:my )?(?:${BROKERS})\\b(?! (?:stock|shares|etf|fund))`, 'i'),
  /(?<!\ban? )\b(?:checking|savings|credit card|credit union|crypto|other|second|old|joint|business|retirement|pension|custodial|kids?'?|hsa) accounts?\b(?! (?:in|on|at) robinhood)/i, /\bmy (?:401\(?k\)?|403b|pension|hsa|credit card|visa|mastercard|checking|savings|mortgage|loan)\b/i, /\b(?:the|an?) atm\b/i, /\bacross (?:all )?(?:of )?my (?:accounts|brokers|brokerages|banks)\b/i,
];
/** The one it does see: "my Robinhood account", "my brokerage account" is the one kind that could be this. */
const THIS = /\brobinhood\b|\bthis (?:brokerage |investment )?account\b|\b(?:market|total|current) value of (?:the |my |your )?brokerage account\b/i;

const NOT_ME = '(?! (?:me|us|for (?:me|us)|my|i|we|from (?:my|the) (?:shares|stake)|on (?:my|the)|in dividends|this (?:position|holding)))';
const X = "([a-z][a-z.&'-]*(?: [a-z][a-z.&'-]*)?)";
const TERM = 'holdings?|dividends?|etfs?|(?:index )?funds?|stocks?|shares?|p/?l|p ?& ?l|pnl|cost basis|average cost|yield(?: on cost)?|total return|unrealized gains?|realized gains?|buying power|drawdown|expense ratios?|diversification|wash sales?|rebalancing|stock lending|market cap|crypto|bitcoin|allocation|(?:the )?s&p(?: 500)?|(?:the )?4 ?(?:%|percent) rule|short selling|options?|limit orders?|margin';

const LINES = {
  advice: 'That’s a choice I leave to you: I don’t give advice, on trades or anything else. I can work out the numbers behind it.',
  people: 'I can only see this one connected account, not what other people have or how they did.',
  fees: 'I don’t see fees Robinhood charged, only trades, transfers and income. I do know what your funds charge a year.',
  other: 'I can only see your Robinhood account that’s open here, not another one.',
  company: (x) => `That’s about ${x} as a company, and I only have your own numbers. I can say how your shares of it did, or what they paid you.`,
  term: 'I only work out numbers from your account, and don’t explain terms.',
  orders: 'I don’t see open orders, only trades that went through. Robinhood lists open ones under your account’s History.',
  future: 'Nobody knows what prices will do, and I don’t forecast. Give me a “what if” in numbers, like “if it falls 10%”.',
  order: 'I can’t place, change or cancel orders. Do that in Robinhood itself; I can only work out what a trade would come to.',
  remind: 'I can’t set reminders or alerts.',
  market: 'I only have what’s in your account, not the whole market.',
  day: 'I save your account about once a day, so I can’t see what happened within a day.',
  fund: (x) => `That’s about ${x} itself, and I only have your own numbers and its largest holdings.`,
  who: 'I only see what was bought and sold, not who was on the other side.',
};

const known = (word, read) => { const q = read(word); return q.syms.length === 1 && !q.unknown.length && q.tokens.filter((t) => t.tag !== 'FILL').length === 1 ? q.syms[0].symbol : null; };

const THANKS = /\b(?:thanks?|thank you|thx|ty|tysm|cheers|much appreciated|appreciate it|bless you|god bless)\b/;
const BYE = /\b(?:bye|goodbye|good ?night|see you|see ya|later|that'?s all|that is all|that will do|take care)\b/;
const HI = /^(?:hi|hiya|hello|hey|yo|good (?:morning|afternoon|evening|day)|morning|evening)\b/;
/** Words that are only said back: a reaction, a thank-you, a goodbye. */
const TALK = new Set(`thanks thank you thx ty tysm cheers much appreciated appreciate appreciate it that's thats that is all will do take care bless god lord good bad great nice cool lovely perfect awesome sweet wonderful fantastic amazing excellent helpful helps helped very so really kinda kind of sort pretty quite too
  ok okay k kk alright right sure yes yeah yep yup no nope nah fine yay woohoo hooray wow whoa damn dang darn oof ouch ugh hmm hm huh oh ah aw aww lol lmao haha hahaha hehe omg wtf phew yikes bummer sad happy glad crazy wild insane funny tiny small big huge
  bye goodbye goodnight night see ya later tomorrow hi hiya hello hey yo morning afternoon evening day darling dear honey sweetie friend buddy mate man dude bro sir maam a an the i me my i'm im it it's its this and don't dont worry worries problem never mind nevermind got get understood makes sense love hate know what for your help time again there well then now just was be is are not we`.split(/\s+/));
const FELT = /\b(?:thanks?|thank you|thx|ty|tysm|cheers|appreciate\w*|bless|bye|goodbye|good ?night|see ya|hi|hiya|hello|hey|yo|ok|okay|k|kk|alright|yay|woohoo|hooray|wow|whoa|damn|dang|darn|oof|ouch|ugh|hmm?|huh|aww?|lol|lmao|haha|hahaha|hehe|omg|phew|yikes|bummer|nice|cool|lovely|perfect|awesome|sweet|great|wonderful|fantastic|amazing|excellent|good|worry|worries|never ?mind|nevermind|got it|understood|makes sense|sure|fine|yes|yeah|yep|yup|no|nope|nah)\b/;
/** A short friendly line for small talk, or null when there is anything in it to answer. */
export function smallTalk(text) {
  const s = String(text).toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || /\d/.test(text) || s.split(' ').length > 8 || !FELT.test(s) || !s.split(' ').every((w) => TALK.has(w))) return null;
  // "Is that good", "what now": those ask something.
  if (/^(?:is|are|was|what|and (?:the|my|it)|the|my|this|big|small|now|then|tomorrow|today|again|yes|yeah|yep|yup|sure|no|nope|nah)\b(?! (?:thanks?|thank|thx|worries|problem|nice|great|cool|lol))/.test(s) && !THANKS.test(s) && !/^(?:that|the lord)\b/.test(s)) return null;
  if (THANKS.test(s)) return 'You’re welcome. There’s nothing to work out in that, so ask away whenever you like.';
  if (BYE.test(s)) return 'Bye for now. Your account is here whenever you want to look again.';
  if (HI.test(s)) return 'Hello! Ask me anything about your account, like what it’s worth or how today went.';
  return 'Got it. Ask me anything else about your account whenever you like.';
}

/**
 * Why a question can't be answered from the account, or null. read: readQuestion
 * for a text, held: 'stock', 'etf' or 'crypto' for a ticker that is held, else null. Returns { code, reason, suggest: [plain questions close to it] }.
 */
export function notOurs(text, read, held = () => null) {
  const s = String(text).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').replace(/[?.!\s]+$/, '').trim();
  // Only what can be asked about a holding they have.
  const about = (x, list) => (held(x) ? list : []);
  const no = (reason, suggest = []) => ({ code: 'not-in-data', reason, suggest });
  let m;
  const chat = smallTalk(s);
  if (chat) return { code: 'chat', reason: chat, suggest: [] };
  // "Dump DIS or O?": one of the two is a choice, not a sum.
  if ((m = s.match(new RegExp(`^(?:(?:so|ok|do i|do we|should i|better to|now) )*(?:sell|dump|drop|ditch|cut|buy|add|get rid of|let go of) (?:my |more |some )?${X} or (?:my |more |some )?${X}$`, 'i'))) && known(m[1], read) && known(m[2], read)) return { code: 'advice', reason: LINES.advice, suggest: [] };
  if (/\b(?:beat|beating|better than|ahead of|doing against) my (?:buddy|friend|brother|sister|neighbou?r|coworker|colleague|boss|roommate|cousin|dad|mom)\b/i.test(s)) return no(LINES.people, ['Am I beating the market since my first snapshot?']);
  if (/\b(?:did|have) i (?:ever )?(?:pay|paid|been charged)\b.*\bfees?\b/i.test(s) && !/\b(?:funds?|etfs?|expense|for|on|to)\b/i.test(s)) return no(LINES.fees, ['How much do my funds cost me a year?']);
  if (!THIS.test(s) && !/^should (?:i|we)\b|\b(?:interest|rate)\b.*\bon my savings\b|\bsavings rate\b/i.test(s) && OTHER.some((re) => re.test(s))) return no(LINES.other);
  if (/^(?:please |can you |could you )?(?:set|place|put in|put) (?:up )?(?:an? |my )?(?:limit |stop |market |buy |sell )*(?:order|stop|limit)\b/i.test(s)) return no(LINES.order);
  if (/\b(?:(?:pending|open|unfilled|outstanding|queued|working|limit|stop|unexecuted) (?:orders?|limit orders?)|(?:open|unfilled|queued|limit|unexecuted) (?:trades?|buys?|sells?))\b|\borders? (?:pending|open|outstanding|waiting|still open|that (?:haven'?t|have not) (?:filled|gone through))\b|\b(?:did|has|have) (?:my|the) (?:limit |last )?(?:order|trade) (?:fill(?:ed)?|execute[d]?|gone? through)\b/i.test(s) && !/\bin order\b/i.test(s)) return no(LINES.orders, ['what was my last trade']);
  const sum = /\b(?:how (?:much|many)|what(?:'s| is| do| would| will)?|if|percent)\b/i.test(s);
  if (!sum && /^(?:please |can you |could you )?(?:undo|cancel|reverse|edit|change) (?:my |the |that )?(?:last |latest |open |pending )*(?:trade|order|buy|sale|purchase)\b|\btrailing stop\b|\bstop[- ]loss (?:at|of|on|for)\b|^(?:please |can you |could you )?(?:set|place|put) (?:up )?(?:an? |my )?(?:limit |stop |market |buy |sell )*(?:order|stop|limit)\b/i.test(s)) return no(LINES.order);
  if (/^(?:please |can you |could you )?(?:remind|alert|notify|text|email|ping|warn) me (?:(?:in|on|at|when|if|every|before|after|to)\b|\w+ (?:to|when|if)\b)/i.test(s)) return no(LINES.remind);
  // What a company earns, sells or buys: "What did Nvidia earn this quarter".
  if ((m = s.match(new RegExp(`\\b(?:how much|what|how many) (?:did|does|do|has|have|will) (?:the )?${X}(?: the company)? (?:earn|earned|earning|sell|sold|buy|bought|spend|spent|own|owe|report|reported)\\b${NOT_ME}(?!.*\\b(?:me|my|i)\\b)`, 'i')))) { const x = known(m[1], read); if (x) return no(LINES.company(x), about(x, [`how much am i up on ${x}`, `dividends from ${x} this year`])); }
  if ((m = s.match(new RegExp(`^is ${X} (?:the company )?(?:profitable|losing money|making money|a profitable company|in debt|overvalued|undervalued)$`, 'i')))) { const x = known(m[1], read); if (x) return no(LINES.company(x), about(x, [`how much am i up on ${x}`])); }
  if ((m = s.match(new RegExp(`\\b(?:return on (?:equity|assets)|revenues?|sales figures|net income|debt|employees|headcount|market cap|free cash flow|guidance|analysts?|price targets?)\\b.*\\b(?:of|for|at|is|on) (?:the )?${X}$`, 'i'))) || (m = s.match(new RegExp(`^(?:the )?${X}(?: the company)?(?:'s)? (?:return on equity|return on assets|revenues?|net income|debt|market cap|ceo|free cash flow)$`, 'i'))) || (m = s.match(new RegExp(`\\b${X} the company$`, 'i')))) { const x = known(m[1].replace(/ the company$/i, ''), read) ?? known(m[1].split(' ').at(-1), read); if (x) return no(LINES.company(x), about(x, [`how much is my ${x} worth`])); }
  if ((m = s.match(new RegExp(`^(?:what|who) did ${X} (?:buy|sell|acquire)\\b`, 'i')))) { const x = known(m[1], read); if (x) return no(LINES.company(x)); }
  if ((m = s.match(new RegExp(`\\b(?:how big is|size of|total assets of|assets of|assets under management of|aum of) ${X}(?: in total| overall|'s assets)?$`, 'i'))) && /assets|aum|in total/i.test(s)) { const x = known(m[1], read); if (x) return no(LINES.fund(x), about(x, [`how much is my ${x} worth`])); }
  if (/^(?:who|whom) (?:bought|sold)\b.*\b(?:i|me|my)\b|^(?:who|whom) did i (?:buy|sell)\b.*\b(?:from|to)$/i.test(s)) return no(LINES.who);
  // One company as the one who acts: "does Nvidia hold any VOO". A fund does hold others.
  if ((m = s.match(new RegExp(`^(?:(?:does|did|has) ${X} (?:hold|own|buy|bought)|is ${X} invested)\\b(?: in)?(?!.*\\b(?:me|my|i)\\b)`, 'i'))) || (m = s.match(new RegExp(`\\b${X} (?:has )?ever (?:bought|sold|made|owned)$`, 'i')))) { const x = known(m[1] ?? m[2], read) ?? known((m[1] ?? m[2]).split(' ').at(-1), read); if (x && held(x) !== 'etf') return no(LINES.company(x)); }
  if (/^how (?:do|can|would|should) (?:i|you|we) (?:actually )?(?:sell|buy|deposit|withdraw|transfer|place|cancel|trade)\b(?!.*\b(?:much|many|if|would|worth|without|so that|to (?:have|get|be|raise|reach|hit|keep|make))\b)/i.test(s)) return no('I can only read and calculate. For how to do something in Robinhood, use its help pages.');
  if (/\b(?:its|the|a) (?:\d+|two[- ]hundred|fifty)[- ]day$|\b(?:\d+|two[- ]hundred|fifty)[- ]day (?:moving )?(?:average|ma)\b|\b(?:its|with|a|the) beta\b|\bcash[- ]secured put|\b(?:iron condor|wheel (?:on|strategy))\b/i.test(s)) return no('I don’t have that: only your own holdings, prices I saved, and your History.');
  if (/\b(?:deposit|order|trade|transfer|withdrawal|dividend)s? (?:\w+ )?(?:clear|cleared|settled?|go(?:ne)? (?:thru|through)|filled)\b|\border\b.*\b(?:go (?:thru|through)|sitting there|filled)\b/i.test(s)) return no('I only see what’s on your History page, and not whether money has settled or an order went in.', ['what was my last trade', 'when was my last deposit']);
  // What a word means, or how a thing works.
  if (new RegExp(`^(?:so )?(?:what(?:'s|s| is| are)?|define|explain|meaning of|definition of) (?:an? |the )?(?:meaning of |term )?(?:${TERM})(?: (?:mean|exactly|anyway|actually|for|about|all about|in simple (?:terms|words)))*$`, 'i').test(s) && !/\b(?:my|i|the (?:s&p|price)|me)\b/i.test(s) && !/^(?:what(?:'s|s| is)? )?(?:the )?(?:total return|p\/?l|pnl|yield|cost basis|average cost|buying power|drawdown|allocation|bitcoin|crypto)$/i.test(s) && /\b(?:an?|are|mean|exactly|anyway|define|explain|meaning|definition|rule|work)\b/i.test(s)) return { code: 'not-in-data', reason: LINES.term, suggest: [] };
  if (new RegExp(`^(?:what does|what do) (?:the )?(?:term |word )?["“]?(?:${TERM})["”]? mean$|^(?:do|does|can|are|is) (?:an? )?(?:etfs?|stocks?|crypto|index funds?|funds?|dividends?|shares?|coins?)(?: ever)? (?:pay|get|earn|go|lose|taxed|safe|insured|risky|guaranteed)\\b(?!.*\\b(?:my|i|me|today|this|last)\\b)|^is ${X} (?:a|an) (?:stock|fund|etf|company|coin)(?: or (?:a|an) (?:stock|fund|etf|company|coin))?$|^how (?:do|does|did) (?:you|folioglass|this|it) (?:calculate|compute|work out|figure|know|get|decide)\\b|\\bhow (?:is|are) (?:the |my )?(?:${TERM}) (?:calculated|computed|worked out|taxed)$`, 'i').test(s)) return { code: 'not-in-data', reason: LINES.term, suggest: [] };
  // The market, other people.
  if (/\b(?:out there|on the market|on robinhood|in the (?:world|country|us|market))$/i.test(s) && /\b(?:highest|best|biggest|most|top|who|which|popular|largest|worst)\b/i.test(s) && !/\b(?:my|i|me|mine)\b/i.test(s) || /\btotal (?:crypto|stock|bitcoin) market (?:value|cap)\b|\bworth looking at$/i.test(s)) return no(LINES.market);
  // Within a day.
  if (/\b(?:high|low|peak|range) of (?:the|to)day\b|\b(?:intraday(?! (?:p ?& ?l|pnl|p ?\/ ?l|gains?|loss|change|move|returns?|performance))|after[- ]hours|pre[- ]?market)\b(?! (?:earnings|report))|\b(?:in |over |since )the (?:afternoon|last hour|past hour)\b|\b(?:what time of (?:the )?day|which hour|during the day)\b/i.test(s) && !/\bearnings?\b|\breport/i.test(s)) return no(LINES.day, ['how much am i up or down today']);
  // What will be.
  if (/^(?:so |and )?(?:will|is|are|could|might|when will) (?:the )?[a-z.&' ]+? (?:going to |gonna )?(?:crash|fall|drop|rise|go up|go down|recover|bounce(?: back)?|rebound|rally|tank|moon|keep (?:going|falling|rising)|bottom(?:ed)?(?: out)?|peak(?:ed)?|done (?:falling|rising|dropping|going \w+))\b(?!.*\b(?:how much|what|my account worth)\b)/i.test(s) && !/\bif\b|\b(?:is|are) (?:my |the )?[a-z.&' ]+ (?:fall|rise|drop)\b/i.test(s) || /^has (?:the )?[a-z.&' ]+? (?:bottomed|peaked|topped)(?: out)?$/i.test(s)) return { code: 'not-in-data', reason: LINES.future, suggest: [] };
  if (/\bif robinhood (?:goes|went|is|gets|goes) (?:bankrupt|bust|under|broke|hacked|out of business)\b/i.test(s)) return no('I can’t say what would happen to Robinhood or your account with it.');
  return null;
}

const DO_IT = '(?:sell|buy|dump|purchase|unload|liquidate|trade|swap|exchange|short|get rid of|cash out(?: of)?|grab|pick up|invest|transfer|withdraw|deposit|move|roll|put)';
const ASKS = /\b(?:how|what|whats|what's|which|when|if|would|worth|should|did|have i|suppose|say|get for)\b|\?\s*$|[,;:]/i;
/**
 * 'order' for something to be done ("sell all my Disney now"), 'advice' for a
 * choice to be made ("hold or dump Realty Income"), or null. The sums are still
 * given; that it can't trade, or that the choice is theirs, is said with them.
 */
export function wants(text) {
  const s = String(text).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  // "How much should I sell to get $500" is a sum, not a choice.
  const toGoal = /\bshould (?:i|we)\b.*\bto (?:get|hit|reach|raise|have|be|cover|break|bring|make|match|keep)\b/i.test(s);
  if (!toGoal && /\b(?:should (?:i|we|my)(?! (?:expect|get|receive|see|have (?:gotten|received)))|(?:whether|if|when) (?:i should|to) (?:hold|sell|buy|keep|dump|get out|add)|(?:hold|keep)(?: it| on(?: to)?| onto)?(?: \w+)? or (?:sell|dump|fold|drop|ditch|cut|let (?:it )?go)|(?:sell|dump|drop|ditch|cut) (?:it |\w+ )?or (?:hold|keep)|(?:is|was) (?:it|now|this) (?:a )?(?:good |bad |right |the right )?time to|worth (?:keeping|holding|selling|buying|adding)|(?:do|would) you (?:recommend|suggest|sell|buy|think i)|\b(?:is|are)(?:n'?t)?\b.*\b(?:a|still a) (?:sell|(?:good |bad )?buy|hold|keeper)(?: right now| now)?\W*$)/i.test(s) && !/^\W*(?:how|what|when|which|list|show|last|biggest|largest|smallest|average|my)\b.*\b(?:buy|sell)\W*$/i.test(s)) return 'advice';
  const lead = /^\W*(?:(?:hey|hi|ok|okay|yes|now|just|then|so|alright|robinhood|folioglass)[\s,!.]+)*(?:(?:please|pls|plz|kindly)[\s,]+|(?:can|could|would|will) (?:you|u)(?: please| pls| help me(?: to)?| go ahead and)? |(?:you|u) (?:can|could|will|would) |(?:i(?:'d| would)? (?:want|like|need)|i wanna)(?: you)? to |go ahead and |let's |lets |help me(?: to)? )*/i;
  const asked = s.match(lead)[0];
  const rest = s.slice(asked.length);
  if (!new RegExp(`^${DO_IT}\\b`, 'i').test(rest) || /^(?:buys?|sells?|trades?|deposits?|withdrawals?|transfers?|purchases?|moves?) (?:history|this|last|in|of|by|price|average|orders?)\b/i.test(rest)) return null;
  const body = rest.replace(/[?!.\s]+$/, '');
  if (ASKS.test(body) || /\b(?:in|by) order\b|^put (?!.*\b(?:in|into|on|to)\b)|^put my\b|\bto (?:have|get|be|raise|reach|hit|keep)\b/i.test(body)) return null;
  return 'order';
}
export const SAYS = { order: 'I can’t trade for you; that’s done in Robinhood. What it would come to: ', advice: 'That choice is yours. The numbers: ' };
/** Whether an order is meant as one ("please", "now", in capitals), and not the short way to ask what a sale would come to ("sell 2 tesla"). */
export const isMeant = (text) => /\b(?:please|pls|plz|now|asap|immediately|right away|today|rn|can you|could you|will you|i want|i need|i'd like|go ahead|for me)\b|!/i.test(text) || (/[A-Z]{3,} [A-Z]{2,} [A-Z]{2,}/.test(text) && !/[a-z]/.test(text));
