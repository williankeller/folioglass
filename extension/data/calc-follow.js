// More follow-ups with a shape of their own (see calc-frame.js): what goes on
// from the last sum, list, trade, dividend or fund: "and which one was the
// biggest", "when was that", "together", "so am I up". Each is put in one whole
// question, which the calculator answers like any other.
// Pure functions, no browser APIs.

const FLOW = new Set(['dividend', 'deposit', 'withdraw', 'interest', 'lending', 'buy', 'sell', 'trade']);
const NOUN = { deposit: 'deposit', withdraw: 'withdrawal', buy: 'buy', sell: 'sale', trade: 'trade', dividend: 'dividend', lastdiv: 'dividend' };
const has = (xs) => !!xs?.length;
const joined = (xs) => xs.join(' and ');
const THEM = '(?:(?:of )?(?:them|those|these|they|it|that|the two|both)(?: (?:two|ones|all))?)';

/** The one holding a follow-up without a name can be about: the last question's, or the only one its answer named. */
const oneOf = (b, f) => f.sym ?? (has(b.syms) ? (b.syms.length === 1 ? b.syms[0] : null) : null);
/** Answers that name every holding they are about, and not only the first few. */
const ALL_OF_IT = new Set(['ranked', 'side-list', 'side-over', 'list', 'shares-each', 'nth-biggest', 'sizes', 'earnings-list', 'payers']);
/** Several holdings, as the last question or its answer had them. */
const several = (b, f) => (b.syms?.length > 1 ? b.syms : !has(b.syms) && f.list.length > 1 ? (ALL_OF_IT.has(f.intent) ? f.list : null) : f.seen.length > 1 && (!b.end || b.topic === 'value') ? f.seen : null);

/**
 * { text, used } a whole question; { why: true } it leans on the last one and
 * can't be put in full; null: not one of these. low: the follow-up in small
 * letters, without "and", "so" or "please".
 */
export function shapeOf(low, { b, f, book, say, ifSaid, modelOf, set }) {
  let m;
  const flow = FLOW.has(b.topic);
  const ever = !b.when && /\b(?:ever|all time)\b/i.test(f.text ?? '');
  const when = b.when ? ` ${b.when}` : ever ? ' all time' : '';
  const one = oneOf(b, f);
  const clean = !b.move && !b.lostTime && !b.unsure;
  const who = has(b.syms) && b.syms.length === 1 && !(flow && b.end) ? ` of ${b.syms[0]}` : '';
  const to = (name, text, used = []) => { set(name); return { text, used: used.filter(Boolean) }; };
  const no = (name) => { set(name); return { why: true }; };

  // ---- "Which one was the biggest", "the last one", after money in or out, trades or dividends ----
  if (flow && clean && (m = low.match(new RegExp(`^(?:(?:which|what|whats)(?: one| ${THEM}| deposit| buy| trade| sale| purchase| dividend| payment)?(?:'s| is| was| were)?(?: the| my)? )?(?:the |my )?(?:single )?(biggest|largest|most expensive|highest|bigger|larger|smallest|cheapest|lowest|smaller)(?: one| deposit| buy| trade| sale| purchase| payment| ${THEM})?$`)))) {
    const named = Object.entries(NOUN).find(([k, w]) => k !== 'lastdiv' && low.includes(` ${w}`) && !(k === 'buy' && /\bbuying\b/.test(low)))?.[0] ?? (/ purchase/.test(low) ? 'buy' : null);
    if (named && named !== b.topic) return named === 'dividend' ? no('pick') : to('pick', `${/^(?:small|cheap|lowe)/.test(m[1]) ? 'smallest' : 'largest'} ${NOUN[named]}${when}`, [b.when]);
    if (b.group || b.last || ['interest', 'lending'].includes(b.topic) || has(b.without)) return no('pick');
    if (b.topic === 'dividend' && has(b.syms)) return no('pick');
    const end = /^(?:small|cheap|lowe)/.test(m[1]) ? 'worst' : 'best';
    // After how many payments there were, it's a payment and not who paid the most over time.
    const t = b.topic === 'dividend' && /\bhow many\b|\bpayments?\b|\bpayouts?\b|\bchecks?\b/i.test(f.asked ?? f.text ?? '') ? `${end === 'best' ? 'biggest' : 'smallest'} single dividend payment${when || ' this year'}` : b.topic === 'dividend' ? `who paid the ${end === 'best' ? 'most' : 'least'} dividends${when || ' this year'}` : `${end === 'best' ? 'largest' : 'smallest'} ${NOUN[b.topic]}${who}${when}`;
    return to('pick', t, [`your ${NOUN[b.topic]}s`, b.when]);
  }
  if (flow && clean && !b.last && b.topic !== 'dividend' && NOUN[b.topic] && /^(?:(?:which|what|when)(?: one)?(?:'s| is| was) )?(?:the |my )?(?:last|latest|most recent)(?: one| of (?:them|those))?$/.test(low)) return b.group || (b.time && b.time.to < book.now - 86400e3) ? no('pick') : to('pick', `last ${NOUN[b.topic]}${who}`, [`your ${NOUN[b.topic]}s`]);

  if (b.topic === 'dividend' && clean && !b.time?.future && (m = low.match(/^(?:(?:who|which (?:one|stock|company|fund|holding)|what (?:stock|company))(?: (?:has |have )?(?:paid|pays|gave|gives|pay))?(?: me)?(?: the)?|the|who was the) ?(most|least|biggest payer|smallest payer|top payer)$|^(most|least)$/))) return b.group || (has(b.syms) && !b.payers) ? no('pick') : to('pick', `who paid the ${/least|smallest/.test(low) ? 'least' : 'most'} dividends${when || ' this year'}`, ['your dividends', b.when]);

  // ---- "When was that": the answer has the day, or a list of them does ----
  if (f.answered && !b.move && /^(?:when|what (?:day|date)|which (?:day|date)|on (?:what|which) (?:day|date)|what was the date)(?: (?:was|were|is|did|does|will)(?: (?:that|it|this|they|those|these|i (?:do|buy|sell|get|make|deposit|put) (?:that|it|those|them)(?: in)?))?(?: (?:happen|exactly|come in|be|paid|due))?)?$/.test(low)) {
    if (f.day || ['nextdiv', 'lastdiv', 'high', 'low', 'earnings'].includes(b.topic) || b.last || (b.end && flow && b.topic !== 'dividend')) return to('when', f.text, []);
    if (flow && !b.group && ['deposit', 'withdraw', 'buy', 'sell', 'trade'].includes(b.topic) && !b.lostTime) return to('when', `list my ${NOUN[b.topic]}s${who}${when || ' this year'}`, [b.when]);
    return null;
  }
  // ---- "Who's it from", after one dividend ----
  if (f.answered && ['nextdiv', 'lastdiv'].includes(b.topic) && /^(?:from )?(?:who|whom|which (?:company|stock|one)|what (?:company|stock))(?:'s| is| was| did| paid)?(?: (?:it|that|this|the))?(?: (?:from|one|payer|for))?(?: me)?$|^(?:who|which (?:company|one)) (?:paid|pays|is paying)(?: (?:it|that|me))?$/.test(low)) return to('who', f.text, []);
  if (f.answered && b.topic === 'nextdiv' && /^how much(?:'s| is| will| would)?(?: (?:it|that|they))?(?: (?:be|pay|for|come to))?$/.test(low)) return to('who', f.text, []);

  // ---- How many there were, and what they were on average ----
  if (flow && clean && !b.group && !has(b.syms) && ['deposit', 'withdraw', 'buy', 'sell', 'trade'].includes(b.topic)) {
    if (/^how many(?: (?:were there|was that|is that|are there|times(?: (?:was|is) (?:that|it))?|deposits|trades|buys|sales|in total|of them|did i make))?$/.test(low) && !b.last) return to('count', `how many ${{ deposit: 'deposits', withdraw: 'withdrawals', buy: 'buys', sell: 'sales', trade: 'trades' }[b.topic]} did i make${when || ' this year'}`, [b.when]);
    if (/^(?:(?:what(?:'s| is| was)?|how much(?: is| was)?) )?(?:the |my |an |on )?average(?: (?:one|amount|size|deposit|buy|trade|sale))?$/.test(low) && !b.last) return b.topic === 'withdraw' ? no('count') : to('count', `average ${NOUN[b.topic]}${when || ' this year'}`, [`your ${NOUN[b.topic]}s`, b.when]);
  }
  // ---- One by one, by company ----
  if (b.topic === 'dividend' && clean && !has(b.syms) && !b.group && !b.time?.future && /^(?:how (?:does|did|do|is) (?:that|it|this) (?:split|break(?: down)?|divided)|(?:split|broken|break) (?:it |that )?(?:down|up)?|how much(?: did i get| was| is)?(?: (?:from|by|for))?|from)? ?(?:by |per |for |from )?(?:each(?: (?:one|company|stock|holding|fund))?|company|stock|holding|payer)$/.test(low)) return to('payers', `who paid me dividends${when || ' this year'}`, [b.when]);

  if (flow && clean && !b.group && ['dividend', 'deposit', 'withdraw', 'interest', 'lending'].includes(b.topic) && !b.time?.future && /^(?:(?:split|broken|break)(?: (?:it|that))?(?: down| up| out)? )?(?:by|per|each|every) quarter$|^quarterly$|^quarter by quarter$/.test(low)) return to('payers', `${b.topic === 'dividend' ? 'dividends' : b.topic === 'lending' ? 'stock lending' : b.topic === 'interest' ? 'interest' : `${NOUN[b.topic]}s`}${has(b.syms) && b.topic === 'dividend' ? ` from ${b.syms[0]}` : ''} by quarter${when || ' this year'}`, [b.when]);

  // ---- The one before, the one after ----
  if (/^(?:the )?(?:(?:one|ones|dividend|payment) before(?: (?:that|this|it))?(?: one)?|before that(?: one)?|previous(?: one)?|last one before that)$/.test(low)) {
    if (b.topic === 'lastdiv' && !has(b.syms) && !b.group) return to('before', 'last 2 dividends', ['your last dividend']);
    if (b.last && !b.group && ['buy', 'sell', 'trade', 'deposit', 'withdraw'].includes(b.topic)) return to('before', `last ${(b.lastN ?? 1) + 1} ${f.intent === 'activity' ? 'transaction' : NOUN[b.topic]}s${who}`, [`your last ${NOUN[b.topic]}`]);
  }

  // ---- Up or down on it ----
  const upOn = /^(?:(?:am|are|was) (?:i|we) (?:up|down|ahead|behind|winning|losing|making money|in profit|in the (?:green|red|black))(?: or (?:up|down|not))?(?: (?:on )?(?:it|that|them|this))?|up or down|(?:what(?:'s| is)|how much(?:'s| is)?) (?:my|the) (?:profit|gain|loss|return|p&l)(?: (?:on )?(?:it|that|this|there|then))?|(?:any |my |the |total )?(?:profit|gain|loss|return|p&l|gain or loss|profit or loss)|(?:up|down) (?:how much|since i (?:bought|got)(?: (?:it|them))?)|(?:have|did) i (?:made|make|lost|lose|gained?)(?: any)?(?: money)?(?: (?:on|with|from) (?:it|that|them|this))?|how much (?:am i|have i) (?:up|down|made|lost|gained) (?:on|with) (?:it|that|this)(?: (?:so far|overall|since i bought(?: it)?))?|since i (?:bought|got|own|have) (?:it|that|them)|since i bought|up how much(?: since(?: then)?)?|how much (?:up|down)(?: (?:am i|is it))?(?: since(?: then)?)?|(?:is|are) (?:it|that|they) (?:up|down|in profit|in the (?:green|red)|profitable)(?: since i (?:bought|got) (?:it|them))?)$/;
  if (one && !b.move && !(f.trail?.length && f.lastTrade) && !['buy', 'sell', 'trade', 'gain', 'high', 'low'].includes(b.topic) && (!b.time || b.time.today) && upOn.test(low)) return to('up-on-it', `how much am i up on ${one}`, [one]);
  if (one && b.topic === 'gain' && b.time && !b.move && /^(?:(?:and )?(?:since|from when) i (?:bought|got|purchased)(?: (?:it|them|that))?|overall|in total|all time|altogether)$/.test(low)) return to('up-on-it', `how much am i up on ${one}`, [one]);
  if (has(b.syms) && b.syms.length === 2 && f.intent === 'versus' && /^since i (?:bought|got|own|purchased)(?: (?:it|them|both))?$/.test(low)) return to('up-on-it', `is ${b.syms[0]} up more than ${b.syms[1]}`, [joined(b.syms)]);
  // The last buy: how that one did.
  if (b.topic === 'buy' && b.last && !(b.lastN > 1) && (upOn.test(low) || /^(?:is|are) (?:it|that|those|they|that one|that batch|that buy) (?:up|down)(?: or (?:up|down))?(?: (?:since(?: then)?|now|so far))?$|^(?:how (?:is|has|did) (?:it|that)(?: one)? (?:doing|done|do|gone|going)(?: since(?: then)?)?)$|^was (?:it|that) a good (?:buy|call)$|^good call$/.test(low))) return to('last-buy', `is my last ${has(b.syms) ? `${b.syms[0]} ` : ''}buy up`, ['your last buy']);

  // ---- Which of two came out ahead, by how much ----
  if (f.answered && ['versus', 'which-better', 'groups-against', 'two-worth', 'compare'].includes(f.intent) && /^(?:which|who)(?: one)?(?:'s| is| was| did| has)? ?(?:won|win|winning|better|ahead|best|did better|doing better|came out ahead|on top|higher|more)$|^(?:by )?how much(?: (?:more|better))?$|^by what$/.test(low)) return to('ahead', f.text, []);

  // ---- Selling some of it, or for what it is ----
  if (one && !b.move && !flow && (m = low.match(/^(?:(?:how much|what) )?(?:(?:what )?if i |i |to )?(?:sell|sold|selling) (?:just |only )?(\d+(?:\.\d+)?|one|two|three|four|five|ten|half)(?: (?:shares?|of (?:it|them|those)|more))*(?:,? ?=? ?(?:how much|what(?: do i get)?)(?: (?:is that|do i get|would i get|money))?)?$/)) && /sell|sold/.test(low)) {
    const n = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 }[m[1]] ?? m[1];
    return to('sell-some', n === 'half' ? `if i sell half my ${one} how much do i get` : `if i sell ${n} ${n === 1 ? 'share' : 'shares'} of ${one} how much do i get`, [one]);
  }
  // ---- What the proceeds would buy ----
  if (b.move?.kind === 'sell' && b.move.syms?.length === 1 && !b.move.num && !b.move.half && (m = low.match(/^(?:if i )?(?:(?:then )?(?:and )?(?:put|move|roll|invest|throw|stick) (?:it|that|the money|the cash|all of it|everything|it all) (?:in|into|to)|(?:and )?(?:buy|get)|(?:to )?swap (?:it |that )?(?:for|into)) (?:my )?([a-z.&' -]+?)(?: (?:instead|with (?:it|that)))?$/))) {
    const x = modelOf(m[1], book);
    return x.syms.length === 1 && !x.unsure && !x.topic && x.syms[0] !== b.move.syms[0] ? to('swap-into', `if i sell all my ${b.move.syms[0]} and buy ${x.syms[0]} how much ${x.syms[0]} would i have`, [`your ${b.move.syms[0]} sold`]) : no('swap-into');
  }

  // ---- The other side of a list of what is up or down ----
  if (f.answered && !b.move && b.topic === 'gain' && !b.byDay && b.when && (b.end || b.side) && (m = low.match(/^(?:and |but )?(?:which|what)(?: ones?| of (?:them|those|my \w+))? (?:(went down|dropped|fell|lost|are down|is down|went the other way)|(went up|rose|gained|are up|is up))$/))) return to('other-side', `which holdings are ${m[1] ? 'down' : 'up'} ${b.when}`, [b.when]);
  if (f.answered && f.intent === 'count-days' && !b.move && (m = low.match(/^(?:how many |and )?(?:(down|red|bad|losing)|(up|green|good|winning))(?: (?:ones|days))?$/))) return to('other-side', `how many days was i ${m[1] ? 'down' : 'up'}${when}`, [b.when]);
  if (f.intent !== 'count-days' && (b.side || ['side-list', 'side-over', 'winners', 'losers'].includes(f.intent) || /\b(?:winn|los)ers?\b/i.test(f.text ?? '')) && !b.move && (m = low.match(/^(?:and )?(?:which |what |the |my )?(?:(losers|losing ones|ones (?:that are |that're )?(?:down|losing|in the red)|(?:holdings |stocks )?(?:that are )?down)|(winners|winning ones|ones (?:that are |that're )?(?:up|winning|in the green)))$/))) return to('other-side', `which holdings are ${m[1] ? 'down' : 'up'}${b.time ? ` ${b.when}` : ''}`, [b.when]);

  // ---- "When's Nvidia", after another one's report or dividend ----
  if (['earnings', 'nextdiv'].includes(b.topic) && !b.move && (m = low.match(/^when(?:'s| is| does| will)? ([a-z.&' -]+?)(?: (?:report|pay|reporting|paying|due|next))*$/))) {
    const x = modelOf(m[1], book);
    if (x.syms.length === 1 && !x.unsure && !x.topic && !x.time) return to('when-other', b.topic === 'earnings' ? `when is ${x.syms[0]} earnings` : `when is the next ${x.syms[0]} dividend`, []);
  }
  if (f.answered && b.topic === 'earnings' && /^(?:who|which (?:one|company|stock))(?:'s| is| reports| goes)? (?:first|next|the first|the next)$/.test(low)) return to('who', f.text, []);
  // "How much", after a yes-or-no question whose answer said it.
  if (f.answered && !b.move && /^(?:how much|by how much|how many)$/.test(low) && /^\W*(?:do|does|did|is|are|am|was|were|have|has)\b/i.test(f.text ?? '')) return to('ahead', f.text, []);

  // ---- What is left of the account, or made, with the what-if ----
  if (b.move && b.move.kind !== 'unknown') {
    if (/^(?:(?:how much|what)(?:'s| is| would| will)? (?:be )?(?:my |the )?(?:whole |total )?(?:account|portfolio|balance|total)(?: (?:worth|at|be|value|be worth|be at))?(?: (?:be|then|after|now))?|(?:my |the )?(?:account|portfolio)(?: (?:value|total|worth))?(?: then)?|(?:what|how much) (?:would|will|do|does) (?:i|that|it) (?:have left|leave me with|leave|have then|be left with|have in total))$/.test(low)) { const t = say({ ...b, topic: 'value', syms: [], group: null, cash: false, figure: null }); if (t) return to('with-what-if', t, [ifSaid(b.move)]); }
    if (['add', 'take', 'sell', 'buy'].includes(b.move.kind) && /^(?:what (?:percent(?:age)?|share|part) (?:of (?:my |the )?(?:account|portfolio|total) )?(?:is|would be|will be|is in) (?:my |in )?cash|(?:my |the )?cash (?:percent(?:age)?|share|part|%)|how much cash (?:would|will|does|do) (?:that|it|i)(?: (?:leave|have|be left with|leave me with|leave me))+)(?: (?:then|after(?: that)?|left))?$/.test(low)) { const t = say({ ...b, topic: 'value', syms: [], group: null, cash: true, figure: /percent|share|part|%/.test(low) ? 'pct' : null }); if (t) return to('with-what-if', t, [ifSaid(b.move)]); }
    if (/^(?:(?:what(?:'s| is| would(?: be)?)?|how much(?:'s| is| would be)?) (?:my|the) (?:profit|gain|loss|return)(?: (?:be|on (?:it|that)|then))?|(?:so )?(?:profit|gain|loss)|how much (?:would|will|do|did) i (?:be up|be down|gain|lose|make|profit)(?: (?:on (?:it|that)|then|by))?)$/.test(low)) { const t = say({ ...b, topic: b.move.kind === 'sell' ? 'gain' : ['move', 'reach'].includes(b.move.kind) ? 'loses' : 'none', figure: null }); if (t) return to('with-what-if', t, [ifSaid(b.move)]); }
    if (['move', 'reach'].includes(b.move.kind) && b.move.syms?.length === 1 && /^what (?:would|will) (?:it|mine|that|they) be worth(?: then)?$|^(?:what|how much)(?:'s| is| are| would)? (?:it|mine|they)(?: be)? worth then$/.test(low)) { const t = say({ ...b, topic: 'value', syms: b.move.syms, group: null, cash: false, figure: null }); if (t) return to('with-what-if', t, [ifSaid(b.move)]); }
  }

  // ---- The other way, or another drop ----
  if (b.move?.pct != null && (has(b.move.syms) || b.move.group || (!b.move.account))) {
    const verb = low.match(/^(?:what )?(?:if |about )?(?:it |they |that )?(?:(?:goes|went|go|gets|got|is|was|were|by) )?(up|down|drops?|falls?|rises?|rose|fell)(?: by)? (\d+(?:\.\d+)?)(?: ?(?:%|percent))?(?: instead)?$/);
    const whole = low.match(/^(?:what )?(?:if |about )?(?:it |they |that )?(?:(doubles?|doubled)|(triples?|tripled)|(halves|halved|(?:drops?|fell|falls?|goes down) (?:by |in )?half)|((?:goes|went|go|dropped|falls) (?:down )?to (?:zero|0)|zero|(?:goes|went) bust))(?: instead)?$/);
    const pct = verb ? (/^(?:up|ris|rose)/.test(verb[1]) ? 1 : -1) * Number(verb[2]) : whole ? (whole[1] ? 100 : whole[2] ? 200 : whole[3] ? -50 : -100) : null;
    const t = pct == null ? null : say({ ...b, move: { ...b.move, pct } }) ?? say({ ...b, topic: 'value', move: { ...b.move, pct } });
    if (t) return to('other-move', t, ['the “what if”']);
  }
  if (one && !b.move && !flow && (m = low.match(/^(?:what )?if (?:it|they|that) (?:(?:goes|went|go|drops|falls|dropped|fell) (?:down )?to (?:zero|0|nothing)|(?:goes|went) bust)$/))) return to('other-move', `if ${one} goes to zero what is my account worth`, [one]);

  // ---- "Is it mostly Nvidia", after how a day or a month went ----
  if (b.topic === 'gain' && b.when && !has(b.syms) && !b.group && !b.cash && !b.move && (m = low.match(/^(?:is|was|were) (?:it|that|this) (?:mostly|mainly|just|all|because of|down to|from)(?: (?:from|because of|down to|due to))? (?:my )?([a-z.&' -]+)$/))) {
    const x = modelOf(m[1], book);
    return x.syms.length === 1 && !x.unsure && !x.topic ? to('part-of-move', `how much of my change ${b.when} is from ${x.syms[0]}`, [b.when]) : no('part-of-move');
  }
  if (b.topic === 'gain' && !has(b.syms) && !b.group && !b.cash && !b.move && !b.byDay && f.answered && b.when && /^(?:(?:what|who|which (?:one|stock|holding)s?)(?:'s| is| was| has| did)? (?:(?:most |mostly )?responsible|to blame|behind (?:it|that)|driving (?:it|that)|dragging (?:it|me|that|things)(?: down)?|the (?:culprit|reason)|moved(?: it| the most)?|caused (?:it|that))|(?:mostly |mainly )?(?:from|because of) what|what drove (?:it|that)|what moved)$/.test(low)) return to('part-of-move', `what moved my account ${b.when}`, [b.when]);

  // ---- Enough cash for it, how many it could be ----
  if (b.move?.kind === 'buy' && /^(?:(?:do i have |is there |got |have i got )?(?:enough|the)(?: cash| money| buying power)?(?: (?:for|to do|to buy) (?:that|it|this|them|those))?|can i(?: (?:afford|pay for|do|cover) (?:that|it|this|them))?|(?:is )?(?:my )?cash enough(?: for (?:that|it))?)$/.test(low)) { const t = say({ ...b, topic: 'afford' }); return t ? to('enough-for', t, [ifSaid(b.move)]) : no('enough-for'); }
  if (b.move?.kind === 'buy' && b.move.syms?.length === 1 && /^how many (?:more |shares |of (?:them|it) )?(?:can|could) i(?: (?:buy|afford|get))?(?: (?:then|with (?:my|the) cash))?$/.test(low)) return to('enough-for', `how much ${b.move.syms[0]} can i buy with my cash`, [b.move.syms[0]]);
  if (b.move?.kind === 'buy' && b.move.syms?.length === 1 && /^(?:what (?:would|will|does) (?:that|it) (?:make|do to|bring) my (?:average|avg)(?: cost| price)?(?: to| be)?|(?:my )?new average(?: cost)?|(?:what|how much) (?:would|will) (?:my |the )?(?:average|avg)(?: cost| price)? (?:be|become)|average (?:then|after))$/.test(low)) { const t = say({ ...b, topic: 'avgcost' }); return t ? to('enough-for', t, [ifSaid(b.move)]) : no('enough-for'); }
  if (b.move?.kind === 'buy' && /^(?:what(?:'s| is| would| does| will)?|how much(?: is| would| does| will)?) (?:that|it|this|they)(?: (?:cost|cost me|run me|be|set me back|come to))$|^(?:the )?cost$/.test(low)) { const t = say({ ...b, topic: 'cost' }); return t ? to('enough-for', t, [ifSaid(b.move)]) : no('enough-for'); }

  // ---- A dividend, a report: "what does it pay", "when do they report" ----
  if (one && !b.move && /^(?:what(?:'s| is| does| do)?|how much(?: does| do| is)?) (?:it|they|that|that one)(?: (?:pay|paying|pay me|pay out|yield|yielding))(?: (?:a|per|each|every) year| in dividends| annually)?$|^how much (?:a|per|each) year does (?:it|that) (?:pay|yield)(?: me)?$|^(?:what(?:'s| is) )?(?:the |its )?(?:yield|dividend yield)$/.test(low)) return to('it-pays', `dividend yield of ${one}`, [one]);
  if (one && !b.move && /^when (?:do|does|will|is|are) (?:they|it|that)(?: (?:next|gonna|going to))? (?:report(?:ing)?(?: earnings| results| next)?|(?:have |announce )?earnings)$|^(?:when(?:'s| is| are) )?(?:the |its |their |next )*earnings$/.test(low)) return to('it-pays', `when is ${one} earnings`, [one]);
  if (one && !b.move && /^(?:when(?:'s| is| do i get| does| will)?|what(?:'s| is)) (?:the |its |their |my )?next (?:dividend|check|payment|payout|pay ?out|one)(?: (?:from (?:it|them|that)|due|coming))*$|^when (?:do|does|will) (?:they|it) pay(?: me)?(?: (?:next|again))?$/.test(low) && !(b.topic === 'earnings' && /one$/.test(low))) return to('it-pays', `when is the next ${one} dividend`, [one]);
  if (one && !b.move && /^when (?:did|was) (?:they|it|that|the)(?: last)? (?:pay|paid|payment|dividend)(?: me)?(?: last)?$|^last (?:payment|dividend|payout)$|^when (?:did|do) (?:they|it|that) last pay(?: me)?$/.test(low)) return to('it-pays', `last dividend from ${one}`, [one]);
  if (one && !b.move && !flow && /^(?:has|have|did|does|do) (?:it|they|that)(?: ever)? (?:paid|pay|given|gave|give)(?: me)?(?: (?:anything|any(?:thing)?(?: dividends?)?|dividends?|much))?$/.test(low)) return to('it-pays', `dividends from ${one} this year`, [one]);

  // ---- One share of it, and what was bought in a time ----
  if (one && !b.move && !flow && /^(?:what(?:'s| is)|how much(?:'s| is)?) (?:just )?one(?: (?:share|coin|of (?:them|those)))?(?: (?:worth|at|going for|cost|trading at))?(?: now)?$/.test(low)) return to('one-share', `what is the share price of ${one}`, [one]);
  if (one && !b.move && (m = low.match(/^(?:did i|have i) (buy|bought|sell|sold|add) (?:any|some|more|any more)(?: of (?:it|them|that))?((?: (?:this|last) (?:week|month|quarter|year)| in [a-z]+)?)$/)) && m[2]) return to('one-share', `what did i ${/^s/.test(m[1]) ? 'sell' : 'buy'} of ${one}${m[2]}`, [one]);
  if (f.answered && ['buy', 'sell', 'trade'].includes(b.topic) && /^(?:(?:and )?(?:what|how much) (?:did|do) (?:that|it|they|those|this)(?: all)? (?:cost|cost me|come to|run me|add up to|total)(?: me)?(?: in total| altogether)?|(?:and )?for how much|how much (?:did i|was) (?:spend|spent|pay)(?: (?:on|for) (?:that|them|those|it))?(?: in total)?)$/.test(low)) return to('one-share', f.text, [b.when]);
  // ---- The last of the interest, the lending, the dividends ----
  if (flow && clean && ['interest', 'lending', 'dividend'].includes(b.topic) && !has(b.syms) && !b.group && /^(?:(?:when|what)(?:'s| is| was) )?(?:the |my )?(?:last|latest|most recent)(?: one| payment)?$/.test(low)) return to('pick', b.topic === 'dividend' ? 'last dividend' : `last ${b.topic === 'interest' ? 'interest' : 'stock lending'} payment`, [b.topic === 'dividend' ? 'your dividends' : b.topic === 'interest' ? 'your interest' : 'your stock lending']);
  // ---- Cost, worth and gain of all of it ----
  if (f.answered && !b.move && clean && !has(b.syms) && !b.group && !b.cash && !b.end && !b.side && !b.time && ['cost', 'value', 'gain'].includes(b.topic) && !one && (m = low.match(/^(?:so |and )*(?:(?:my |the |what(?:'s| is) (?:my |the )?)?(worth|value|total value|current value|market value|gain|profit|total gain|cost|total cost)|what(?:'s| is| are) (?:it|they|that)(?: all)? (worth)(?: now)?)$/))) return to('all-of-it', { worth: 'what are my investments worth without cash', value: 'what are my investments worth without cash', gain: 'how much am i up overall', profit: 'how much am i up overall', cost: 'how much did i pay for all my holdings' }[(m[1] ?? m[2]).replace(/^(?:total|current|market) /, '')], ['everything you hold']);
  // ---- When it was last bought, how often ----
  if (one && !b.move && (m = low.match(/^when did i last (buy|add to|get|sell)(?: (?:any |some |more )?(?:of )?(?:it|them|that|those|any|some|more))?$/))) return to('last-of-it', `last ${m[1] === 'sell' ? 'sale' : 'buy'} of ${one}`, [one]);
  if (one && ['buy', 'sell'].includes(b.topic) && b.last && (m = low.match(/^how (?:many times|often)(?: (?:did i|have i)(?: (?:buy|bought|do that|add))?)? (this (?:year|month|quarter|week)|last (?:year|month|quarter|week))$/))) return to('last-of-it', `how many ${b.topic === 'buy' ? 'buys' : 'sales'} of ${one} did i make ${m[1]}`, [one]);
  // ---- Inside a fund ----
  if (one && book.held(one)?.kind === 'etf' && !b.move && (m = low.match(/^how much (?:of )?(?:my )?([a-z.&' -]+?)(?: is| does it (?:have|hold|own)| do they (?:have|hold))?(?: (?:in|inside|inside of|within|through)(?: (?:it|that|them|there))?)$/))) {
    const x = modelOf(m[1], book);
    if (x.syms.length === 1 && !x.unsure && !x.topic && x.syms[0] !== one) return to('in-fund', `how much ${x.syms[0]} is in ${one}`, [one]);
  }
  // ---- Another period, better or worse than the last one ----
  if (b.time && !b.time.future && !b.move && !b.end && !b.side && !has(b.without) && clean && (m = low.match(/^(?:was|were|is|did) (.+?) (?:pay |do |go |any )?(better|worse|higher|lower|more|less|bigger|smaller)(?: (?:than that|than it|one))?$/))) {
    const x = modelOf(m[1], book);
    if (x.time && !x.unsure && !x.topic && !has(x.syms) && !x.group && !x.time.future && x.times === 1) {
      const last = say({ ...b, figure: null });
      if (last && flow && !b.last) return to('other-time', `${last} vs ${x.when.replace(/^(?:in|from|on) /, '')}`, [b.when]);
      if (b.topic === 'gain' && !has(b.syms) && !b.group) return to('other-time', `how did my account do ${b.when} vs ${x.when.replace(/^(?:in|from|on) /, '')}`, [b.when]);
    }
  }
  // ---- Another name and another period at once ----
  if (!b.move && clean && !b.end && !b.last && ['gain', 'dividend', 'buy', 'sell'].includes(b.topic) && b.when && low.split(' ').length <= 6) {
    const x = modelOf(low.replace(/^(?:what about|how about|for|on) /, ''), book);
    if (x.time && !x.time.future && x.times === 1 && x.syms.length === 1 && !x.group && !x.unsure && [...x.q.set].every((t) => ['SYM', 'TIME'].includes(t)) && low.split(' ').every((w) => x.q.tokens.some((t) => ` ${t.low} `.includes(` ${w} `)) || /^(?:in|on|for|and|the|over|my|of)$/.test(w))) { const t = say({ ...b, syms: x.syms, group: null, side: null, time: x.time, when: x.when, figure: null, payers: false }); if (t) return to('name-and-time', t, []); }
  }
  // ---- Its part of the stocks, or of everything ----
  if (one && !b.move && !b.time && (m = low.match(/^(?:(?:what|how much)(?: is| of)?(?: the| my)? ?)?(?:percent(?:age)?|%|share|part|portion|how much) of (?:my |the |all my )*(stocks|individual stocks|etfs|funds|crypto|account|portfolio|total|everything)(?: (?:is|does) (?:it|that|this)(?: make up)?)?$/))) return /account|portfolio|total|everything/.test(m[1]) ? to('its-part', `what percent of my portfolio is ${one}`, [one]) : to('its-part', `how much of my ${/stocks/.test(m[1]) ? 'individual stocks' : m[1]} is ${one}`, [one]);
  // ---- Breaking even, and how far that is ----
  if (one && !b.move && /^(?:(?:what|which) price|what|where)(?: (?:do i need|would i need|does it need(?: to be)?|is(?: my)?|gets me|would (?:it|i) have to be))?(?: (?:for me |for it |to be |to get )?(?:to )?)?(?:break(?:ing)?[ -]?even|even)(?: (?:on (?:it|that)|price|point|at))*$|^break[ -]?even(?: price)?$/.test(low)) return to('break-even', `break even price of ${one}`, [one]);
  if (one && !b.move && ['breakeven', 'avgcost'].includes(b.topic) && /^how (?:far|close)(?: off| away)?(?: (?:is (?:that|it)|am i|are we))?(?: (?:from (?:that|it|there)|now|away|off))*$/.test(low)) return to('break-even', `how far is ${one} from my cost`, [one]);

  if (has(b.syms) && b.syms.length > 1 && !b.move && !b.time && /^what (?:do|does) (?:they|those|these|both|each)(?: (?:of them|each))? (?:yield|pay)(?: (?:a|per) year)?$/.test(low)) return to('it-pays', say({ topic: 'yield', syms: b.syms, without: [] }), [joined(b.syms)]);
  // ---- Together, for holdings a list named ----
  const all = several(b, f);
  if (all && all.length < 13 && !b.move && !flow && clean && new RegExp(`^(?:(?:what|how much)(?: are| is| do| does)? ?(?:they|those|these|that|it|the (?:two|three|bottom ones|top ones)|both)? ?(?:worth |come to |add up to |make )?)?(?:all )?(?:put |added |taken )?(?:together|combined|in total|altogether|add(?:ed)? up(?: to)?|come to|total)$|^(?:what(?:'s| is) )?(?:their|the) (?:total|sum|combined (?:value|worth|gain|loss)|total value)(?: of (?:them|those|these))?$|^(?:the )?(?:total|sum) of (?:them|those|these)$`).test(low)) {
    const topic = /\b(?:worth|value)\b/.test(low) ? 'value' : b.topic === 'gain' && (b.side || has(b.syms)) ? 'gain' : ['value', 'shares', null].includes(b.topic) ? 'value' : b.topic;
    const t = say({ topic, syms: all, group: null, without: [], figure: b.figure, time: topic === 'gain' ? b.time : null, when: topic === 'gain' ? b.when : null });
    return t && !(topic === 'gain' && b.time) ? to('together', t, [joined(all)]) : no('together');
  }

  // ---- After what a group is worth or how it is off its target ----
  if (f.answered && b.topic === 'target' && !has(b.syms) && !b.group && !b.cash && /^which(?: (?:one|bucket|group|part|class))?(?:'s| is| am i)? (?:the )?(?:most |furthest |farthest |worst )?(?:off|furthest(?: off| away)?|farthest(?: off)?|out|away|worst|over|under)$/.test(low)) return to('most-off', f.text, []);
  if (f.answered && b.topic === 'target' && !b.group && /^(?:how (?:do|can|would) i fix (?:it|that|this)|(?:what|how much) (?:do i need|would i (?:need|have)|should i|to) (?:to )?(?:buy|sell|do|buy (?:or|and) sell)(?: (?:to )?(?:fix|get|be|hit) .*)?)$/.test(low)) return to('most-off', 'what do i need to do to rebalance', ['your targets']);

  // ---- Net of what went the other way ----
  if (['deposit', 'withdraw'].includes(b.topic) && clean && !b.last && !b.end && /^(?:(?:net )?(?:of|minus|less|after|without|not counting|taking out|and what about)|net of)(?: the| my| any)* ?(?:withdrawals?|deposits?|what i (?:took out|withdrew|put in)|money (?:out|i took out))$/.test(low)) return to('net-of', `net deposits${when || ' this year'}`, [b.when]);

  // ---- Deposits left out ----
  if ((b.topic === 'gain' || f.intent === 'just-period' || /gain .*\bis deposits/.test(f.text ?? '')) && b.time && !has(b.syms) && !b.group && !b.move && /^(?:(?:take|leave|taking|leaving|not counting|without|minus|excluding|ignoring|ignore|exclude)(?: out)?(?: the| my| those| that| any)*(?: deposits?| new money| money i (?:added|put in|deposited)| what i (?:added|put in|deposited))(?: out)?|(?:what(?:'s| is| was) )?(?:the |my )?(?:real|actual|true) (?:gain|growth|return|profit)|without (?:them|that|those|it))$/.test(low) && !(/\b(?:them|that|those|it)$/.test(low) && !/deposits/.test(f.text ?? ''))) return to('without-deposits', `how did my account do${when} not counting deposits`, [b.when]);
  return null;
}
