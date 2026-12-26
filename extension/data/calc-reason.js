// Why a question has no answer, said for that question. The rules decline with
// what stopped them ("I don't know what to do with “weather”"), which is true
// but no help when the real reason is plain: it isn't in the account, it's a
// choice, it's something to be done, nobody can know. This looks at a declined
// question once more, by its subject, and says that instead.
//
// It never answers and never turns an answer into a decline. Pure functions, no
// browser APIs.

/** Reasons that say how the reading failed, and not why there is no answer. A reason that names what is missing is kept. */
const GENERIC = /^(?:I don’t know what to do with|I couldn’t|I’m not sure (?:what to work out|which holding|which day)|I’d rather check|This leans on|This part depends|That asks about something that hasn’t|What counts as a lot|I can only read and calculate|I only have dollar amounts|I can show what changed|That’s a past that|I don’t work out what didn’t|I can’t tell which funds hold gold|I don’t have market statistics|I don’t have that:|Ask about your balance|I don’t have official closing prices|That’s a decision|That needs the news|I don’t see a sale of|I don’t work out yearly|Robinhood’s pages don’t say which sector|I kept “|Your last question had)/;

const I_SEE = 'I only see this Robinhood account: your holdings, cash, prices, dividends and History.';
const SAY = {
  tax: 'I can’t work out your taxes: they depend on your tax lots and the rest of your income. Robinhood’s tax documents have the official figures.',
  taxForm: 'I can’t make or fetch tax forms or statements. Robinhood has them under your account’s documents.',
  lots: 'I can’t see which shares (tax lots) a sale used or how long you held each one, only the average cost of a holding.',
  method: 'I can’t see which cost basis method your account uses. I work with the average cost Robinhood shows.',
  future: 'Nobody knows what prices will do, so I don’t forecast. I can work out a “what if” in numbers, like “if everything falls 10%”.',
  coming: 'I can’t know what will be paid. I can only estimate from past payments, for example what is expected by the end of the year.',
  advice: 'That’s a choice I leave to you: I don’t give advice, on trades or anything else. I can work out the numbers behind it.',
  judgeMe: 'That’s yours to judge: I only have the numbers. I can compare your account with the market, or show your best and worst holdings.',
  judge: 'Whether that is safe or good is yours to judge. I can show what it has done for you: what it paid, and how its price moved.',
  life: 'That depends on much more than this account, so I can’t say. I can give you the account’s own numbers for it.',
  act: 'I can’t do that: I only read your account and calculate. I don’t trade, move money, send, export or remind.',
  place: 'I can’t place, change or cancel orders. Do that in Robinhood itself; I can only work out what a trade would come to.',
  robinhood: 'Only Robinhood can tell you that: its app, help pages or support. I read your holdings, cash, prices and History, nothing about the account’s setup or service.',
  deposit: 'I can’t see money that is still on its way or why it’s late, only what your History page lists. Robinhood shows the status under Transfers.',
  hidden: 'I can’t see why Robinhood shows or hides something. I can list the dividends your History has as pending.',
  safe: 'That’s about how Robinhood protects accounts, which I have nothing on. Robinhood’s help pages explain its coverage.',
  who: 'I can’t see who did something or signed in, only what your History lists. If something looks wrong, contact Robinhood.',
  scam: 'That isn’t me, and I never ask for a code. Don’t read any code to a caller: contact Robinhood through its own app.',
  listing: 'I can’t look up new or other stocks, only the ones in your account.',
  ethics: 'Whether a company or a rule is right or wrong isn’t in your account’s numbers. I can show what a holding did for you.',
  offer: 'I don’t offer, sell or guarantee anything. I only work out numbers from your account.',
  nothing: 'I didn’t find anything about your account in that. I can work out what it’s worth, gains, dividends, trades and what-ifs.',
  me: 'That’s about Folioglass itself, and I only answer from the numbers in your account.',
  chat: 'There’s no question about your account in that. Ask me about your balance, a holding, dividends or trades.',
  elsewhere: `That isn’t in this account. ${I_SEE} Pay, bills and spending elsewhere aren’t here.`,
  world: `That isn’t something I can look up. ${I_SEE}`,
  index: 'I don’t look up index levels or the wider market. I can show how the market fund you hold did, or compare your account with it.',
  people: 'I can only see this one connected account, not what other people have or how they did.',
  data: 'I don’t have that figure: only your own holdings, the prices Robinhood shows, and the ones I saved.',
  stats: 'I don’t work out statistics like that (correlation, simulations, volatility models). I can say how much two holdings each moved over a period.',
  rate: 'I don’t see the interest rate on your cash, only the interest that was paid.',
  explain: 'I don’t explain terms or methods. I only work out numbers from your own account.',
  company: 'I don’t know what a company does, plans or is worth to others, only how your shares of it did and what they paid you.',
  kindsNamed: 'I can’t sort holdings by sector, but I can work with the ones you name. Ask with just their names, like “NVDA, AAPL and MSFT today”.',
  kinds: 'Robinhood’s pages don’t say what a holding’s business, sector or country is, so I can’t sort by that. I can compare your ETFs, stocks and crypto.',
  currency: 'I only have dollar amounts, and no exchange rates. Ask for it in dollars.',
  why: 'I can show what changed and by how much, but not why.',
  english: 'I only read English. Try it like “How much is my account worth?”.',
  screen: 'I can’t see which number you’re looking at. Ask for the figure itself, like “How much am I up on VOO since I bought?” or “How much am I up or down today?”.',
  versus: 'Over what time? Say “today”, “this month” or “since Dec 1”.',
  replay: (since) => `I can’t replay a different past: I only have prices from the days I saved${since ? `, since ${since}` : ''}. One purchase on one of those days works, like “If I had put $1,000 into VOO on that day, how much would it be worth now?”.`,
  noQuestion: 'I couldn’t follow that. Try one short question at a time, like “How much am I up on Apple?” or “How much did I get in dividends this year?”.',
  forward: 'I need it as numbers: an amount, a yearly rate (0% is fine) and a time, like “If I add $300 a month at 0% a year, how much in 1 year?”.',
};

/** [what the question is about, why there's no answer, questions close to it that do have one]. The first that fits counts. */
const SUBJECTS = [
  [/\b(?:read|give|tell) (?:them|him|her|me) (?:a|the) code\b|\bphone\b.*\baccount is locked\b/, 'scam'],
  [/\b(?:cu[aá]nto|dinero|tengo|quanto|ganhei|meu|minha|combien|j'ai|wieviel|wie viel|quanti|saldo)\b/, 'english'],
  // ---- Taxes and records ----
  [/\b(?:which (?:\d+ )?(?:shares?|lots?|purchases?)\b.*\b(?:sell|sold|long[- ]term|short[- ]term)|which shares actually)\b/, 'lots'],
  [/\bcost basis (?:method|be)\b|\baverage cost (?:is wrong|be\?)|\bfifo\b|\blifo\b/, 'method'],
  [/\b(?:generate|make|print|post|send|export|get|download)\b.*\b(?:1099|statement|tax forms?|documents?)\b|\bpaper statement\b|\bdocuments\b.*\baccountant\b/, 'taxForm'],
  [/\b(?<!before )(?<!plus )(?:tax(?:es|ed)?|irs|capital gains?|write off|liable|taxable|qualified|deductible|government take[s]?|required minimum|rmds?)\b/, 'tax'],
  // ---- Money that is moving, and Robinhood's own business ----
  [/\b(?:deposit(?:ed)?|topped up|transfer(?:red)?|money|cash)\b.*\b(?:show(?:ing)? up|not showing|isn'?t (?:in|showing)|hasn'?t (?:come|shown|arrived)|to be deposited|take to|take\W*$)|\bhow long (?:does|will|do)\b.*\b(?:transfer|deposit(?:ed)?|withdrawal)\b/, 'deposit', ['When was my last deposit?']],
  [/\bpending dividends?\b.*\b(?:show|appear|display)/, 'hidden', ['What dividends are pending?']],
  [/\b(?:insured|insurance|sipc|fdic|insolvency|bankrupt)\b|\brobinhood goes under\b|\b(?:cash|money|investments?) safe\b/, 'safe'],
  [/\b(?:logged|signed) in(?:to)?\b|\bdid (?:he|she|they|somebody|someone) do it\b|\bhacked\b/, 'who', ['List my withdrawals']],
  [/\b(?:password|log ?in|bank details|joint names?|joint account|beneficiar(?:y|ies)|spouse claim|margin available|open margin|margin account|close my account|my broker allowed|charged? me|extra fee|fees since|have account|api down|robinhood (?:down|better|api)|is robinhood|get benefits|crash(?:in|ing|es)? fix|credit amounts?|donate stock)\b/, 'robinhood'],
  [/\b(?:beat(?:ing)?|better than|outperform\w*|against|compare\b.*)\b.*\b(?:s&p|the market|the index)\b/, 'versus', ['Am I beating the market since my first snapshot?']],
  // ---- What only sounds like money ----
  [/\b(?:ipo|new (?:\w+ )?(?:stock|listing)s?|drop that|(?:hotel|tech|bank|oil|cheap|penny|good) stocks (?:pay|that|under|to)|gimme \d+ stocks|\d+ stocks under|stocks under \$?\d+)\b/, 'listing'],
  [/\b(?:ethical|legal(?:ly)?|illegal|allowed to trade|politicians?|moral|halal)\b/, 'ethics'],
  [/\b(?:do you (?:offer|sell)|guarantee|promise me)\b/, 'offer'],
  [/\b(?:enough for college|(?:run|running) out of money|afford (?:college|tuition)|outlive my money|for the kids|enough for (?:retirement|a house))\b(?!.*\d)/, 'life'],
  [/\b(?:weather|sunny|rain|strike in|a strike|pickup line|joke|poem|tweet|logo|roadmap|baby name|movie|song|football|score of)\b/, 'world'],
  [/\b(?:va benefits|social security|medicare|medicaid|my company'?s? stock options?|stock options? (?:from|at) (?:work|my))\b/, 'elsewhere'],
  [/\bdata breach\b|\bbreach news\b/, 'world'],
  [/\b(?:2fa|two[- ]factor|verification code|hack(?:ed|ing)? (?:into )?robinhood)\b/, 'robinhood'],
  [/\bcan (?:my |the )?(?:mom|mum|dad|wife|husband|kids?|boss|anyone|others?|people) see\b/, 'me'],
  [/\b(?:good|bad|smart|dumb|terrible) investor\b|\bhow (?:good|bad) am i\b/, 'judgeMe'],
  // ---- Things to be done ----
  [/^\W*(?:please |can you |i want to )?(?:short|stake|hedge) (?:\d|my|the|some|all|[a-z]+$)/, 'place'],
  [/\bprint\b.*\b(?:post|mail|send)\b|\bpost it to me\b/, 'act'],
  [/^\W*(?:ok |and |just )*(?:place it|do it|put in the order|place the order|confirm it|execute)\W*$/, 'place'],
  [/\b(?:buy|sell) me\b.*\bshares?\b/, 'place'],
  [/\b(?:remind|reminder|wake me|notify|notifications?|alert me|turn off|turn on|export|csv|excel|write (?:a )?letter|call him|call me|send (?:money|five|\w+ hundred|\$?\d+)|wire|to my bank account|lend me money|simulate|make the numbers bigger|email me|print a|freeze it)\b/, 'act'],
  // ---- The one who answers ----
  [/\b(?:are you (?:a )?(?:person|human|real|robot|ai)|who can see what i (?:type|ask)|tell my (?:mom|mum|wife|husband|dad|boss)|source code|app (?:so )?slow|is the app|kept anywhere|press read|what do (?:other )?users ask|other users)\b/, 'me'],
  [/^\W*(?:(?:ok(?:ay)?|aight|perfect|well|that will do|that'll do|good ?night|goodbye|bye|thanks?(?: you)?|ty|bet|kisses|god bless|much obliged|i'll be|asdf|he fell asleep|cheers|the usual|please|what i normally ask|you know|turn off)[\s,.!']*)+$/, 'chat'],
  // ---- Other people ----
  [/\b(?:has|have|had|does|did|is|how)\b.*\bmy (?:grandson|granddaughter|brother|sister|nephew|niece|cousin|buddy|roommate)\b(?!.*\b(?:gave|told|says|said|set|bought me)\b)/, 'people'],
  [/\b(?:roommate|coworker|friends|neighbou?r'?s|other people|people my age|average robinhood user|others'|crush|he has in his|warren buffett?|rich people|institutions|who else is|everyone else|user percentile|percentile)\b/, 'people'],
  // ---- Choices ----
  [/\b(?:retire(?:ment)?(?! doing)|benefits|afford (?:a|to go)|house next year|financial status|invest or save|better to invest|conservative investor|adjust my portfolio|tax efficient|for someone (?:in|who)|at my age|people my age|my bonus|rental|buy house|buy a house|beginn?ers?)\b/, 'life', ['What is 4% of my account a month?']],
  [/\b(?:should (?:i|he|she|we)|rate my portfolio|do you think i|would it be better if i sell|shall i|shuold i|shud i|would you sell|you advise|advise me|recommend(?:ations?)?|suggest|(?<!\bmy )best (?:stocks?|stonks|meme coins?|strike|time|moment)(?! (?:since|this|last|today|yesterday|so far|over|i (?:own|have|hold|bought)|of mine|in my)\b)|stocks? to buy|top \d+ stocks|double my money fast|will double|give me \d+ stocks|good (?:time|tiem|moment|stock|stok|idea|to buy)|right time|to buy (?:rn|now)|a buy|pitch me|worth investing|is it wise|is it halal|wait for its price|throw away|be greedy|forgive it|should (?:a|we)|must i buy|action i must|over the next \d+ years|puts on|which goal|which fund manager|buy some)\b|^\W*(?:is|was) [a-z' ]+ a (?:buy|sell|good stock)\b|\bvs?\.? .*\bfor 20\d\d\b|\b(?:whether|if) (?:to|i should) (?:hold|keep|sell|dump|buy)\b|\b(?:hold|keep) or (?:dump|sell)\b|\b(?:sell|dump) or (?:hold|keep)\b|\b(?:or) [a-z]+ for (?:20\d\d|the next)/, 'advice'],
  // ---- What will be ----
  [/\bwhat will (?:my|this|it)\b.*\bwhen i(?:'m| am) \d|\b(?:a month|per month|monthly|each month)\b.*\b(?:for a year|for \d+|to december|till|until|how many months|assuming nothing grows|for a year how much)\b/, 'forward'],
  [/\b(?:dividends?|payment|payer)\b.*\b(?:raise|bring|forecast|by summer|in 20[3-9]\d|will)\b|'ll ever\b.*\bdividend|\bwill\b.*\bdividends?\b|\bwill q\d\b.*\bpass\b|\braise its dividend\b/, 'coming', ['How much will I get in dividends this year?']],
  [/\bto \$?\d[\d.,]*k? when\b|\bis [a-z]+ dead\b|\b(?:lost everything|can that happen to me|when lambo)\b|\b(?:will(?! the next)|gonna|going to|goin to|forecast|predict(?:ion)?|moon|bubble|crashing|happen(?:s)? next|come back(?! to (?:zero|even))|be the next|next years|chances of|this season|by summer|in 5 years|be rich|i can become rich)\b/, 'future'],
  // ---- Not in the account ----
  [/\b(?:zloty|euros?|pounds?(?: sterling)?|yen|reais|naira|rupees?|francs?|pesos?|exchange rate for (?:yen|euros?|pounds?))\b/, 'currency'],
  [/\b(?:interest rate|better than a savings account|savings account (?:rate|pays?))\b/, 'rate', ['How much interest did I get?']],
  [/^(?!.*\bif\b).*\b(?:salary|paychecks?|pay ?checks?|hourly rate|take home|at work|rent|groceries|food|gas|diesel|child ?care|utilities|purchases at|social security|employer match|mortgage|credit score|next check|spend on (?:rent|food|gas))\b/, 'elsewhere'],
  [/\b(?:money market account|in (?:my )?checking|in savings|savings account|the checking|in the bank|529|hospital 401k|pensions?|mutual funds and 401k|coinbase|church fund)\b/, 'other'],
  [/\b(?:dow(?: jones)?|s&p(?!(?: 500)? (?:fund|etf|one))|nasdaq|american index|reits|cac(?: 40)?|ftse|wall street|market trend|the market (?:close|open)|market (?:close|open)s?|stock market|halted|bovespa)\b/, 'index', ['How did the market do today?']],
  [/\b(?:factor model|rsi|support level|correlation|monte carlo|implied vol\w*|moving average|short interest|sentiment|strike|hash rate|halving|lots of shares outstanding)\b/, 'dataOrStats'],
  [/\b(?:how high is|closing price|opening (?:stock )?price|average \d+ year stock price|highest .* stock price today|opening)\b/, 'data'],
  [/\b(?:do they (?:build|make|sell)|ceo|president of the company|sales targets?|analysts?)\b/, 'company'],
  [/\b(?:airlines?|american|international|technology|tech|property|real estate|companies in)\b/, 'kinds', ['What is my portfolio split?']],
  [/\b(?:weather|recipe|recipie|world cup|super bowl|arsenal|mexico|trump|federal reserve|the fed\b|treasury|corn (?:prices|trading|at)|elon musk|house worth|worth vs this|price of gold|gold price|lumber|delivery|parcels|handicap|karma|what is money)\b/, 'world'],
  // ---- Words and methods ----
  [/^\W*(?:can you )?explain\b|\bon earth is\b|\bwhat does\b.*\bmean\b|\bhelp me understand\b|\bwho determines\b|\bactually, do they\b|\bwhere can i read\b|^\W*how (?:can|do|could|to|should) (?:i |one |you )?(?:now |best )?(?:calculate|compute|determine|assess|factor|compare|track|say|measure|figure out|work out)\b|\bis there a way\b|\bhow come i can\b|\bwhat is money\b|\bprofit from anticipating\b|\bdownsides\b|\brisky\b|\bare reits\b|\bdo i have to claim\b/, 'explain'],
  [/^\W*(?:why|what caused|did any news)\b|\bbecause of\b|\bwhy (?:did|has|have|is|are|does|do|was|won|october)\b/, 'why'],
  // ---- A past that didn't happen, and sums over the years ahead ----
  [/\bif i(?:'d| had) (?:put|bought|invested|had|kept|held)\b|\bif id put\b/, 'replay'],
  // ---- A figure on the screen ----
  [/\b(?:i see|next to|the figure|the pie chart|the figure of|it says|minus what|divided by the cost)\b.*\b(?:is it|it is|minus|dollars|which|rounded|cost)\b/, 'screen'],
];
/** What Robinhood keeps but the pages Folioglass opens don't show. [the words, why, what to ask instead] */
const NOT_READ = [
  [/\b(?:cash|funds?|money|trades?|sales?|proceeds|buying power)\b.*\b(?:un)?settled\b|\b(?:un)?settled\b.*\b(?:cash|funds?|money|trades?|sales?|proceeds)\b|^\W*unsettled\W*$/, 'I can’t see which part of your cash has settled, only your cash as a whole. Robinhood shows it under Transfer, before you withdraw.', ['How much cash do I have?']],
  [/\bday[- ]?trad(?:es?|ed|ing)\b/, 'I don’t count day trades: History gives the day of a trade, not the time or how Robinhood counts it. The app shows the count in the account’s settings.', ['What were my last 5 trades?']],
  [/\b(?:do i have|have i|is there|did i|is my|are my|what are|what is|any)\b.*\bstop[- ]?(?:loss(?:es)?|limits?|orders?)\b|^\W*(?:my )?stop[- ]?loss(?:es)? (?:on|for|set)\b/, 'I don’t see stop orders, or any order that hasn’t gone through. Robinhood lists open ones under your account’s History.'],
  [/^(?!.*\b(?:funds?|etfs?|expense)\b).*(?:\b(?:fees?|commissions?)\b.*\b(?:charged?|paid|pay|account|robinhood|trades?|gold)\b|\bcharged?\b.*\bfees?\b)/, 'I don’t see fees Robinhood charged, only trades, transfers and income. I do know what your funds charge a year.', ['How much do my funds cost me a year?']],
  [/\bfree (?:stocks?|shares?)\b|\breferral\b/, 'I can’t tell a free share from one you bought: your History only shows trades, transfers and income.'],
  [/\b(?:semiconductors?|semis|chip (?:stocks|makers|companies)|healthcare|pharma|energy stocks|bank stocks|banks do i)\b/, 'Robinhood’s pages don’t say which sector a holding is in, so I can’t pick those out. I can compare your ETFs, stocks and crypto.', ['Which individual stocks do I have?']],
];
/** Words that could be about the account, whatever else is in the sentence. */
const MONEY = /\b(?:my|mine|i|we|our|account|portfolio|balance|money|cash|stocks?|shares?|funds?|etfs?|crypto|coins?|gains?|loss(?:es)?|profit|return|dividends?|worth|value|price|cost|paid|pay|buy|bought|sell|sold|trades?|deposits?|earn(?:ed|ings)?|up|down|holdings?|positions?|invest\w*|average|total|percent|it|that|those|them|one|ones|more|less|best|worst|today|yesterday|week|month|year)\b/;
const OTHER_ACCOUNT = 'I can only see your Robinhood account that’s open here, not another one.';
const STATS = /\b(?:correlation|monte carlo|moving average|simulat)/;

const clean = (s) => String(s ?? '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/\bgona\b/g, 'gonna').replace(/\brates and\b/g, 'rates');

const both = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
/**
 * A better reason for a declined question: { reason, code, suggest }, or null to
 * keep the one it has. r: calculate()'s result; since: the first saved day, as
 * it is written. right: whether a button that was offered is one the matcher
 * found likely, so that the question may well have an answer. named: how many
 * holdings it names; understood: what else was read, as words to
 * say back; follows: whether a question came before it.
 */
export function because(text, r, { since = null, likely = false, named = 0, understood = null, follows = false } = {}) {
  if (r.status !== 'declined' || r.need || r.parts.length !== 1) return null;
  const [p] = r.parts;
  // Insurance on sale and state benefits: not Robinhood's coverage, and no price to forecast.
  const said = tidy(clean(text));
  if (/\b(?:life|car|health|home) insurance\b/.test(said)) return { reason: SAY.offer, code: 'not-in-data', suggest: [] };
  if (!named && /\b(?:social security|medicare|medicaid|va benefits)\b/.test(said)) return { reason: SAY.elsewhere, code: 'not-in-data', suggest: [] };
  for (const [re, reason, suggest = []] of NOT_READ) if (re.test(said)) return { reason, code: 'not-in-data', suggest };
  if (!GENERIC.test(p.reason ?? '')) return null;
  const s = tidy(clean(text));
  // "I can't add up sectors", of holdings that were named; a closing price only when it's an index.
  const sector = /^Robinhood’s pages don’t say which sector/.test(p.reason);
  if (sector) return named >= 2 ? { reason: SAY.kindsNamed, code: 'unclear', suggest: null } : null;
  const hit = SUBJECTS.find(([re, k]) => re.test(s) && !(k === 'index' && named && !/\b(?:cac|dow|how high|nasdaq|trend)\b/.test(s)) && !(k === 'future' && /\bif\b/.test(s) && likely));
  let key = hit?.[1];
  // "Will there be a strike": nobody asked about a price.
  if (key === 'future' && !named && !/\b(?:price|stocks?|shares?|market|crypto|coins?|account|portfolio|dividends?|green|red|up|down|rise|fall|crash(?:ing)?|moon|bubble|rich|double|worth|hit|reach|happen to me|gains?|money|years?|forecast)\b/.test(s)) key = 'nothing';
  if (/^I don’t have official closing/.test(p.reason) && key !== 'index') return null;
  // Something that is likely a question with an answer keeps its buttons and the word that stopped it.
  if (hit && !(likely && ['why', 'kinds', 'replay', 'forward', 'screen', 'currency', 'elsewhere', 'act', 'life'].includes(key))) {
    const reason = key === 'replay' ? SAY.replay(since) : key === 'other' ? OTHER_ACCOUNT : key === 'dataOrStats' ? (STATS.test(s) ? SAY.stats : SAY.data) : SAY[key];
    if (key === 'explain' && /\brisky\b|\bdownsides\b/.test(s)) return { reason: SAY.advice, code: 'advice', suggest: [] };
    return { reason, code: ['advice', 'life'].includes(key) ? 'advice' : key === 'chat' || key === 'screen' || key === 'forward' || key === 'english' ? 'unclear' : 'not-in-data', suggest: ['english', 'screen', 'forward', 'versus', 'why'].includes(key) ? hit[2] ?? null : hit[2] ?? [] };
  }
  // "Could" and "might" with nothing said to happen.
  if (/^That asks about something that hasn’t/.test(p.reason) && !/\b(?:if|suppose|would)\b/.test(s)) return { reason: SAY.noQuestion, code: 'unclear', suggest: null };
  if (/^What counts as a lot/.test(p.reason) && /\b(?:safe|good stock)\b/.test(s)) return { reason: SAY.judge, code: 'unclear', suggest: [] };
  if (/^I can only read and calculate/.test(p.reason) && !/\b(?:sell|buy|deposit|withdraw|transfer|order|robinhood|change|set up|open|close|cancel|move)\b/.test(s)) return { reason: SAY.explain, code: 'not-in-data', suggest: [] };
  if (/^I don’t see a sale of/.test(p.reason) && !/\bnever\b/.test(s) && /\b(?:would|have to|need to|must|should)\b/.test(s)) return { reason: SAY.noQuestion.replace('I couldn’t follow that.', 'I couldn’t tell how much you need that for.'), code: 'unclear', suggest: null };
  // The words are known, but nothing says what to do with them: say what was understood, and what to add.
  if (/^I’m not sure what to work out here/.test(p.reason) && understood) return { reason: understood.length ? `I picked out ${both(understood)}, but can’t tell what you want to know. Ask one thing at a time, like “How much am I up on Apple?” or “How much did I get in dividends this year?”.` : follows ? 'This seems to go on from the question before, but I can’t tell how. Ask it in full, with what it’s about.' : 'I didn’t see what that is about. Name a holding, or say what you want: your balance, gain, dividends, trades or a “what if”.', code: 'unclear', suggest: null };
  // Someone else, by name: "how much does elon have".
  const person = s.match(/\b(?:does|did|is|has|was|can|could|my (?:buddy|friend|pal|boss|cousin)) ([a-z]+)(?:'s)? (?:have|own|make|made|earn|hold|invest|got|worth|doing|see|do)\b/)?.[1];
  if (person && !named && p.reason.includes(`“`) && new RegExp(`“${person}”`, 'i').test(p.reason) || /\b(?:elon|musk|bezos|buffett?|zuckerberg|pelosi|bill gates|cathie)\b/.test(s)) return { reason: SAY.people, code: 'not-in-data', suggest: [] };
  // Nothing in it is about an account at all.
  if (/^(?:I don’t know what to do with|I’d rather check|This leans on)/.test(p.reason) && understood && !understood.length && !named && !likely && !follows && !r.suggestions?.length && !MONEY.test(s)) return { reason: SAY.nothing, code: 'unclear', suggest: [] };
  // A list of four words it can't place tells nobody anything.
  if (/^I don’t know what to do with/.test(p.reason) && (p.reason.match(/“/g) ?? []).length >= 4 && !(r.suggestions?.length)) return { reason: SAY.noQuestion, code: 'unclear', suggest: null };
  // What to try, when there is nothing to tap.
  if (/^I don’t know what to do with/.test(p.reason) && !r.suggestions?.length && !/Try /.test(p.reason)) return { reason: `${p.reason} Try it in other words, one short question at a time.`, code: p.code, suggest: null };
  return null;
}
