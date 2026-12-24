// The Returns & income read: every holding's Robinhood page, then the account's
// History page, as one record. Reading only; saving and showing it is up to the
// caller (views.js).

const parseYmd = (s) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const activityOf = (items) => (items ?? []).map((i) => ({ kind: i.kind, name: i.company, date: parseYmd(i.date), amount: i.amount, shares: i.shares, price: i.price, status: i.status }));

/** A holding_detail tool result -> what's kept for one holding. */
function holdingOf(sym, d) {
  const activity = activityOf(d.full_history).map((a) => ({ ...a, symbol: sym }));
  return {
    name: activity.find((a) => a.name)?.name ?? null, // as Robinhood writes it
    activity: activity.filter((a) => a.kind === 'buy' || a.kind === 'sell'),
    position: d.position && {
      marketValue: d.position.market_value, shares: d.position.shares, averageCost: d.position.average_cost,
      totalReturn: d.position.total_return, todayReturn: d.position.today_return,
    },
    earnings: d.next_earnings && { date: parseYmd(d.next_earnings.date), timing: d.next_earnings.timing },
    incomeThisYear: d.income_received?.this_year ?? 0,
    // For the dividend calendar and yield on cost.
    dividends: (d.dividend_history ?? []).map((x) => ({ date: parseYmd(x.date), amount: x.amount, status: x.status, name: x.company })),
    exDate: parseYmd(d.dividend_dates?.ex_dividend),
    payDate: parseYmd(d.dividend_dates?.pay),
    dividendYield: d.key_stats?.dividendYield ?? null,
    averageCost: d.position?.average_cost ?? null,
    shares: d.position?.shares ?? null,
  };
}

/**
 * browser: browse.js. onProgress({ done, total, current }): before each page.
 * Resolves to { stopped, signedOut, record }: record is null when stopped or
 * nothing could be read, else { readAt, holdings: { SYM: ... }, income, activity, warnings }.
 */
export async function readEveryHolding(browser, symbols, { signal, onProgress = () => {} } = {}) {
  const holdings = {};
  const warnings = [];
  const total = symbols.length + 1;
  const stopped = { stopped: true, signedOut: false, record: null };
  let done = 0;
  let signedOut = false;
  for (const sym of symbols) {
    if (signal?.aborted) return stopped;
    onProgress({ done, total, current: sym });
    try {
      const d = await browser.run('holding_detail', { symbol: sym, full_history: true });
      holdings[sym] = holdingOf(sym, d);
      for (const w of d.layout_warnings ?? []) warnings.push(`${sym}: ${w}`);
    } catch (e) {
      if (/not signed in/i.test(e.message)) { signedOut = true; break; }
      warnings.push(`${sym}: ${e.message}`);
    }
    done++;
  }
  let income = null;
  let activity = null; // every item of the History page
  if (signal?.aborted) return stopped;
  if (!signedOut) {
    onProgress({ done, total, current: 'History' });
    try {
      const a = await browser.run('account_activity', { full_history: true });
      income = {
        dividendsThisMonth: a.dividends_this_month,
        dividendsThisYear: a.dividends_this_year,
        lendingThisYear: a.stock_lending_this_year,
        interestThisYear: a.interest_this_year,
        pending: a.pending_dividends.map((p) => ({ name: p.company, amount: p.amount, date: parseYmd(p.date) })),
        coversSince: parseYmd(a.complete_since),
        reachedStart: a.reached_account_start, // the list ended at the account's beginning
      };
      // A page that couldn't be parsed isn't an empty History.
      activity = a.items_read || !a.layout_warnings?.length ? activityOf(a.full_history).map((i) => ({ symbol: null, ...i })) : null;
      for (const w of a.layout_warnings ?? []) warnings.push(`History: ${w}`);
    } catch (e) {
      warnings.push(`History: ${e.message}`);
    }
  }
  if (signal?.aborted) return stopped;
  const any = Object.keys(holdings).length || income;
  return { stopped: false, signedOut, record: any ? { readAt: Date.now(), holdings, income, activity, warnings } : null };
}
