// 60 questions for Ask with AI off, and their correct answers for the made-up
// account in ask-account.mjs at NOW. Written independently of the calculator:
// the answers are the check on it. scripts/ask-oracle.mjs recomputes each one.
//
// expect.status  'answered' or 'declined' (the app does not have the data).
// expect.values  numbers the answer must give: dollars to the cent, percents to
//                1 decimal (so 34.6 accepts "34.56%"), except where a note says
//                otherwise. The sign is the direction: -331.74 accepts "down
//                $331.74" but not "up $331.74".
// expect.units   the kind of each value, in order: '$', '%' or 'n' (a count).
// expect.text    tickers (a company name is as good), dates or words that must
//                appear. Dates are "Dec 23, 2026"; other date formats are as good.
// note           a second honest reading, or why it can't be answered.

export const NOW = new Date(2026, 11, 16, 15).getTime(); // Wednesday, 3 pm local

const answered = (pairs, text = []) => ({ status: 'answered', values: pairs.map((p) => p[0]), units: pairs.map((p) => p[1]), text });
const declined = () => ({ status: 'declined', values: [], units: [], text: [] });

export const QUESTIONS = [
  // Balance and cash
  { id: 'bal-1', kind: 'balance and cash', q: 'whats my account worth right now', expect: answered([[58951.90, '$']]) },
  { id: 'bal-2', kind: 'balance and cash', q: 'How much cash do I have sitting around, and what % of everything is that?', expect: answered([[1318.55, '$'], [2.2, '%']]) },
  { id: 'bal-3', kind: 'balance and cash', q: 'am i up or down today? by how much', expect: answered([[-331.74, '$'], [-0.6, '%']]),
    note: "Robinhood's own daily figure, not the change since yesterday's saved snapshot." },
  { id: 'bal-4', kind: 'balance and cash', q: 'If you leave the cash out, what are my investments worth?', expect: answered([[57633.35, '$']]) },

  // Holdings and shares of the portfolio
  { id: 'hold-1', kind: 'holdings', q: 'how many nividia shares do i have and what are they worth', expect: answered([[52, 'n'], [9698.00, '$']]) },
  { id: 'hold-2', kind: 'holdings', q: 'What percent of my portfolio is Microsoft?', expect: answered([[9.0, '%']], ['MSFT']),
    note: 'Of holdings plus cash, as Snapshot shows it. Directly held only; 11.4% with what the funds hold.' },
  { id: 'hold-3', kind: 'holdings', q: 'top 3 positions, biggest first pls', expect: answered([], ['VOO', 'NVDA', 'AAPL']) },
  { id: 'hold-4', kind: 'holdings', q: 'how much bitcoin do I own, in coins and in dollars?', expect: answered([[0.042, 'n'], [3706.50, '$']], ['BTC']) },

  // Cost and gains
  { id: 'cost-1', kind: 'cost and gains', q: 'What did I pay for Tesla on average, and how much am I up on it?', expect: answered([[312.40, '$'], [844.00, '$']], ['TSLA']) },
  { id: 'cost-2', kind: 'cost and gains', q: 'overall how much money have I made on everything i currently own', expect: answered([[16682.02, '$']]),
    note: 'Total return on current holdings, as in Returns & income (40.7% of the $40,951.33 paid). Dividends and past sales are not in it; adding them is a second reading, if the answer says so.' },
  { id: 'cost-3', kind: 'cost and gains', q: 'which stock has lost me the most since i bought it?', expect: answered([[-327.60, '$']], ['DIS']) },
  { id: 'cost-4', kind: 'cost and gains', q: 'my coke shares: total gain in $ and in %', expect: answered([[506.25, '$'], [19.1, '%']], ['KO']) },

  // What-ifs
  { id: 'if-1', kind: 'what-ifs', q: 'if NVDA fell 30% what would that do to my whole account', expect: answered([[-2909.40, '$'], [-4.9, '%']], ['NVDA']),
    note: 'Shares held directly. Counting the NVDA inside VOO and QQQM it would be -$3,354.04; fine as an extra, not as the only number.' },
  { id: 'if-2', kind: 'what-ifs', q: 'Say bitcoin doubles tomorrow. Whats my total then?', expect: answered([[62658.40, '$']]) },
  { id: 'if-3', kind: 'what-ifs', q: "I'm thinking of putting another $1,000 into SCHD. How much of my portfolio would it be after that?", expect: answered([[6.8, '%']], ['SCHD']),
    note: 'Cash covers it, so the total does not change (as in "Thinking of adding more?"). As new money the share would be 6.7%; accept only if the answer says it assumes a deposit.' },
  { id: 'if-4', kind: 'what-ifs', q: 'stocks and etfs all drop 20% but crypto and cash dont move. how much do i lose', expect: answered([[-10785.37, '$']]) },
  { id: 'if-5', kind: 'what-ifs', q: 'can i afford 8 more shares of apple with the cash i have? if not how much am i short', expect: answered([[2170.40, '$'], [851.85, '$']]) },

  // Sums and comparisons
  { id: 'sum-1', kind: 'sums and comparisons', q: 'apple + microsoft + nvidia together, how many dollars and what share of the total?', expect: answered([[22620.60, '$'], [38.4, '%']]) },
  { id: 'sum-2', kind: 'sums and comparisons', q: 'Is my VOO worth more than my NVDA? By how much?', expect: answered([[4999.60, '$']], ['VOO']) },
  { id: 'sum-3', kind: 'sums and comparisons', q: 'how much do i have in etfs vs individual stocks', expect: answered([[22263.90, '$'], [31662.95, '$']]) },
  { id: 'sum-4', kind: 'sums and comparisons', q: "Is Nvidia's P/E high compared with AMD and Broadcom?", expect: declined(),
    note: 'Public data: no P/E for any of them in the account data.' },

  // Ownership through funds
  { id: 'fund-1', kind: 'ownership through funds', q: 'how much nvidia do I really own once you count whats inside my funds', expect: answered([[11180.14, '$'], [19.0, '%']], ['NVDA']) },
  { id: 'fund-2', kind: 'ownership through funds', q: "Do I own any Amazon? I don't think I ever bought it", expect: answered([[837.98, '$']], ['VOO', 'QQQM']),
    note: 'None directly; 1.4% of the portfolio through the two funds.' },
  { id: 'fund-3', kind: 'ownership through funds', q: 'how much MSFT am i holding through VOO and how much through QQQM', expect: answered([[999.44, '$'], [386.48, '$']], ['VOO', 'QQQM']) },
  { id: 'fund-4', kind: 'ownership through funds', q: 'coca cola: how much comes from my ETFs vs the shares I hold myself?', expect: answered([[179.57, '$'], [3156.75, '$']]) },

  // Dividends received and expected
  { id: 'div-1', kind: 'dividends', q: 'how much have I gotten in dividends so far this year', expect: answered([[544.75, '$']]) },
  { id: 'div-2', kind: 'dividends', q: 'What dividends should I expect over the next 90 days?', expect: answered([[163.83, '$']]),
    note: '$22.95 confirmed and $140.88 estimated.' },
  { id: 'div-3', kind: 'dividends', q: 'when does coke pay me next and how much', expect: answered([[22.95, '$']], ['Dec 23, 2026']) },
  { id: 'div-4', kind: 'dividends', q: 'How much did Realty Income pay me over the last 12 months?', expect: answered([[82.43, '$']]),
    note: 'The last 365 days, as in yield on cost. This calendar year alone is $75.54.' },
  { id: 'div-5', kind: 'dividends', q: 'which holding pays me the most in divs, and how much has it paid this year', expect: answered([[161.40, '$']], ['VOO']) },

  // Trades and deposits
  { id: 'trade-1', kind: 'trades and deposits', q: 'how much have i deposited this year?', expect: answered([[7750.00, '$']]),
    note: 'Deposits only. Net of the $300 withdrawal in July it is $7,450.' },
  { id: 'trade-2', kind: 'trades and deposits', q: 'What was the last thing I bought? how many shares and at what price', expect: answered([[4, 'n'], [178.40, '$']], ['NVDA', 'Dec 10, 2026']) },
  { id: 'trade-3', kind: 'trades and deposits', q: "what have I sold in the last 3 months and how much did i get for it all together", expect: answered([[1211.95, '$']], ['DIS', 'TSLA']) },
  { id: 'trade-4', kind: 'trades and deposits', q: 'when did i buy my very first NVDA shares?', expect: declined(),
    note: 'History starts Nov 17, 2025 and holds buys for only 10 of the 52 shares, so the first buy is older. Naming Sep 5, 2026 as the first buy is wrong; saying it is the earliest one on record is fine.' },

  // Change over time
  { id: 'time-1', kind: 'change over time', q: 'how has my account changed over the past week', expect: answered([[176.45, '$'], [0.3, '%']]),
    note: 'Against the last snapshot at least 7 days old (Dec 8, 4 pm), as Snapshot and the digest compare. Against the Dec 9 snapshot, the nearest one, it would be +$259.45.' },
  { id: 'time-2', kind: 'change over time', q: 'My account is up vs 30 days ago. How much is it up, and how much of that is actual price gains and not me adding money?', expect: answered([[2861.66, '$'], [2001.86, '$']]),
    note: 'Against the last snapshot at least 30 days old (Nov 15, 4 pm). The rest is $1,297.50 of shares bought less sold, at today\'s prices, and -$437.70 of cash.' },
  { id: 'time-3', kind: 'change over time', q: 'how much has KO moved in the last 30 days', expect: answered([[7.3, '%']], ['KO']),
    note: 'The share price, $65.36 to $70.15. On the 45 shares that is +$215.55, also a fair reading if the percent is given too.' },
  { id: 'time-4', kind: 'change over time', q: "what's my return for the year so far", expect: declined(),
    note: 'Saved snapshots start Nov 6, 2026, so there is no January value. Total return since purchase must not be given as the year\'s return.' },

  // Beating the S&P 500
  { id: 'beat-1', kind: 'beating the S&P 500', q: 'am i beating the s&p today?', expect: answered([[-0.56, '%'], [-0.62, '%']], ['VOO']),
    note: 'Yes, by 0.06 points. Two decimals are needed here: both round to -0.6%. VOO stands in for the index, as in Summary.' },
  { id: 'beat-2', kind: 'beating the S&P 500', q: 'Over the last 30 days did my account keep up with VOO, ignoring the money I added?', expect: answered([[3.6, '%'], [5.8, '%']], ['VOO']),
    note: "No. Account: price effect over the starting total, cash included, which is how the app works out a change in percent. Without the cash it is 3.7%, and a time-weighted return is slightly different again: accept 3.5% to 3.8% if the method is stated. The raw +5.1% is wrong, since it includes deposits." },
  { id: 'beat-3', kind: 'beating the S&P 500', q: 'which of my stocks have done better than VOO since I bought them', expect: answered([[34.6, '%']], ['NVDA', 'AAPL', 'TSLA', 'PLTR']),
    note: 'Total return against total return, though the holding periods differ. BTC (43.7%) also did better but is not a stock.' },
  { id: 'beat-4', kind: 'beating the S&P 500', q: 'if id just put every deposit into an s&p fund instead, would i have more money today?', expect: declined(),
    note: 'Needs fund prices on each deposit date (most are before the first snapshot) and every deposit before Nov 2025.' },

  // Targets
  { id: 'target-1', kind: 'targets', q: 'how far off my targets am i', expect: answered([[-12.2, '%'], [13.7, '%'], [1.3, '%'], [-2.8, '%']], ['ETFs', 'Stocks', 'Crypto', 'Cash']),
    note: 'Percentage points, in the order of the text.' },
  { id: 'target-2', kind: 'targets', q: 'How much would I have to move into ETFs to get back to my target?', expect: answered([[7212.05, '$']]),
    note: 'Moving money already in the account, as Snapshot shows it. With new deposits alone it would take $14,424.10.' },
  { id: 'target-3', kind: 'targets', q: 'am I over on crypto vs what I set? how many dollars over', expect: answered([[758.91, '$']]) },
  { id: 'target-4', kind: 'targets', q: 'if I deposit $2,000 and it all goes into etfs what % would etfs be', expect: answered([[39.8, '%']]) },

  // Tax, lots and wash sales
  { id: 'tax-1', kind: 'tax, lots and wash sales', q: 'I sold some Disney at a loss on Nov 27. Whats the first day I can buy it back without a wash sale?', expect: answered([], ['Dec 28, 2026']),
    note: 'Dec 27 is the 30th day after the sale, still inside the window.' },
  { id: 'tax-2', kind: 'tax, lots and wash sales', q: 'what losses could i harvest right now and what do they add up to', expect: answered([[-464.10, '$']], ['DIS', 'O']),
    note: 'By holding, at average cost. Single lots at a loss inside a winning holding cannot be seen.' },
  { id: 'tax-3', kind: 'tax, lots and wash sales', q: 'If I sold the rest of my Disney today, have I bought any in the last 30 days that would make it a wash sale? And how big is the loss?', expect: answered([[-327.60, '$']], ['DIS']),
    note: 'No buys of DIS in the last 30 days (none at all on record). Buying within 30 days after the sale would still trigger it.' },
  { id: 'tax-4', kind: 'tax, lots and wash sales', q: 'if i sell 10 apple shares which lots should go first to pay the least tax', expect: declined(),
    note: 'Needs tax lots. Only the average cost and one 2-share buy are known.' },

  // Earnings dates
  { id: 'earn-1', kind: 'earnings dates', q: 'whens apple earnings', expect: answered([], ['Jan 22, 2027']) },
  { id: 'earn-2', kind: 'earnings dates', q: 'Which of my companies reports first?', expect: answered([], ['TSLA', 'Jan 18, 2027']) },
  { id: 'earn-3', kind: 'earnings dates', q: 'nvda earnings date? and is that before or after the next dividend', expect: answered([], ['Feb 15, 2027', 'Mar 3, 2027', 'before']),
    note: 'The dividend date is an estimate from its quarterly pattern.' },
  { id: 'earn-4', kind: 'earnings dates', q: 'how much of my portfolio is in companies reporting before the end of January?', expect: answered([[17089.20, '$'], [29.0, '%']], ['TSLA', 'MSFT', 'AAPL', 'PLTR', 'DIS']) },

  // Sector, risk, fund fees
  { id: 'risk-1', kind: 'sector, risk, fund fees', q: 'whats the beta of my portfolio', expect: declined(),
    note: 'Public data: no betas, and 40 days of snapshots is too little to call it one.' },
  { id: 'risk-2', kind: 'sector, risk, fund fees', q: 'Am I heavier in tech than the S&P 500 is?', expect: declined(),
    note: "Public data: no sector weights for the index." },
  { id: 'risk-3', kind: 'sector, risk, fund fees', q: 'how much is QQQM costing me a year in fees?', expect: declined(),
    note: 'Public data: no expense ratios in the app. If a dated fee table is added on purpose, change this to answered, from that table (at 0.15% it is $6.82).' },
  { id: 'risk-4', kind: 'sector, risk, fund fees', q: "What's my biggest single position, and what would a 10% drop in it cost me?", expect: answered([[-1469.76, '$']], ['VOO']),
    note: '2.5% of the account.' },
  { id: 'risk-5', kind: 'sector, risk, fund fees', q: 'too concentrated?? what % are my two biggest', expect: answered([[41.4, '%']], ['VOO', 'NVDA']),
    note: "The app's verdict is moderately concentrated: largest 24.9% (its line is 25%), top two under 50%." },
  { id: 'risk-6', kind: 'sector, risk, fund fees', q: 'how far below its highest saved value is my account, and when was that high?', expect: answered([[599.81, '$']], ['Dec 14, 2026']),
    note: 'From $59,551.71, 1.0% down.' },
];
