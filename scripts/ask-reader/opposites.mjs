// Plain questions that ask for the opposite of each other, and the words that
// tell them apart. "What was my worst week?" and "What was my best week?" look
// alike to a small network, and mixing them up is the worst mistake it can make.

const PAIRS = `best-week/worst-week best-day/worst-day best-n/worst-n best-return/worst-return best-in-group/worst-in-group period-best/period-worst buys-best/buys-worst
  winners/losers count-winners/count-losers winners-total/losers-total winners-value/losers-value winners-cost/losers-cost today-up/today-down period-up/period-down
  today-count-up/today-count-down today-biggest-gainer/today-biggest-loser today-winners-total/today-losers-total up-over-pct/down-over-pct today-up-without/today-down-without
  account-high/account-low sym-high/sym-low buy-highest-price/buy-lowest-price biggest-holding/smallest-holding div-top-payer/div-least-payer
  deposits/withdrawals deposits-list/withdrawals-list deposit-last/withdrawal-last account-plus/account-minus if-sym-pct/if-sym-rises if-all-pct/if-all-rises if-group-pct/if-group-rises
  last-buy/last-sale last-buy-sym/last-sale-sym bought-list/sold-list buys-sym/sales-sym buys-total/sales-total buys-count/sales-count buy-price-sym/sell-price-sym
  if-buy-shares/if-sell-shares days-up/days-down streak-up/streak-down target-over/target-under cash-share-buy/cash-share-sell losers-weight/winners-weight if-sell-losers/if-sell-winners`.split(/\s+/).map((p) => p.split('/'));

/** Words with a direction. Which way each one points for a question comes from the wordings: "the most" can be lost or made. */
const POLAR = new Set(`best better finest strongest greatest good great nicest top star stars hero heroes champion carried carrying helped helping lucky
  worst worse weakest sorriest saddest bad badly poorest dreadful awful terrible horrible ugliest painful flop flops flopped dog dogs dud duds stinker stinkers trash hurt hurting dragged dragging bleeding bled tanked tanking
  biggest largest heaviest bigger larger most max maximum record fattest chunkiest smallest tiniest littlest least less min minimum smaller tiny little crumbs
  highest higher high above over lowest lower low below under beneath cheapest dearest expensive cheap
  up upward uptick rise rises rising rose risen climb climbs climbed climbing jump jumped grow grows grew grown gain gains gained gaining gainer gainers rally rallied rallies soar soared advance advanced advancers ahead increase increased plus
  down downward dip dips dipped fall falls falling fell fallen drop drops dropped dropping slide slid sink sinks sank sunk sinking crash crashes crashed plunge plunged shed slipped decline declined decliners descended descending decrease decreased behind minus
  green positive black profit profits profitable profited win wins won winning winner winners earned
  red negative loss losses lose loses losing lost loser losers underwater
  buy buys buying bought purchase purchases purchased purchasing added adding add acquired entry entries got grabbed picked
  sell sells selling sold sale sales sells dump dumped dumping unloaded unload offloaded exit exits exited liquidated closed trimmed rid
  deposit deposits deposited depositing contribution contributions contributed funded funding wired sent into in put
  withdraw withdraws withdrawal withdrawals withdrew withdrawn withdrawing out took take taken taking pulled pull removed cashed cash`.split(/\s+/));

/** texts: { id: [wordings as the network reads them] }. Returns { id: { mine: [words], theirs: [words] } } for every question with an opposite. */
export function cuesOf(texts) {
  const counts = (id) => { const n = new Map(); for (const t of texts[id] ?? []) for (const w of new Set((t.match(/[a-z]+/g) ?? []).filter((w) => POLAR.has(w)))) n.set(w, (n.get(w) ?? 0) + 1); return n; };
  const out = {};
  for (const [a, b] of PAIRS) {
    const [x, y] = [counts(a), counts(b)];
    const only = (p, q) => [...p].filter(([w, n]) => n >= 2 && n >= 4 * (q.get(w) ?? 0)).map(([w]) => w).sort();
    if (!x.size || !y.size) continue;
    out[a] = { mine: only(x, y), theirs: only(y, x) }; out[b] = { mine: only(y, x), theirs: only(x, y) };
  }
  return out;
}
