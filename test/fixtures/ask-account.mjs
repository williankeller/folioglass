// A made-up account for Ask's calculator: 12 holdings, 40 days of saved
// snapshots, a Returns & income read and a History page. Nothing here is real.
// Everything is relative to `now`, so dates like "last month" always work.

const DAY = 86400e3;
const r2 = (x) => Math.round(x * 100) / 100;

// symbol, kind, shares, price now, change today %, average cost, company, yield %, dividend per payment, months it pays, earnings in N days
const HOLDINGS = [
  ['VOO', 'etf', 24, 612.4, -0.62, 455.1, 'Vanguard S&P 500 ETF', 1.12, 41.28, 3, null],
  ['NVDA', 'stock', 52, 186.5, -2.35, 71.24, 'NVIDIA', 0.02, 0.52, 3, 61],
  ['AAPL', 'stock', 28, 271.3, 0.84, 182.6, 'Apple', 0.38, 7.28, 3, 37],
  ['MSFT', 'stock', 11, 484.2, -0.45, 402.75, 'Microsoft', 0.75, 10.01, 3, 34],
  ['QQQM', 'etf', 18, 252.6, -1.1, 214.3, 'Invesco NASDAQ 100 ETF', 0.51, 5.94, 3, null],
  ['BTC', 'crypto', 0.042, 88250, -1.84, 61400, 'Bitcoin', null, 0, 0, null],
  ['KO', 'stock', 45, 70.15, 0.31, 58.9, 'Coca-Cola', 2.91, 22.95, 3, 48],
  ['SCHD', 'etf', 110, 27.45, 0.18, 25.88, 'Schwab US Dividend Equity ETF', 3.78, 28.6, 3, null],
  ['TSLA', 'stock', 5, 481.2, 1.92, 312.4, 'Tesla', null, 0, 0, 33],
  ['O', 'stock', 30, 57.3, -0.21, 61.85, 'Realty Income', 5.64, 8.1, 1, 55],
  ['DIS', 'stock', 9, 111.8, -0.74, 148.2, 'Walt Disney', 1.34, 6.75, 6, 41],
  ['PLTR', 'stock', 4, 188.6, 3.4, 24.15, 'Palantir', null, 0, 0, 39],
];
// Ex-dividend and pay dates Robinhood's page shows, in days ago (negative: still to come). KO's payment is the pending one.
const EX = { KO: [18, -7], MSFT: [27, 6], O: [-15, -30], VOO: [-5, -9], NVDA: [13, -10], DIS: [-1, -30] };
const CASH = 1318.55;

/** Deterministic noise in [-1, 1). */
const noise = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };

export function makeAccount(now = Date.now()) {
  const d0 = new Date(now);
  const at = (daysAgo, h = 0) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - daysAgo, h).getTime();
  const positions = HOLDINGS.map(([symbol, kind, quantity, price, changePct]) => ({ symbol, kind, quantity, price, changePct, value: quantity * price }));
  const invested = positions.reduce((n, p) => n + p.value, 0);
  const accountValue = r2(invested + CASH);
  const todayAmount = r2(positions.reduce((n, p) => n + (p.value - p.value / (1 + p.changePct / 100)), 0));
  const snap = {
    readAt: now, accountValue, today: { amount: todayAmount, pct: r2((todayAmount / (accountValue - todayAmount)) * 100) },
    buyingPower: CASH, coverage: 1, positions, url: 'https://robinhood.com/?classic=1',
  };

  // Trades inside the 40 days, newest first: [days ago, symbol, side, shares, price]
  const recent = [[6, 'NVDA', 'buy', 4, 178.4], [12, 'SCHD', 'buy', 10, 27.1], [19, 'DIS', 'sell', 3, 109.25], [27, 'VOO', 'buy', 1, 598.75], [33, 'AAPL', 'buy', 2, 264.2]];
  const older = [[58, 'TSLA', 'sell', 2, 442.1], [75, 'KO', 'buy', 5, 68.8], [102, 'NVDA', 'buy', 6, 171.9], [140, 'QQQM', 'buy', 4, 229.35], [171, 'O', 'buy', 10, 56.4], [215, 'MSFT', 'buy', 2, 455.6], [260, 'VOO', 'buy', 3, 512.2], [310, 'BTC', 'buy', 0.012, 71200]];
  const deposits = [[8, 750], [36, 500], [66, 500], [97, 1000], [128, 500], [188, 1500], [250, 2000], [330, 1000]];
  const name = Object.fromEntries(HOLDINGS.map((h) => [h[0], h[6]]));

  const activity = [];
  for (const [ago, symbol, kind, shares, price] of [...recent, ...older]) {
    activity.push({ kind, symbol, name: name[symbol], date: at(ago), amount: r2(shares * price), shares, price, status: 'done' });
  }
  for (const [ago, amount] of deposits) activity.push({ kind: 'deposit', symbol: null, name: null, date: at(ago), amount, shares: null, price: null, status: 'done' });
  activity.push({ kind: 'withdrawal', symbol: null, name: null, date: at(152), amount: 300, shares: null, price: null, status: 'done' });
  for (const ago of [24, 54, 85, 116]) activity.push({ kind: 'interest', symbol: null, name: null, date: at(ago), amount: r2(3.1 + noise(ago, 3)), shares: null, price: null, status: 'done' });
  for (const ago of [22, 53]) activity.push({ kind: 'lending', symbol: 'PLTR', name: 'Palantir', date: at(ago), amount: 0.07, shares: null, price: null, status: 'done' });

  const dividends = {};
  HOLDINGS.forEach(([symbol, , , , , , company, , amount, every], i) => {
    dividends[symbol] = [];
    if (!amount) return;
    for (let k = 0; k < (every === 1 ? 13 : 5); k++) {
      const ago = 9 + i * 5 + Math.round(k * every * 30.4);
      if (ago > 400) break;
      const it = { date: at(ago), amount: r2(amount * (1 - k * 0.015)), status: 'done', name: company };
      dividends[symbol].push(it);
      activity.push({ kind: 'dividend', symbol, name: company, date: it.date, amount: it.amount, shares: null, price: null, status: 'done' });
    }
  });
  const pending = [{ name: 'Coca-Cola', amount: 22.95, date: at(-7) }];
  activity.push({ kind: 'dividend', symbol: 'KO', name: 'Coca-Cola', date: at(-7), amount: 22.95, shares: null, price: null, status: 'Pending' });
  activity.sort((a, b) => b.date - a.date);

  // 40 days of snapshots, one a day at 4 pm, prices drifting to today's.
  const records = [];
  for (let ago = 40; ago >= 1; ago--) {
    const t = at(ago, 16);
    let cash = CASH;
    for (const [dAgo, amount] of deposits) if (dAgo < ago) cash -= amount;
    for (const a of activity) if (a.status === 'done' && ['dividend', 'interest', 'lending'].includes(a.kind) && a.date > t) cash -= a.amount;
    const pos = HOLDINGS.map(([symbol, kind, q, price, chg], i) => {
      let quantity = q;
      for (const [dAgo, s, side, n] of recent) if (s === symbol && dAgo < ago) quantity += side === 'buy' ? -n : n;
      const prev = price / (1 + chg / 100);
      const p = ago === 1 ? prev : prev * (1 - (ago - 1) * 0.0011 * (1 + noise(i, 1)) + 0.018 * noise(ago, i));
      return { symbol, kind, quantity, price: r2(p), changePct: r2(1.4 * noise(ago, i + 40)) };
    });
    for (const [dAgo, , side, n, price] of recent) if (dAgo < ago) cash += side === 'buy' ? n * price : -n * price;
    cash = r2(Math.max(0, cash));
    const v = pos.reduce((n, p) => n + p.quantity * p.price, 0) + cash;
    records.push({ readAt: t, accountValue: r2(v), today: null, cash, coverage: 1, positions: pos });
  }
  records.push({ readAt: now, accountValue, today: snap.today, cash: CASH, coverage: 1, positions: positions.map(({ value, ...p }) => p) });

  const holdings = Object.fromEntries(HOLDINGS.map(([symbol, , shares, price, chg, averageCost, , dividendYield, , , earn]) => {
    const marketValue = r2(shares * price);
    const gain = r2(marketValue - averageCost * shares);
    const day = marketValue - marketValue / (1 + chg / 100);
    return [symbol, {
      position: { marketValue, shares, averageCost, totalReturn: { amount: gain, pct: r2((gain / (averageCost * shares)) * 100) }, todayReturn: { amount: r2(day), pct: chg } },
      earnings: earn ? { date: at(-earn), timing: 'After-Hours' } : null,
      incomeThisYear: r2(dividends[symbol].filter((d) => d.date >= new Date(d0.getFullYear(), 0, 1).getTime()).reduce((n, d) => n + d.amount, 0)),
      dividends: dividends[symbol], exDate: EX[symbol] ? at(EX[symbol][0]) : null, payDate: EX[symbol] ? at(EX[symbol][1]) : null, dividendYield, averageCost, shares, name: name[symbol],
    }];
  }));
  const done = (k, from) => r2(activity.filter((a) => a.kind === k && a.status === 'done' && a.date >= from).reduce((n, a) => n + a.amount, 0));
  const ys = new Date(d0.getFullYear(), 0, 1).getTime();
  const ms = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime();
  const details = {
    readAt: now, holdings, warnings: [],
    income: { dividendsThisMonth: done('dividend', ms), dividendsThisYear: done('dividend', ys), lendingThisYear: done('lending', ys), interestThisYear: done('interest', ys), pending, coversSince: Math.min(...activity.map((a) => a.date)) },
    activity,
  };
  return { now, snap, records, details, targets: { ETFs: 50, Stocks: 40, Crypto: 5, Cash: 5 } };
}
