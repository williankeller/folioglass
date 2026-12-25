// The words Ask's calculator understands: every phrase maps to one concept, and
// company names map to tickers. A word that isn't here is unknown, and a
// question with an unknown word is declined (calc-read.js), so adding a word
// here is a promise that every calculation allowing its concept reads it right.
// Pure data, no browser APIs.

/**
 * Words that carry no meaning for the calculation, wherever they stand. Nothing
 * that could change an answer belongs here: words that only sometimes matter
 * ("still", "had", "some", "that") are in SOMETIMES in calc-read.js, and words that
 * are only safe inside a phrase ("work out", "tell me") are in FILL below.
 */
export const FILLER = new Set((
  'a an the i im ive i\'m me my mine myself we our is are be been being am do does did done doing of in on at to for from by with ' +
  'and as it\'s its there here what whats hows know see you your ' +
  'please pls plz hey hi hello ok okay thanks thank just really actually so well um hmm right now currently presently moment atm already ' +
  'exactly roughly approximately about around has into folioglass quick quickly question wondering curious ' +
  'check look looking figure calculate compute money dollars dollar usd bucks buck ' +
  'then how but thing things sitting anything'
).split(' '));

/**
 * concept -> phrases (lower case, longest match wins). One phrase belongs to
 * one concept; calculations say which concepts they need and which they allow.
 */
export const CONCEPTS = {
  // Phrases that mean nothing here, though their words might.
  FILL: 'in other words|work out|find out|figure out|tell me|let me know|let me see|give me|show me|help me|can you help|help me understand|want to know|wanna know|want to see|like to know|like to see|would like to know|need to know|quick question|i have a question|sitting around|come out to|comes out to|comes to|add up to|so far|how far|out of|thinking of|thinking about|after that|after this|biggest first|largest first|highest first|comes from|coming from|do you know|at all|as well|of course|by the way|as far as|look at|take a look at|pull up|bring up|view|over there|for me|yes or no|make me the|make me a|the hell|the heck|the fuck|so much|is trash|is garbage|isn\'t it|isnt it|separately|at market|at market price|at the market price|at today\'s price|at today\'s prices|at the current price|come from|came from',
  // Known words that together mean something no calculation covers: always declined.
  ODD: 'money market|money markets|money market fund|dollar cost average|dollar cost averaging|dollar-cost average|basis point|basis points|us stock|us stocks|us equities|us market|us companies|under the hood|anything but|nothing but|bond market|housing market|mark to market|cost of living|what\'s up with|whats up with|401k|401ks|403b|10-k|10-q|8-k',
  HOWTO: 'how do i|how to|how can i|where do i|where can i|how would i|can you buy|can you sell',
  COMPARED: 'how do i compare|how do i stack up|how do i do against|how do i measure up',
  AFTERTAX: 'after tax|after taxes|before tax|before taxes|pre-tax|pretax|after-tax|net of tax',
  HOWMUCH: 'how much|how big is the|how big a|how large is the|how much money|how many dollars',
  HOWMANY: 'how many|how many times|how many different|how many separate|number of|count of',
  WHEN: 'date|dates|when|whens|what day|what date|which day|which date|how soon|how long until',
  HOWLONG: 'how long|how long since|how long has it been since|how long ago|how many days since|how many days ago|how many days has it been since|days since',
  EVER: 'ever|since the beginning|since inception|since day one|since forever|of all time',
  WHICH: 'which|which one|which ones|who',
  WHERE: 'where|wheres',
  // "Second biggest": only calculations that count places read it.
  // Deposits, or dividends and interest: an answer gives each.
  MONEYIN: 'cash received|cash came in|cash coming in|total cash received|money came in|money come in|money comes in|money coming in|came in',
  SUMMARY: 'summary',
  NTH: 'second|2nd|third|3rd|fourth|4th|fifth|5th',
  // Asked for fun: the answer is the account's value.
  RICH: 'millionaire|a millionaire|multimillionaire|a multimillionaire|billionaire|a billionaire|rich|wealthy|broke',
  // Somewhere this can't see: an answer has to say so.
  BANK: 'bank balance|bank account|bank accounts|bank account balance|bank account balances|bank balances',
  CLOSE: 'closing price|closing prices|close price|closing|close at|closed at|close out at|closed out at',
  WHY: 'why|how come|what happened|reason|reasons|because|cause|caused',
  SHOULD: 'should|should i|recommend|recommendation|advice|advise|suggest|good idea|bad idea|smart to|wise to|better to|worth buying|worth selling|worth it|too late to|good time to|safe to',
  LIST: 'every time|each time|all the times|list|list all|list out|show all|breakdown|break down|each|each of|every|individually|per holding|by holding|per position|one by one|by position|per stock|by stock|per company|by company|per ticker|by ticker|by payer|per payer|by symbol|per symbol|by source',

  WORTH: 'worth|value|bal|balances|the market value|valued|values|market value|total value|balance|worth of',
  PRICE: 'price|prices|selling for|sells for|selling at|sells at|goes for|going price|asking price|the market price|trading price|market price|price per share|price a share|per share|stock rate|stock rates|share rate|share rates|stock quote|stock quotes|quotes|share cost|stock cost|share prices|stock prices|share price|stock price|trading at|trade at|trading for|quote|going for|current price|per share price',
  SHARES: 'share|shares|unit|units|coin|coins',
  HAVE: 'have|have got|i\'ve got|own|owned|hold|held|got|sitting in|sitting on|tied up|parked',
  HOLDINGS: 'holding|holdings|position|positions|investment|investments|stocks i own|stocks do i own|things i own|names|assets|tickers|stack|bag|bags',
  PORTFOLIO: 'portfolio|portfolios|account|accounts|everything|whole portfolio|entire portfolio|total portfolio|whole account|entire account|total account|net worth|nest egg|all my money',
  TOTAL: 'total|totals|in total|altogether|all together|all told|overall|combined|in all|together|sum|added up|add up|adds up|aggregate|collectively',
  CASH: 'cash|buying power|uninvested|uninvested cash|available cash|cash balance|spare cash|idle cash|dry powder|available to invest|available to trade|cash on hand|available balance|available funds|available money|left to invest|left to spend',
  INVESTED: 'invested|invested in|in the market',
  PCT: '%|percent|percentage|percents|pct|share of|weight|weights|weighting|weighted|allocation|allocated|proportion|fraction|how big a part|how large a part|how big|what part of|portion|slice|make up|makes up|represent|represents|in percent|percent of|percentage of|how big of a part|made up of|take up|takes up|accounts for|account for',
  MIX: 'split between|mix between|divided between|mix|split|asset allocation|asset mix|spread|how is my portfolio split|divided',

  COST: 'cost|costs|paid|pay|cost basis|basis|total cost|spent|spend|spending|put into|put in|purchase price|principal|original investment|initial investment',
  AVG: 'average|avg|mean|on average',
  AVGCOST: 'new average|new average cost|new average price|new cost basis|average cost|avg cost|average price|average buy price|avg price|avg buy price|cost average|average cost basis|avg cost basis|average purchase price|price i paid|cost per share|paid per share|pay per share|average share price|average cost per share|price per share i paid|average paid|entry price|average entry|weighted avg|weighted average cost|weighted avg cost|cost basis per share|basis per share|avg cost basis per share|average cost basis per share',
  GAIN: 'gain|gains|gained|profit|profits|return|returns|returned|up|made|make|making|earned|earn|performance|performed|performing|perform|doing|doing good|doing well|doing great|doing fine|doing ok|doing okay|doing alright|performing well|performing good|roi|pnl|p&l|p/l|p and l|profit and loss|profit or loss|gain or loss|gain/loss|up or down|gone up or down|go up or down|went up or down|goes up or down|total return|total returns|total gain|total gains|total profit|return on investment|in the green|in profit|profitable|ahead|winning|appreciated|gone up|grown|grew|growth|rate of return|in positive|in the positive|positive',
  LOSS: 'is killing me|killing me|made a loss|make a loss|making a loss|took a loss|taken a loss|at a loss|doing bad|doing badly|doing poorly|doing terribly|performing badly|performing poorly|loss|losses|lost|lose|losing|down|in the red|red|underwater|under water|negative|behind|below cost|below what i paid|losers|loser|gone down|total loss|total losses|capital loss|capital losses|in the negative|lost value|losing value|lose value',
  WINNERS: 'winner|winners|gainer|gainers|best performer|best performers|best performing|top performer|top performers|top performing|best stock|best investment|best holding|best position|best pick',
  WORSTS: 'worst performer|worst performers|worst performing|worst stock|worst investment|worst holding|worst position|biggest loser|biggest losers|worst pick',
  BREAKEVEN: 'get me back to even|gets me back to even|getting back to even|get to be even|to be even|break even|broken even|breakeven|break-even|get back to even|back to even|get even|recover|make my money back|make back',
  SINCEBUY: 'since i bought|since buying|since i bought it|since i bought them|since purchase|since i started|since i opened|since i got|since i invested|since i first bought|on what i paid|from what i paid|vs what i paid|versus what i paid|compared to what i paid|over what i paid|against what i paid|all time|all-time|lifetime|to date',
  PRICEGAIN: 'net of deposits|net of my deposits|net of contributions|net of my contributions|price gains|actual price gains|actual gains|actual gain|real gains|market gains|from the market|from price changes|from price moves|from prices',
  UNREALIZED: 'unrealized|unrealised|paper|on paper',
  REALIZED: 'realized|realised|realize|realise',

  BIGGEST: 'biggest|largest|top|most|highest|best|max|maximum|greatest|main|heaviest|number one|#1|single biggest|single largest|biggest single|largest single',
  SMALLEST: 'smallest|lowest|least|worst|tiniest|min|minimum|bottom',
  MORE: 'more|bigger|larger|higher|greater|better',
  LESS: 'less|smaller|lower|fewer|worse',
  THAN: 'than|versus|vs|vs.|compared to|compared with|compare|compares|against|relative to|or',
  OVER: 'over|above|at least|exceed|exceeds|bigger than|more than|larger than|greater than|higher than',
  UNDER: 'under|below|less than|smaller than|lower than|at most',
  DIFF: 'difference|gap|difference between|how much more|how much bigger|how much less',
  NOT: 'not|ignoring|ignore|not counting|not including|leave out|leaving out|leave|leaving|don\'t|dont|never|isn\'t|aren\'t|didn\'t|no|none|without|excluding|exclude|except|besides|other than|apart from|minus|aside from|outside of|ex|non',
  // "Everything but NVDA": everything, leaving out what comes next.
  EXCEPT: 'all but|everything but|everything except|all except|everything except for|all except for',
  STAY: 'stays flat|stay flat|stays the same|stay the same|stays put|stay put|holds steady|hold steady|unchanged|doesn\'t change|don\'t change|flat',
  NEED: 'need|needs|needed|need to|needs to|must|required',
  ENOUGH: 'enough|enough cash|enough money|enough buying power|short|left over|leftover|left',
  ALL: 'all|any|all of|all my|entire|whole|full',
  OTHER: 'other|others|another|rest|remaining|remainder|else|instead',
  IT: 'it|them|they|one|ones',

  IF: 'if|what if|suppose|supposing|say|assuming|assume|imagine|let\'s say|lets say|in case|scenario|were to|hypothetically|what happens|what would happen',
  FALL: 'fall|falls|fell|drop|drops|dropped|crash|crashes|crashed|tank|tanks|tanked|decline|declines|declined|decrease|decreases|goes down|go down|went down|sinks|plunges|plunged|loses|lost another|corrects|correction|pulls back|dip|dips|dipped|slides|slips|tumbles|dropping|falling|falls by|decreasing|declining|sinking|plummeting|slipping|sliding|craters|dumps|sheds|shrinking|going down|trending down',
  RISE: 'rise|rises|rose|goes up|go up|went up|increase|increases|increased|climbs|climbed|jump|jumps|jumped|rally|rallies|rallied|gains another|surges|surged|soars|grows|grow|goes up by|rising|increasing|climbing|growing|going up|pops|popped|moons|appreciates|gained another|rebounds|bounces|trending up',
  DOUBLE: 'double|doubles|doubled|2x|doubling',
  TRIPLE: 'triple|triples|tripled|3x',
  HALVE: 'halve|halves|halved|cut in half|cuts in half|gets cut in half|falls by half|drops by half|fell by half|falls in half|drops in half|lost half|loses half|lose half|dropped by half|dropped in half|half its value|halving|lost half its value|loses half its value|lose half its value',
  TOZERO: 'goes to zero|go to zero|went to zero|goes to 0|went to 0|go to 0|zero|worthless|goes bankrupt|went bankrupt|bankrupt|wiped out|goes bust|went bust',
  REACH: 'hit|hits|reach|reaches|reached|gets to|get to|goes to|go to|went to|got to|climbs to|falls to|drops to|rises to|fell to|dropped to|rose to|goes back to|returns to',
  CROSS: 'cross|crossed|crosses|surpass|surpassed|pass|passed|go over|went over|gone over|go above|went above|gone above|go below|went below|gone below|go under|went under|gone under',
  HALF: 'half|half of|half my|50/50',

  BUY: 'buy it again|buy them again|buy again|buy more again|rebuy|repurchase|buy|buys|bought|buying|purchase|purchased|purchases|add|adding|added|invest|investing|put|putting|throw|goes into|go into|goes in|buy back|buy it back|buy them back|bought back|bought into|buy more|bought more|add to|pick up|picked up|afford',
  SELL: 'sell|sells|sold|selling|sale|sales|unload|dump|get rid of|cash out|liquidate|trim|trimmed|sold off|sell off|sell all',
  TRADE: 'everything i did|everything i\'ve done|everything i have done|operation|operations|past transactions|past transaction|transaction history|trade|trades|traded|order|orders|transaction|transactions|activity|history|moves|buys and sells|buy or sell|bought or sold|buy and sell|bought and sold|bought/sold|buy/sell',
  LAST: 'last|latest|most recent|recent|recently|lately|last time|previous|most recently',
  FIRST: 'first|first time|earliest|originally|initially',
  DEPOSIT: 'inflow|inflows|put money in|put any money in|put in any money|add money|add any money|added any money|add funds|added funds|put into the account|put in the account|put into this account|put in this account|put into my robinhood|put in my robinhood|money added|add to my account|money i added|money i put in|money i deposited|me adding money|adding money|added money|new money|deposit|depositing|deposits|deposited|transferred in|transfer in|contribute|contributed|contributions|contribution|added to my account|put into my account|put in my account|put into robinhood|put in robinhood|moved money in|funded|added cash|transferred into',
  WITHDRAW: 'take money out|take any money out|took money out|took any money out|taken money out|taken any money out|take cash out|taken cash out|took cash out|take any cash out|pull money out|pull any money out|pulled money out|pulled any money out|pull out|moved money out|money out|withdrawing|withdraws|outflow|outflows|withdraw|withdrew|withdrawal|withdrawals|withdrawn|took out|taken out|take out|transferred out|pulled out|cashed out',
  NET: 'net',
  INTEREST: 'interests|interest|interest payments|interest earned',
  LENDING: 'stock lending|lending|securities lending|share lending|lending income',

  DIVIDEND: 'dividend|dividends|divs|div|divvy|divvies|divi|divis|distributions|dividend income|dividend payment|dividend payments|dividend payout|dividend payouts',
  INCOME: 'income|passive income|passively',
  RECEIVED: 'proceeds|received|receive|collected|collect|got paid|been paid|get paid|paid me|pays me|pay me|paid out|pays|payout|payouts|payment|payments|pay out|brought in|bring in|generated|generate|generates|paying|payer|payers|paid to me|gotten|get|getting|send me|sends me|sent me|hit my account|hits my account|land in my account|landed in my account|land|landed|lands|arrive|arrived|arrives|come through|came through|gave|gave me|give|gives|produce|produced|produces|producing|kick off|kicks off|kicked off|throw off|throws off|threw off|spit out|spits out',
  EXPECTED: 'yet to come|still to come|left to come|to come|expect|expected|expecting|upcoming|coming|coming up|next|due|will|gonna|going to|projected|projection|forecast|estimated|estimate|scheduled|on the way|soon|on pace for|on track for|future|should i expect|should i be getting|should i receive|can i expect|do i expect|going forward|moving forward',
  // Paid, or about to be, but not in the account yet.
  PENDING: 'pending|confirmed|not yet received|not received yet|not yet paid|not paid yet|haven\'t received|havent received|yet to be paid|yet to receive|declared',
  YIELD: 'yield|yields|yielding|dividend yield|dividend yields|dividend rate',
  ONCOST: 'yield on cost|on cost',
  PERYEAR: 'per year|a year|yearly|annual|annually|each year|every year|/year|/yr|per annum|annualized',
  PERMONTH: 'per month|a month|monthly|/month|/mo',
  PERQUARTER: 'per quarter|a quarter|quarterly|each quarter|every quarter|/quarter|/qtr',
  PERWEEK: 'per week|a week|weekly|each week|every week|/week',
  PERDAY: 'per day|a day|each day|every day|/day',
  HOWOFTEN: 'how often|how frequently|how regularly|how many times a year|how many times per year',
  // "Best month", "which week": one of them, not a date.
  PERIODS: 'month|months|week|weeks|quarter|quarters|year|years|yr',
  BYMONTH: 'by month|month by month|each month|every month|monthly breakdown',

  // "Am I worse off than a month ago": only ever about the whole account.
  WORSEOFF: 'worse off|better off',
  CHANGE: 'change|changed|changes|move|moved|moving|swing|swung|fluctuate|difference since|gone',
  MOVERS: 'mover|movers|biggest move|biggest moves|biggest mover|biggest movers|big moves|moved the most|moved my account|moved my portfolio|moving my portfolio|responsible for|responsible|to blame for|to blame|driving|drove|dragging|dragged|hurt|hurting|helped|helping|contributed most|contributed the most|held me back|holding me back|weighing on|weighed on|dragged down|dragging down|pulled down|boosted|boosting|lifted|blame for',
  PEAK: 'peak|high|highs|the high|that high|its high|highest saved value|highest saved|all time high|all-time high|ath|highest point|high point|record high|highest value|highest it\'s been|highest its been|high water mark',
  TROUGH: 'low|lows|trough|the low|all time low|all-time low|record low|lowest point|low point|lowest value|bottomed',
  BADDAYS: 'bad days|down days|red days|losing days|bad day|down day|red day|losing day',
  GOODDAYS: 'good days|up days|green days|winning days|good day|up day|green day|winning day',
  RANGED: 'high and low|highs and lows|range',
  DAY: 'day|days|single day|one day|one-day|in a day|in one day|daily',
  STREAK: 'streak|streaks|longest streak|winning streak|losing streak|longest winning streak|longest losing streak|in a row|days in a row|days straight|straight days|consecutive days',
  BENCH: 's&p|s&p 500|s&p500|s and p|s and p 500|s&p index|sp500|sp 500|snp 500|snp500|snp|the market|market|index|the index|benchmark|spx|stock market|broader market|the stock market|overall market',
  BEAT: 'beat|beating|beats|outperform|outperforming|outperformed|underperform|underperforming|underperformed|keeping up with|keep up with|doing better than|do better than|did better than|done better than|lagging|trailing|lag|lagged|lags|trail|trailed|trails|doing as well as|do as well as|did as well as|done as well as|doing as good as|did as good as|better than|worse than|ahead of',

  TARGET: 'what i set|i set|what i wanted|target|targets|target allocation|goal|goals|my plan|desired allocation',
  OFF: 'off|drift|drifted|off target|off track|on target|on track|out of balance|out of whack|balanced|over target|under target|overweight|underweight|away',
  REBALANCE: 'rebalance|rebalancing|get back to|back to|get back on target|bring back',

  TAX: 'tax|taxes|taxed|taxable|owe|irs|capital gains|capital gain|capital gains tax|cap gains',
  HARVEST: 'tax loss harvest|tax loss harvesting|tax-loss harvesting|tax-loss harvest|harvest|harvesting|harvestable|write off|deduct|deduction',
  WASH: 'wash sale|wash sales|wash sale rule|wash-sale|wash-sales|wash rule|wash',
  LOTS: 'lot|lots|tax lot|tax lots',
  LONGTERM: 'long term|long-term|short term|short-term',

  EARNINGS: 'earning report|earning reports|earning date|earning dates|earning call|earnings|earnings report|earnings reports|earnings date|earnings dates|earnings call|report|reports|reporting|report earnings|reports earnings|reporting earnings|quarterly results|quarterly report',
  SWAP: 'swap|swapping|swapped|convert|converting|converted|exchange|exchanging|exchanged|switch|switching|switched|roll|rolling|rolled',
  CUT: 'cut|cuts|cutting|slash|slashes|slashed',
  RAISE: 'raise|raises|raised|hike|hikes|hiked',
  FEES: 'costing me|costing|fee|fees|expense ratio|expense ratios|expenses|management fee|management fees|fund fees|er',
  THROUGH: 'through|contain|contains|once you count|if you count|when you count|counting|once i count|if i count|via|indirectly|indirect|inside|hidden|exposure|exposed|exposed to|overlap|overlaps|overlapping|including funds|including etfs|counting funds|counting etfs|including my etfs|including my funds|counting my etfs|counting my funds|looking through|look through|look-through|underlying|really own|actually own|true exposure|total exposure',
  DIRECT: 'direct|directly|outright',
  COMPANY: 'company|companies|business|businesses',
  SPREAD: 'diversified|diversification|diverse|concentrated|concentration|spread out|top heavy|top-heavy|eggs in one basket|too much in one|all in one|risky|risk',
  RANGE: '52 week high|52-week high|52 week low|52-week low|52 week range|52-week range|year high|yearly high|52wk high|52wk low',
  // A yearly rate of return: no calculation covers it, so the answer can say why.
  YEARLYRATE: 'irr|xirr|cagr|twr|twrr|mwr|mwrr|annualized return|annualised return|time weighted return|time-weighted return|money weighted return|money-weighted return|internal rate of return|compound annual growth rate',
  STATS: 'pe|p/e|pe ratio|p/e ratio|beta|market cap|eps|volume|volatility|sharpe|sharpe ratio|alpha|standard deviation|rsi|moving average|price target|analyst|analysts|rating|ratings',
  // No calculation covers sectors: they're here so the answer can say why.
  SECTOR: 'sector|sectors|industry|industries|tech|technology|tech stocks|tech stock|healthcare|health care|financials|energy|utilities|semiconductors|semis|consumer staples|real estate|industrials',
  BEFOREAFTER: 'before or after|after or before',
  NEWS: 'news|headline|headlines',
};

/** What a group word means. 'stocks' alone is looser than the Stocks group: see calc-read.js. */
export const GROUPS = {
  ETFs: 'etf|etfs|fund|funds|index fund|index funds|index etf|index etfs|exchange traded funds|mutual funds',
  Stocks: 'stock|stocks|individual stocks|single stocks|equities|equity|individual stock|individual companies|single stock|regular stocks',
  Crypto: 'crypto|cryptos|cryptocurrency|cryptocurrencies|crypto holdings|digital assets|crypto currency',
};

/**
 * More phrases for concepts about sizes, targets and funds, one concept a line:
 * [concept, phrases], read like CONCEPTS.
 */
export const MORE_CONCEPTS = [
  ['FREE', 'idle|sitting idle|available|free|unused|undeployed|on the sidelines|to spend|to play with|to work with|just sitting there'],
  ['RANK', 'order my|rank|ranks|ranked|ranking|sort|sorted|by size|by value|by weight|biggest to smallest|largest to smallest|highest to lowest|smallest to biggest|smallest to largest'],
  ['BIGGEST', 'most big|most large|heaviest in|most valuable'],
  ['SMALLEST', 'most little|most small|littlest|tiniest|least valuable'],
  ['RATIO', 'ratio|ratios|divided by|/'],
  ['TIMES', 'how many times bigger|how many times larger|how many times more|how many times as big|how many times the size|times bigger|times larger|times as big|times the size|twice|twice as big as|twice as much as|twice as much|twice as big|twice the size of'],
  ['TOOMUCH', 'too reliant|too dependent|too invested|overinvested|over invested|overloaded|heavy|too much|too big|too large|too heavy|too high|too exposed|overexposed|too many eggs|a lot|alot|a big one|a big part|a large part|a big chunk|a large chunk|a big position|a large position|a big share|too big a part|too big of a part|too large a part|too big a position'],
  ['SPREAD', 'too much in one stock|too much in one holding|too much in one company|too much in one place|too much in one position|too much in a single stock|too much in one thing|in one stock|in one company'],
  ['HHI', 'hhi|herfindahl|herfindahl index'],
  ['MEASURE', 'express|expressed|convert|converted|in terms of|measured in|denominated in|equivalent|equivalent to|equal|equal to|equals'],
  ['SATS', 'sats|satoshi|satoshis'],
  ['PCT', 'weights|percentages|weightings|allocations'],
  ['CLASS', 'class|classes|asset class|asset classes|group|groups|category|categories|bucket|buckets'],
  ['WITHCASH', 'incl cash|including cash|including my cash|counting cash|cash included'],
  ['TOWARD', 'bring|bringing|raise|raising|shrink|shrinking'],
  ['NEED', 'what would it take|what does it take|what will it take'],
  ['THROUGH', 'including my index funds|counting my index funds|once you look through|if you look through|when you look through'],
  ['FEES', 'charge|charges'],
  ['OFF', 'unbalanced|imbalanced|out of line|lopsided'],
  ['COMMON', 'similar|the same|same|in common|share the same|same stocks|same companies'],
  ['FILL', 'according to|stuff'],
  ['CASH', 'bp'],
  ['INVESTED', 'deployed|capital deployed|capital is deployed|put to work'],
  ['HOLDINGS', 'position size|position sizes'],
  ['WORTH', 'size of'],
  ['TOTAL', 'put together'],
  ['PORTFOLIO', 'port|folio|acct|whole port|entire port'],
  ['CHEAP', 'cheapest|cheaper|least expensive|less expensive'],
  ['EXPENSIVE', 'most expensive|priciest|more expensive|costliest'],
  ['AVG', 'blended|weighted average'],
  ['EARNINGS', 'results|announce|announces|announcing|announce earnings|announces earnings|announce results|publish results|publishes results|earnings calendar|earnings season'],
  ['WHEN', 'days until|days till|how many days until|how many days till|how long till|weeks until'],
  ['WASH', 'wash sale violation|wash sale violations|triggered a wash sale|triggered any wash sales|trigger a wash sale'],
  ['HARVEST', 'tax loss harvest candidates|tax loss harvesting candidates|harvesting candidates'],
  ['GAIN', 'pl|p & l'],
  ['SHARES', 'qty|quantity|quantities'],
  ['NASDAQ', 'nasdaq|the nasdaq|nasdaq 100|the nasdaq 100|nasdaq-100|nasdaq index'],
  ['MULT', 'how many x|what x|what multiple|multiple|multiple on cost|how many times my money|how many times my cost|how many x my cost|how many x my money'],
  ['WAY', 'how close|percent of the way to|percentage of the way to|percent of the way|% of the way to|how close to|of the way to|of the way|halfway to|halfway|half way to|half way|how far along'],
  ['THROUGH', 'including through|including what is in|including the ones in|including inside|even through|including in'],
  ['FALL', 'tanking|crashing|bleeding|cratering|getting crushed|getting killed|getting hammered|getting destroyed|getting smoked|nosediving'],
  ['RISE', 'mooning|ripping|pumping|flying|soaring|popping off|taking off'],
  ['SINCEBUY', 'since i purchased|since i purchased it|since i purchased them|since i picked it up|since i picked them up|since i got it|since i got them|since i got in|since getting it|since getting in|since buying it|since purchasing|since purchasing it|since i\'ve owned it|since i\'ve had it|since i own it|since owning it'],
  ['RISE', 'climb'],
  ['DRAWDOWN', 'current drawdown|the current drawdown|drawdown|drawdowns|draw down|draw downs|peak to trough|peak-to-trough|peak to trough drop|peak to trough loss|drop from a high|drop from a peak|fall from a high|fall from a peak'],
  ['FALL', 'fallen'],
  ['PEAK', 'new high|a new high|new highs|at all time high|at all time highs|at all-time high|a record|record highs|new record|a new record'],
  ['STREAK', 'current streak|consecutively'],
  ['WITHDRAW', 'take anything out|took anything out|taken anything out|take something out|pull anything out|pulled anything out|take out anything|taken out anything|anything out'],
  ['INOUT', 'money in and out|money in and money out|money in vs money out|money in versus money out|money in minus money out|in vs out|in versus out|cash in and out|in and out|ins and outs|cash flow|cash flows|cashflow'],
  ['MISS', 'miss|missed|skip|skipped'],
  ['TRACK', 'balance history|value history|price history|account balance history|account value history|portfolio history|portfolio value history|historical prices|historical price|historical value|historical balance'],
  ['REACHES', 'how far back'],
  ['OFTEN', 'most often|most times|the most times|most frequently|most traded|most bought|most sold'],
  ['GAIN', 'green|in the black'],
  ['AVG', 'typical|typically'],
  ['ASOF', 'data freshness'],
  ['BYQUARTER', 'by quarter|by the quarter|quarter by quarter|by qtr|for each quarter|in each quarter|quarterly breakdown|quarterly totals|broken down by quarter|split by quarter|grouped by quarter|by quarters'],
  ['RULE', 'rule|withdrawal rate|safe withdrawal rate'],
];

/**
 * Things a question can ask for that the pages never show, and what to ask
 * instead: phrases -> the reason. The reason wins over any unknown word.
 */
export const NOT_HERE = [
  ['irr|xirr|cagr|mwr|mwrr|twr|twrr|money-weighted|money weighted|time-weighted|time weighted|internal rate of return', 'I don’t work out yearly rates of return like IRR or CAGR. Ask for your total return, or your return over a period.'],
  ['npv|net present value', 'I don’t work out present values. Ask what your account or a holding is worth now.'],
  ['euro|euros|eur|gbp|cad|aud|inr|jpy|mxn|pesos|rupees|yen|swiss francs|british pounds', 'I only have dollar amounts, and no exchange rates. Ask for it in dollars.'],
  ['ira|iras|roth|roth ira|traditional ira|hsa|brokerage account|joint account', 'I only see the account on your Robinhood home page, and not which kind it is. Ask about that one without naming the kind.'],
  ['rsu|rsus|espp|esop|vested|vesting|unvested', 'I can’t tell which shares came from your employer. I can tell you what a holding is worth, or what share of your portfolio it is.'],
  ['american companies|foreign companies|foreign stocks|international stocks|international companies|emerging markets|developed markets|by country|which country|which countries', 'Robinhood’s pages don’t say which country a holding is from, so I can’t add that up. I can compare your ETFs, stocks and crypto.'],
  ['bonds|bond funds|bond fund|bond etf|bond etfs|fixed income|treasuries', 'I can’t tell bond funds from stock funds. Name the fund, and I’ll tell you what you have in it.'],
  ['large cap|large caps|mid cap|mid caps|small cap|small caps|growth stocks|value stocks|blue chip|blue chips|penny stocks|meme stocks', 'Robinhood’s pages don’t say what size or style a holding is, so I can’t add that up. I can compare your ETFs, stocks and crypto.'],
  ['gold|silver|commodities', 'I can’t tell which funds hold gold or other commodities. Name the fund, and I’ll tell you what you have in it.'],
  ['options|call options|put options|covered call|covered calls|option contracts', 'I can’t read options, only stocks, ETFs, crypto and cash.'],
  ['rmd|rmds|required minimum distribution', 'I can’t work out required withdrawals: they depend on your age and last year’s balance. I can work out a percent of your account.'],
  ['overvalued|undervalued|fair value|intrinsic value', 'I can’t say what a price should be. I can tell you the price now, and how it compares with what you paid.'],
];

/** Names and nicknames -> tickers (the first one held wins). */
export const NAMES = {
  AAPL: 'apple|apple computer|apple inc|apple stock|appl|aple', MSFT: 'microsoft|msoft|micro soft', NVDA: 'nvidia|n vidia|nvida|nvdia|nividia|invidia', 'GOOGL GOOG': 'google|alphabet',
  AMZN: 'amazon', 'META FB': 'meta|facebook|face book|meta platforms', TSLA: 'tesla|telsa|tesle|teslas|tsla stock', AVGO: 'broadcom', 'BRK.B BRK.A': 'berkshire|berkshire hathaway|brk',
  JPM: 'jpmorgan|jp morgan|jpmorgan chase|chase', V: 'visa', MA: 'mastercard', UNH: 'unitedhealth|united health|unitedhealthcare', LLY: 'eli lilly|lilly',
  JNJ: 'johnson & johnson|johnson and johnson|j&j', PG: 'procter & gamble|procter and gamble|p&g', XOM: 'exxon|exxon mobil|exxonmobil', CVX: 'chevron',
  WMT: 'walmart|wal mart|wal-mart', COST: 'costco', HD: 'home depot|the home depot', KO: 'coke|coca cola|coca-cola|cocacola|cola', PEP: 'pepsi|pepsico', MCD: 'mcdonalds|mcdonald\'s|mcdonald',
  SBUX: 'starbucks|star bucks', DIS: 'disney|walt disney|disney stock', NFLX: 'netflix|net flix', AMD: 'advanced micro devices', INTC: 'intel', MU: 'micron', QCOM: 'qualcomm', CSCO: 'cisco',
  ORCL: 'oracle', CRM: 'salesforce', ADBE: 'adobe', IBM: 'ibm', PLTR: 'palantir|palantir technologies|palentir|palantier', SNOW: 'snowflake', UBER: 'uber', LYFT: 'lyft', ABNB: 'airbnb', SHOP: 'shopify',
  'XYZ SQ': 'block inc', PYPL: 'paypal|pay pal', COIN: 'coinbase', HOOD: 'robinhood stock|robinhood shares|hood', SOFI: 'sofi', RIVN: 'rivian', LCID: 'lucid', F: 'ford|ford motor', GM: 'general motors',
  BA: 'boeing', GE: 'general electric|ge aerospace', CAT: 'caterpillar', DE: 'deere|john deere', UPS: 'united parcel', FDX: 'fedex', NKE: 'nike', LULU: 'lululemon', TGT: 'target corp|target stock|target corporation',
  LOW: 'lowes|lowe\'s', T: 'at&t|att', VZ: 'verizon', TMUS: 't-mobile|tmobile|t mobile', BAC: 'bank of america|bofa', WFC: 'wells fargo', C: 'citi|citigroup|citibank', GS: 'goldman|goldman sachs',
  MS: 'morgan stanley', AXP: 'american express|amex', PFE: 'pfizer', MRNA: 'moderna', MRK: 'merck', ABBV: 'abbvie', BMY: 'bristol myers|bristol myers squibb', CVS: 'cvs', AMGN: 'amgen', GILD: 'gilead',
  O: 'realty income|realty', MO: 'altria', PM: 'philip morris', KHC: 'kraft heinz|kraft', GIS: 'general mills', SO: 'southern company', DUK: 'duke energy', NEE: 'nextera|nextera energy',
  GME: 'gamestop|game stop', AMC: 'amc', BB: 'blackberry', NOK: 'nokia', SPOT: 'spotify', RBLX: 'roblox', U: 'unity', SNAP: 'snapchat', PINS: 'pinterest', ROKU: 'roku', DKNG: 'draftkings|draft kings',
  TSM: 'tsmc|taiwan semi|taiwan semiconductor', ASML: 'asml', ARM: 'arm holdings', SMCI: 'super micro|supermicro', DELL: 'dell', HPQ: 'hp inc', NIO: 'nio', BABA: 'alibaba', JD: 'jd.com', 'NVO': 'novo nordisk|novo',
  CCL: 'carnival', DAL: 'delta airlines|delta air lines', AAL: 'american airlines', UAL: 'united airlines', LUV: 'southwest airlines', MSTR: 'microstrategy', IONQ: 'ionq', RKLB: 'rocket lab', ASTS: 'ast spacemobile',
  BCH: 'bitcoin cash', ETC: 'ethereum classic', 'IBIT FBTC GBTC BITB ARKB': 'bitcoin etf|bitcoin etfs|bitcoin fund', 'ETHA FETH ETHE': 'ethereum etf|ether etf|ethereum fund', 'GLD IAU GLDM': 'gold etf|gold fund',
  BTC: 'bitcoin|bitcoins|bit coin', ETH: 'ethereum|ether|etherium', SOL: 'solana', DOGE: 'dogecoin|doge coin', LTC: 'litecoin', ADA: 'cardano', XRP: 'ripple', SHIB: 'shiba inu|shiba|shib', AVAX: 'avalanche', LINK: 'chainlink',
  'VOO SPY IVV SPLG SPYM': 's&p 500 etf|s&p 500 fund|s&p fund|s&p etf|s&p 500 index fund|sp500 etf|sp500 fund|s&p index fund|vanguard s&p 500|vanguard s&p|vanguard 500|s&p 500 etfs',
  'VTI ITOT SCHB': 'total market fund|total market etf|total stock market|total stock market etf|vanguard total market|total market',
  'QQQM QQQ': 'nasdaq fund|nasdaq etf|nasdaq 100 fund|nasdaq 100 etf|nasdaq-100 fund|qqqs',
  SCHD: 'schwab dividend|schwab dividend etf|schwab us dividend', JEPI: 'jepi', VXUS: 'vanguard international', BND: 'vanguard bond',
};

/** Tickers that are also everyday words: only read as tickers in capitals or with a $. */
export const WORDY_TICKERS = new Set(('A ALL AN ANY ARE AS AT BE BIG BY C CAN CAR CASH COST D DAY DO E EAT EOD F FOR FAST FUN FUND GAIN GO GOLD GOOD GROW HAS HE HOLD HOPE HOUR I IF IN IT ' +
  'J K KEY L LIFE LOVE LOW M MA MAIN MAN ME MO MS MY NEXT NICE NOW O OK ON ONE OPEN OR OUT PAY PER PLAY R REAL ROCK RUN S SAFE SAVE SEE SHOP SO SPOT T TAX TELL TIP TOP TRUE TWO U UP US V VERY W WELL WE WORK X Y Z ' +
  'LINK SNAP COIN HOOD ARM UNIT DOW NET AI AM PM TV DE GE HD CAT UPS HAVE ELSE SUM OF THE TO BUY SELL LOT SNOW PINS DASH BILL BOX PATH ROOT RUN PLUG TEAM ZIP ICE OPEN WISH MOS FIVE CAKE WING BOOT EYE SKY SUN MAR MAY MON SEP DEC').split(' '));

/** Capitals that are never tickers here. */
export const NOT_TICKERS = new Set(('FV PV ETF ETFS IRA ROTH USD EUR GBP PE EPS CEO CFO IPO ATH YTD MTD QTD YOY QOQ ROI PNL PL DCA ESG FDIC SEC SIPC TLDR LLC INC NYSE NASDAQ RH APY APR FAQ IRS ASAP LOL OMG WTF IDK FYI TY PLS DRIP REIT REITS BTW IMO ER API USA US UK EU ' +
  'HSA SEP RSU RSUS ESPP ESOP ISA TFSA RRSP FSA HYSA CD CDS HELOC CPI GDP FED FOMC AGI RMD RMDS AUM NAV EBITDA EV DCF TTM YTM LTCG STCG PDF CSV OTC ITM OTM DTE SPAC ADR HODL FOMO YOLO TA DD WSB RN TBH IDC MACD RSI SMA EMA MOM MAX MIN AVG PCT TOT QTY ID CC BRB THX AKA VS ' +
  'IRR XIRR CAGR MWR MWRR TWR TWRR NPV FV PV HHI RMD EOY EOM EOW EOQ BOY YE FY LT ST NW SWR TLH SD STD ROE ROA ROC FCF PEG BPS AH ET EST PST CST UTC WK MO YR YRS DIV DIVS QTR VIX DJIA CAD AUD INR JPY MXN CDP FX NA TBD ' +
  'JAN FEB MAR APR MAY JUN JUL AUG SEP SEPT OCT NOV DEC MON TUE WED THU FRI SAT SUN').split(' '));

/** Common misspellings too short, or too far off, for the general rule. None is a real word used any other way in a money question. */
export const TYPOS = {
  the: 'teh hte', what: 'waht whta wat hwat wht', how: 'hwo hw', much: 'mcuh muhc mutch', have: 'ahve hvae hav hv', my: 'ym', does: 'deos dos', this: 'tihs thsi', with: 'wiht',
  which: 'wich whcih', worth: 'wroth woth wirth', stock: 'stcok sotck stok', stocks: 'stcoks stoks', share: 'sahre', shares: 'sahres shars', cash: 'cahs csah', gain: 'gian', gains: 'gians',
  lose: 'loose', lost: 'lsot', losing: 'loosing', today: 'todya tdoay tody', last: 'lsat lst', year: 'yaer', month: 'mnth', week: 'wek', sold: 'slod', sell: 'slel', price: 'pirce prise', prices: 'pirces',
  buy: 'byu', bought: 'bougth bougt buyed', paid: 'payed piad', total: 'totla', apple: 'appel', bitcoin: 'bitcion bitconi btcoin', crypto: 'cyrpto cypto', etfs: 'eft efts', dividend: 'devidend divedend divident',
  dividends: 'devidends divedends dividents', received: 'recieved recived', receive: 'recieve', percent: 'precent', really: 'realy', tesla: 'telsa',
  many: 'mny mnay', money: 'mney moeny monye mony', afford: 'aford affrod afrod', looking: 'lokoing lookng lookin', doing: 'doign diong', when: 'wehn whne', own: 'onw', show: 'shwo sohw', since: 'sicne snice', account: 'acount accuont acconut accont', did: 'ddi',
  profit: 'proffit porfit', because: 'becuase becasue', compare: 'comapre', value: 'valeu vlaue', biggest: 'bigest biggist', smallest: 'smalest', right: 'rite',
};

/**
 * The words worth fixing when misspelled, besides company names: money words and
 * dates. Everything else stays unknown when misspelled, so that a real word is
 * never read as a different one.
 */
export const FIXABLE = new Set((
  'dividend dividends portfolio account accounts holding holdings position positions percent percentage share shares stock stocks price prices value balance worth crypto cryptocurrency ' +
  'average returns return profit profits losses invested investment investments allocation target targets earnings interest deposit deposits deposited withdraw withdrawal withdrawals withdrew yield yields ' +
  'biggest largest smallest highest lowest worst total bought selling purchase purchased transactions transaction trades received receive collected expected upcoming unrealized lending ' +
  'difference together combined altogether performance performed performing performer performers diversified concentrated concentration rebalance harvest benchmark outperform outperformed breakdown individual ' +
  'company companies market exposure indirectly directly currently robinhood overall everything uninvested available contributions contributed ' +
  'january february march april august september october november december monday tuesday wednesday thursday friday saturday sunday today yesterday tomorrow month months quarter quarterly monthly annual annually ' +
  'current balance since because double triple halved dropped recently latest previous'
).split(' '));

/**
 * Real words the spelling fixer would otherwise turn into one of ours: every such
 * word among the 60,000 most common in English, found by scripts/ask-spelling.mjs.
 * Run it again after adding to FIXABLE or NAMES.
 */
const LOOKALIKES = (
  'currant goggle mont intl int\'l carnaval preformed different either match modern leading reality mouth prime stick prince shape connected stuck loves prize chose shame pride shock transition boring landing ' +
  'translation precious shake shore earning correctly boxing invented shade sticks combine companion valve deer hardest contributing concentrate scare stack cease marc ' +
  'socks prizes shades spelling shapes portions sharks corrected lily shane traders amen collector stare traces marsh vague shave companions positioned warnings shores ' +
  'contributor mouths translations ample adore macdonald princes shale swelling contributors drafting scares shakes currents deported earrings esther goodman vale sock ' +
  'collects transitions smelling lowe concentrating shocks halted allegation moth stacks sealing shia tulsa shire lows petitions inverted papal deceived positives ' +
  'infested lowers shiva stares nadia latent mach snare merch moths shelling tessa purchasers bowing lobes booing ingested crypt sine percentile tonal spock unify ' +
  'doable shards spares pricks withdraws perforated chas positional avoidable frida allocating complies deference macron valle abbie trifle avril primes transactional ' +
  'prides stork decently lewes uninvited parentage pryce cinco lolly merc chaste quartered collated shaves sundry sheba boing bough lurid tripe transduction noida ' +
  'snares chae lopes chaise nida perfumed positron bitchin sharps chaining collette smock blackbeard dripped lally modena shae shames toddy shales lilley montes ' +
  'dividers boning storks testa annul compasses dere soares snelling cusco lawes looses luci shires agen inte outperforms beatdown shure moldings singe chafe compagnie'
);
/** Short everyday words that aren't tickers when someone writes them in capitals ("how much in ONLY stocks"). */
const SHORT_WORDS = (
  'that this was his like were had their her time would she new some also only after him think could back these want said way much where even need year years too going ' +
  'still take many those world great while such home long use same used both come part state three find help old since game give house place again end found must show ' +
  'feel sure ever keep might free left city name night until few let set group women care start times week case today live point read told yet bad four hard once music ' +
  'power seen stop water based call head men small took white came far job side try went yes later line party says using area black law makes war face kind maybe story ' +
  'games means able book early local oh post video young ago talk court fact given guys hand level mind often body death food guy hours south known large room win wrong ' +
  'along girl air bit needs yeah class close comes idea looks past happy human wait woman ask data late north saw watch light short stay taken age deal third turn among ' +
  'form heart act asked child fire major media phone art easy near plan quite six west works final front kids ready son bring heard meet type baby march song study word ' +
  'clear gave gets month self words board cut dr field road seems town wants fight fine force hear issue re shows space term wife date goes land miss sex shot site co ' +
  'eyes june club died film knew lead won april dead sense star test view weeks break event sorry takes boy girls guess july king learn alone bank east hands hot movie ' +
  'park press role sent tried areas books cool sound lives rate round stand stuff blue david'
);
export const REAL_WORDS = new Set(`${LOOKALIKES} ${SHORT_WORDS}`.split(' '));
