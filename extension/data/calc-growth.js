// Ask's growth arithmetic: "if it grows 7% a year for 10 years", regular
// deposits at a given rate, how long to double, what to put in to reach a sum.
// The rate and the time always come from the person: without a rate there is no
// answer, only an offer to work it out with one. Nothing here is a forecast.
//
// These sentences have words of their own ("years", "a week", "compounded")
// that mean nothing elsewhere, so they are read here as a whole, before the
// rest: readGrowth() takes the question's words and returns a plan, or null
// when a single word is left that it doesn't know. Pure functions.

import { r2, money, pct, spct, qty, usd, per, num, joinAnd, needHome, Decline } from './calc-kit.js';
import { KIND, account, needCash, groupWord, heldOne } from './calc-whatif.js';

const UNIT = { year: 'year', years: 'year', yr: 'year', yrs: 'year', y: 'year', month: 'month', months: 'month', mo: 'month', mos: 'month', week: 'week', weeks: 'week', wk: 'week', wks: 'week', day: 'day', days: 'day', quarter: 'quarter', quarters: 'quarter' };
const ADVERB = { yearly: 'year', annually: 'year', annual: 'year', annualized: 'year', monthly: 'month', weekly: 'week', daily: 'day', quarterly: 'quarter' };
const A_YEAR = { year: 1, quarter: 4, month: 12, week: 52, day: 365 };
const U = '(years?|yrs?|y|months?|mos?|weeks?|wks?|days?|quarters?)';
const PER = `(?:(?:a|per|each|every|the) (year|yr|month|mo|week|wk|day|quarter|annum)|(yearly|annually|annual|annualized|monthly|weekly|daily|quarterly))`;
const N = '#(\\d+)';
const per1 = (a, b) => (a === 'annum' ? 'year' : a ? UNIT[a] : ADVERB[b]);

/** Words that change nothing once the numbers are read. Anything else means this isn't a growth question. */
const KNOWN = new Set((
  'a an the i im ive me my mine we our is are be been am it its this that them they of in on at to for from by with into and as so then if when what whats which how much many long would will ' +
  'do does can could should want wants arrive arrives have has get gets got make makes give gives need needs needed required require must want wanted going gonna expect expected ' +
  'say suppose supposing assume assuming imagine let\'s lets think happens happen goes go grow grows growing grew grown growth return returns returning rate rates gain gains rise rises increase increases up down fall falls falling drop drops dropping lose loses losing ' +
  'decline declines earn earns earning interest compound compounds compounded compounding average averages averaging avg performs keeps keep kept steady steadily constant ' +
  'account portfolio money total all everything holdings investment investments investing invest invested stocks position balance value worth amount sum future fv ' +
  'put putting add adding added deposit deposits depositing contribute contributes contributing contribution contributions save saving dca buy buying more extra new regular regularly automatically recurring ' +
  'withdraw withdrawing withdrawals take takes taking out pull pulling spend spending last lasts live left leave leaving leaves alone untouched sit sits sitting ride ' +
  'reach reaches reaching hit hits until till before end up become becomes double doubles triple triples goal target million start starting begin beginning current today today\'s now currently right nothing zero scratch none no without any other else ' +
  'time soon years year yrs months month weeks week days number yearly annually annual annualized monthly weekly daily per each every percent hypothetically hypothetical ' +
  'please hey hi ok just only about around roughly approximately exactly calculate compute figure tell show the market dollars dollar usd bucks but let see know using keep doing done nest egg savings retirement retire turn same rule myself there here you your am and or'
).split(' '));

const PAST = /\b(did|was|were|had|made|earned|ago|since|so far|already|yesterday|previous|history)\b/;

/** Reads a growth question from its raw tokens, or null. it: the holding from the previous answer. */
export function readGrowth(tokens, it = null) {
  const nums = []; const syms = []; const groups = []; let ahead = null; let bad = false;
  let s = tokens.map((t) => {
    if (t.tag === 'NUM') { nums.push({ ...t.num, sign: t.sign }); return `#${nums.length - 1}`; }
    if (t.tag === 'SYM') { syms.push(t); return '@s'; }
    if (t.tag === 'GROUP') { if (/^(stocks?|equities|equity)$/.test(t.low)) return 'stocks'; groups.push(t.group); return '@g'; }
    if (t.tag === 'TIME') { if (t.time.future && t.time.label === 'next year') { ahead = { n: 1, unit: 'year' }; return ''; } if (t.time.future && t.time.n) { ahead = { n: t.time.n, unit: t.time.unit }; return ''; } if (!t.time.today) bad = true; return 'today'; }
    return t.low.replace(/#/g, 'number '); // "#1 position": a "#" stands for a number here
  }).join(' ').replace(/\s+/g, ' ').trim();
  if (/#\d+ of (my|the) (portfolio|account)/.test(s) ) return null;
  if (bad || PAST.test(s) || /^(am|is|are|have|has|do|does) /.test(s) || (/\bshould\b/.test(s) && !/\bhow (much|long) should i\b/.test(s))) return null;
  s = s.replace(/\b(?:and )?(?:if )?(?:i )?(?:never|not|don't|dont|without)(?: ever)? (?:touch|touching|add|adding|put|putting)(?: in)?(?: (?:it|anything|another \S+|more|money|extra|to it))*\b/g, ' ').replace(/\s+/g, ' ').trim();
  // "The market goes down 10% a month" isn't the whole account doing so.
  if (/\bmarket\b/.test(s)) return null;
  const text = s;
  const plan = { rate: null, span: ahead, flow: null, take: null, goal: null, start: null, times: null, sym: null, group: groups[0] ?? null, cash: false, zero: false };
  if (syms.length > 1 || groups.length > 1 || (syms.length && groups.length)) return null;
  if (syms.length) plan.sym = syms[0];
  else if (it && !groups.length && /\b(if|when|once|into) it\b|\bit (grows?|goes|keeps?|doubles?|triples?|returns?|falls?|drops?|rises?|gains?|earns?|does)\b/.test(s) && !/\b(account|portfolio|money)\b/.test(s)) plan.sym = { tag: 'SYM', symbol: it, held: true };

  const out = /\b(withdraw|withdrawing|withdrawals|take out|taking out|take|taking|pull out|pulling out|spend|spending|live)\b/.test(s);
  const eat = (re, fn) => { let hit = false; s = s.replace(re, (...m) => { const r = fn(m); if (r === false) return m[0]; hit = true; return ` ${r ?? ''} `; }).replace(/\s+/g, ' ').trim(); return hit; };
  const isPct = (i) => nums[i].unit === 'pct';
  const cash = (i) => ['usd', 'plain'].includes(nums[i].unit);
  let twice = false;
  const once = (k, v) => { if (plan[k] != null) twice = true; plan[k] = v; };

  // "500 a month", "monthly deposits of 500".
  eat(new RegExp(`${N}(?: (?:deposited|invested|added|contributed|contributions?|deposits?|more))* ${PER}`, 'g'), ([, i, a, b]) => (cash(i) ? once(out ? 'take' : 'flow', { v: nums[i].v, unit: per1(a, b) }) : false));
  eat(new RegExp(`${PER} (?:contributions?|deposits?|investments?|savings?|withdrawals?|dca)(?: of)? ${N}`), ([, a, b, i]) => (cash(i) ? once(out ? 'take' : 'flow', { v: nums[i].v, unit: per1(a, b) }) : false));
  if (!plan.flow && !out) eat(new RegExp(`(?:every|each) (year|month|week|day) (?:i )?(?:put in|put|add|invest|deposit|contribute|save) ${N}`), ([, a, i]) => (cash(i) ? once('flow', { v: nums[i].v, unit: UNIT[a] }) : false));
  // "8% a year", "at 8%", "annual return of 8%".
  let total = false;
  eat(new RegExp(`${N}(?: (?:growth|return|returns|gain|interest|compounded|compounding|compound|average|avg))*(?: ${PER})?`, 'g'), ([, i, a, b]) => {
    if (!isPct(i)) return false;
    const before = text.slice(0, text.indexOf(`#${i}`));
    const down = nums[i].sign === '-' || /\b(falls?|falling|drops?|dropping|loses?|losing|declines?|down)( by)? $/.test(before);
    if (!a && !b && !/\b(annual|yearly|annually)\b/.test(text) && /\b(grows?|rises?|up|gains?|increases?|falls?|drops?|loses?|declines?|down)( by| another)? $/.test(before)) total = true;
    return once('rate', { v: down ? -nums[i].v : nums[i].v, unit: a || b ? per1(a, b) : 'year', said: !!(a || b) });
  });
  // "At 65, I'm 40": the years between.
  if (!plan.span) for (const [re, x, y] of [[/\b(?:at|by|until|till|when (?:i am|im|i|i turn)|at age|age) #(\d+)\b(.*?)\b(?:i am|im|i|am) #(\d+)(?: now| today| years old)?\b/, 1, 3], [/\b(?:i am|im|i|am) #(\d+)(?: now| today| years old)?\b(.*?)\b(?:at|by|until|till|when (?:i am|im|i|i turn)|at age|age) #(\d+)\b/, 3, 1]]) {
    const m = s.match(re); const [a, b] = m ? [nums[m[x]], nums[m[y]]] : [];
    if (!m || ![a, b].every((n) => n.unit === 'plain' && Number.isInteger(n.v) && n.v >= 15 && n.v <= 100) || a.v <= b.v) continue;
    once('span', { n: a.v - b.v, unit: 'year' }); s = s.replace(m[0], m[2]).replace(/\s+/g, ' ').trim(); break;
  }
  // "For 10 years", "10 yr", "for a year".
  eat(new RegExp(`(?:\\b(?:for|in|over|after|within|during|another|the|next|of) )*${N}(?: more| full| whole)? ${U}\\b`, 'g'), ([, i, u]) => {
    if (nums[i].unit !== 'plain' || !(nums[i].v > 0)) return false;
    // "500 month 10 yrs": the first is money.
    if (/^(month|mo|week)$/.test(u) && nums[i].v >= 25 && !plan.flow && nums.length > 1) return once('flow', { v: nums[i].v, unit: UNIT[u] });
    return once('span', { n: nums[i].v, unit: UNIT[u] });
  });
  if (!plan.span) eat(/\b(?:for|in|over|after|within) (?:a|one)(?: full| whole)? (year|month|week|quarter|decade)\b/, ([, u]) => once('span', u === 'decade' ? { n: 10, unit: 'year' } : { n: 1, unit: u }));
  // What is left is a sum to start from or one to reach.
  const START = /\b(invest|put|put in|put into|start with|starting with|starting from|starting at|start at|from|of|lump sum of|deposit|add|if i have|say i have|what|whats|what is|what will|what would|how much will|how much would|how much does|what does|with|on|buy|turn|grow|compound|for|if)( a| my| only| just)*$/;
  const GOAL = /\b(will i have|want|arrive to|arrive at|reach|reaching|hit|have|has|got|get|to|worth|become|becomes|goal|target|until|till|into|be|for|is|at|of)( a| my| about| the)*$/;
  const left = [...s.matchAll(/#(\d+)/g)];
  for (const m of left) {
    const n = nums[m[1]];
    if (!cash(m[1])) return null;
    const before = s.slice(0, m.index).trim();
    const time = /\b(how long|how many years|how soon|until|till|when|reach|hit|goal|need|required)\b/.test(s);
    if (left.length === 2 ? m === left[0] : START.test(before) && !(time && GOAL.test(before) && !/\b(invest|put|put in|starting with|start with|if i have|turn|grow)$/.test(before))) once('start', n.v);
    else if (left.length === 1 && !before && !/^#\d+ (when|by when)$/.test(s) && !(/^#\d+/.test(text) && /\bwhen$/.test(text))) once('start', n.v);
    else if (GOAL.test(before) || !before) once('goal', n.v);
    else return null;
  }
  s = s.replace(/#\d+/g, '').replace(/@s|@g/g, '').replace(/\s+/g, ' ').trim();
  if (twice) return null;
  if (/\btriples?\b/.test(s)) plan.times = 3;
  if (/\bdoubles?\b/.test(s)) { if (plan.times) return null; plan.times = 2; }
  if (/\b(cash|buying power)\b/.test(s)) { plan.cash = true; s = s.replace(/\b(cash|buying power)\b/g, ''); }
  if (/\b(from|with|at) (nothing|zero|scratch)\b/.test(s)) { plan.zero = true; s = s.replace(/\b(from|with|at) (nothing|zero|scratch)\b/, ''); }
  // "With no deposits" is said, and is what a lump sum means anyway.
  if (/\b(no|without|not|any) (more |any |new |other |extra )*(depositing|deposits?|contributions?|adding|contributing)\b/.test(s)) { if (plan.flow) return null; plan.alone = true; s = s.replace(/\b(no|without|not|any) (more |any |new |other |extra )*(depositing|deposits?|contributions?|adding|contributing)( money| anything)?\b/, ''); }
  if (/\bno\b|\bnot\b|\bnothing\b|\bwithout\b/.test(s)) return null;
  if (s.split(' ').some((w) => w && !KNOWN.has(w))) return null;

  const asksTime = /\b(how long|how many (years|months|weeks|days|time)|how soon|how much time|(years|months|time|number of years) (to|until|till|before)|when (will|would|do|does|can|could|am))\b|\bwhen$/.test(text);
  const saves = '(?:save|invest|put in|put|deposit|contribute|add)';
  plan.ask = plan.times || plan.goal != null ? (plan.span && !asksTime ? (plan.rate ? 'flow' : 'rate') : 'time')
    : plan.take && asksTime ? 'lasts'
        : plan.flow && new RegExp(`\\bhow much (?:money )?(?:(?:would|will|do|am|did|have) )*i (?:(?:have|be|end up|going to) )*(?:${saves}|putting in|putting|investing|contributing|spend|spending)(?: in| myself)?(?: total)?(?!.*\\bhave\\b)`).test(s) ? 'paid' : 'final';
  // "How much do I need to add a month to reach 100,000 in 5 years", with no rate: what it takes with no growth at all.
  const adds = '(?:save|invest|put(?: in)?|deposit|contribute|add|set aside)';
  if (plan.ask === 'rate' && !plan.flow && !out && new RegExp(`\\bhow much (?:money |more )?(?:(?:do|would|will|must|should|have) )*i (?:(?:need|have) to )?${adds}\\b`).test(text) && !/\b(rate|return|returns|grow|growth|percent)\b/.test(text)) plan.ask = 'flow';
  if (plan.ask === 'rate' && !/\b(rate|return|returns|growth|grow|gain|gains|percent|need|needs|needed|required|takes?)\b/.test(s)) return null;
  if (plan.take && plan.flow) return null;
  if (total && !(plan.span && !plan.flow && !plan.take && plan.goal == null && !plan.times)) { if (!plan.rate.said && (plan.flow || plan.times || plan.goal != null)) return null; total = false; }
  if (total) plan.rate.unit = 'all';
  // Enough of it has to be about time passing for this to be a growth question.
  const { rate, span, flow, take, goal, times } = plan;
  const future = /\b(will|would|if|expect|going to|gonna|worth|have|fv|future)\b/.test(text);
  const enough = (span && (rate || flow || take || goal != null || times || (future && plan.start == null) || plan.start != null))
    || (rate && (flow || take || times || goal != null || (rate.said && !out && !/^#\d+ (a|per|each) (year|month)$/.test(text))))
    || (flow && goal != null) || (take && plan.ask === 'lasts') || ((goal != null || times) && asksTime);
  return enough ? { ...plan, text } : null;
}

// ---- The arithmetic -----------------------------------------------------------------

const named = (x) => (x.n === 1 ? `1 ${x.unit}` : `${qty(x.n)} ${x.unit}s`);
const EACH = { year: 'a year', month: 'a month', week: 'a week', day: 'a day', quarter: 'a quarter' };
const NOTE = 'This is arithmetic on the rate you gave, not a forecast. Real returns go up and down.';
const invite = (more = '') => new Decline('unclear', `I don’t guess how fast anything will grow.${more} Give me a yearly rate and I’ll work it out, like “at 7% a year for 10 years”.`);

/** Growth factor over n units of time, at the rate given. */
const factor = (rate, n, unit) => (rate.unit === 'all' ? 1 + rate.v / 100 : (1 + rate.v / 100) ** (rate.unit === unit ? n : (n / A_YEAR[unit]) * A_YEAR[rate.unit]));
/** What regular payments made at the end of each period come to. i: growth per period. */
const series = (i, n) => (Math.abs(i) < 1e-12 ? n : ((1 + i) ** n - 1) / i);
const periods = (flow, span) => Math.floor((flow.unit === span.unit ? span.n : (span.n / A_YEAR[span.unit]) * A_YEAR[flow.unit]) + 1e-9);
const years = (n, unit) => {
  if (unit === 'year') return `${qty(Number(n.toFixed(1)))} years`;
  const all = Math.round((n / A_YEAR[unit]) * 12); const y = Math.floor(all / 12); const m = all % 12;
  return `${n} ${unit}${n === 1 ? '' : 's'}${y ? ` (about ${joinAnd([`${y} year${y === 1 ? '' : 's'}`, ...(m ? [`${m} month${m === 1 ? '' : 's'}`] : [])])})` : ''}`;
};

/** What there is to start with: { v, name }. */
function base(g, book) {
  if (g.zero) return { v: 0, name: 'nothing' };
  if (g.start != null) return { v: r2(g.start), name: money(g.start), given: true };
  if (g.sym) {
    const p = heldOne(book, g.sym.symbol);
    if (!p && g.flow) return { v: 0, name: 'nothing' };
    if (!p) throw new Decline('not-in-data', `You don’t hold ${g.sym.symbol}. Give me the amount to start with, like “$1,000 at 7% a year for 10 years”.`);
    return { v: r2(p.value), name: `your ${p.symbol}` };
  }
  if (g.cash) return { v: r2(needCash(book)), name: 'your cash' };
  if (g.group) {
    const list = needHome(book).positions.filter((p) => p.kind === KIND[g.group]);
    if (!list.length) throw new Decline('not-in-data', `You don’t hold any ${groupWord(g.group)}.`);
    return { v: r2(list.reduce((n, p) => n + p.value, 0)), name: `your ${groupWord(g.group)}` };
  }
  return { v: account(book).value, name: 'your account' };
}

function growth(q, book) {
  const { plan: g } = q.tokens[0];
  const { rate, span, times } = g;
  const flow = g.flow ?? (g.take ? { ...g.take, v: -g.take.v, take: true } : null);
  const b = base(g, book);
  if (rate && rate.v <= -100) throw new Decline('unclear', 'It can’t fall by 100% or more each time.');
  if ((span && span.n / A_YEAR[span.unit] > 100)) throw new Decline('unclear', 'That’s more than 100 years. Give me a shorter time.');
  const at = rate ? `${spct(rate.v, Number.isInteger(rate.v) ? 0 : 2).replace(/^\+/, '')} ${rate.unit === 'all' ? 'in all' : EACH[rate.unit]}` : '';
  const Name = b.name[0].toUpperCase() + b.name.slice(1);

  if (g.ask === 'paid') {
    if (!span) throw new Decline('unclear', 'For how long? Give me a number of months or years.');
    const n = periods(flow, span);
    return { headline: `${money(flow.v)} ${EACH[flow.unit]} for ${named(span)} is ${money(flow.v * n)} put in.`, values: [usd('Put in', flow.v * n), num('Payments', n)], steps: [`${n} payments × ${money(flow.v)} = ${money(flow.v * n)}`], notes: ['Only what you’d put in, not what it would be worth.'] };
  }
  const goal = times ? b.v * times : g.goal;

  if (g.ask === 'rate') {
    if (goal <= b.v && !flow) return { headline: `${Name} ${b.given ? 'is' : 'is'} already at ${money(b.v)}, so no growth is needed to reach ${money(goal)}.`, values: [usd('Now', b.v)], steps: [] };
    if (!flow) {
      if (!(b.v > 0)) throw new Decline('unclear', 'Growing from nothing can’t get there. Say how much you’d put in.');
      const y = span.n / A_YEAR[span.unit];
      const need = ((goal / b.v) ** (1 / y) - 1) * 100;
      return { headline: `${Name} would have to grow ${pct(need)} a year, every year, to go from ${money(b.v)} to ${money(goal)} in ${named(span)}, with nothing added.`, values: [per('Growth a year needed', need), usd('Now', b.v)], steps: [`(${money(goal)} ÷ ${money(b.v)}) ^ (1 ÷ ${qty(y)}) − 1 = ${pct(need, 2)}`], notes: ['That’s what the sum needs, not what to expect.'] };
    }
    const n = periods(flow, span);
    const end = (i) => b.v * (1 + i) ** n + flow.v * series(i, n);
    if (end(0) >= goal) return { headline: `No growth is needed: ${money(b.v)} plus ${n} payments of ${money(flow.v)} is ${money(end(0))}, past ${money(goal)}.`, values: [usd('Without growth', end(0))], steps: [`${money(b.v)} + ${n} × ${money(flow.v)} = ${money(end(0))}`] };
    let [lo, hi] = [0, 1];
    for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (end(mid) < goal) lo = mid; else hi = mid; }
    const need = ((1 + hi) ** A_YEAR[flow.unit] - 1) * 100;
    return { headline: `${Name} would have to grow ${pct(need)} a year, every year, to reach ${money(goal)} in ${named(span)} while you add ${money(flow.v)} ${EACH[flow.unit]}.`, values: [per('Growth a year needed', need)], steps: [`From ${money(b.v)}, adding ${n} payments of ${money(flow.v)} (${money(n * flow.v)})`], notes: ['That’s what the sum needs, not what to expect.'] };
  }

  if (g.ask === 'time') {
    if (g.sym && !rate && !times && !flow) throw new Decline('unclear', 'I can’t say when a price will get somewhere. I can say how far it has to go: try “how far is NVDA from 250”.');
    if (!times && goal <= b.v) return { headline: `${Name} is already past ${money(goal)}: ${money(b.v)}.`, values: [usd('Now', b.v)], steps: [] };
    if (!rate) throw invite(times ? '' : ` ${money(goal)} is ${money(r2(goal - b.v))} more than ${b.given ? 'that' : `${b.name} now`}${flow ? `, or ${Math.ceil((goal - b.v) / flow.v)} payments of ${money(flow.v)} with no growth at all` : ''}.`);
    if (!flow) {
      if (rate.v <= 0) throw new Decline('unclear', `At ${at} it never gets there.`);
      const n = Math.log(times ?? goal / b.v) / Math.log(1 + rate.v / 100);
      const y = (n / A_YEAR[rate.unit]);
      const t = rate.unit === 'year' ? `${qty(Number(n.toFixed(1)))} years` : `${qty(Number(n.toFixed(1)))} ${rate.unit}s (${qty(Number(y.toFixed(1)))} years)`;
      return { headline: times ? `At ${at}, money ${times === 2 ? 'doubles' : 'triples'} in about ${t}.` : `At ${at}, ${b.name === 'your account' || !b.given ? `${b.name} would go` : 'it would go'} from ${money(b.v)} to ${money(goal)} in about ${t}.`, values: [num(`${rate.unit}s`, n), ...(rate.unit === 'year' ? [] : [num('years', y)])], steps: [`ln(${times ?? `${money(goal)} ÷ ${money(b.v)}`}) ÷ ln(${qty(1 + rate.v / 100)}) = ${qty(Number(n.toFixed(2)))} ${rate.unit}s`], notes: [NOTE] };
    }
    const i = factor(rate, 1, flow.unit) - 1;
    let v = b.v; let n = 0;
    while (v < goal && n < 100 * A_YEAR[flow.unit]) { v = v * (1 + i) + flow.v; n++; }
    if (v < goal) throw new Decline('unclear', 'That takes more than 100 years.');
    return { headline: `At ${at}, adding ${money(flow.v)} ${EACH[flow.unit]}, ${b.name} would go from ${money(b.v)} past ${money(goal)} after ${years(n, flow.unit)}.`, values: [num(`${flow.unit}s`, n), num('years', n / A_YEAR[flow.unit]), usd('Then', v)], steps: [`${spct(rate.v, 2)} ${EACH[rate.unit]} is ${spct(i * 100, 4)} ${EACH[flow.unit]}`, `Each ${flow.unit}: grow by that, then add ${money(flow.v)}. After ${n}: ${money(v)}`], notes: [NOTE] };
  }

  if (g.ask === 'lasts') {
    if (!rate) throw invite(` With no growth at all, ${money(b.v)} is ${qty(Math.floor(b.v / g.take.v))} withdrawals of ${money(g.take.v)}.`);
    const i = factor(rate, 1, flow.unit) - 1;
    let v = b.v; let n = 0;
    while (v * (1 + i) + flow.v >= 0 && n < 100 * A_YEAR[flow.unit]) { v = v * (1 + i) + flow.v; n++; }
    if (n >= 100 * A_YEAR[flow.unit]) return { headline: `At ${at}, taking ${money(g.take.v)} ${EACH[flow.unit]} from ${b.name} (${money(b.v)}) doesn’t use it up: it grows about as fast or faster.`, values: [usd('Growth in the first period', b.v * i)], steps: [`${money(b.v)} × ${spct(i * 100, 4)} = ${money(b.v * i)} ${EACH[flow.unit]}`], notes: [NOTE] };
    return { headline: `At ${at}, ${b.name} (${money(b.v)}) covers ${money(g.take.v)} ${EACH[flow.unit]} for ${years(n, flow.unit)}.`, values: [num(`${flow.unit}s`, n), num('years', n / A_YEAR[flow.unit])], steps: [`Each ${flow.unit}: grow by ${spct(i * 100, 4)}, then take ${money(g.take.v)}. ${money(v)} is left after ${n}`], notes: [NOTE] };
  }

  if (g.ask === 'flow') {
    // What to put in to reach a goal: by the month unless another period was said.
    const unit = /\b(a|per|each|every) week\b|\bweekly\b/.test(g.text) ? 'week' : /\b(yearly|annual) (contribution|deposit)/.test(g.text) ? 'year' : 'month';
    const n = periods({ unit }, span);
    if (n < 1) throw new Decline('unclear', 'That’s too short a time to spread payments over.');
    if (!rate) {
      const need = (goal - b.v) / n;
      if (need <= 0) return { headline: `Nothing more is needed: ${b.name} ${b.given ? 'is' : `is worth ${money(b.v)},`} past ${money(goal)} already.`, values: [usd('Now', b.v)], steps: [] };
      return { headline: `With no growth at all, since you gave no rate, you’d add ${money(need)} ${EACH[unit]} for ${named(span)} to go from ${b.name === 'nothing' ? 'nothing' : b.given ? b.name : `${b.name} now (${money(b.v)})`} to ${money(goal)}.`, values: [usd('Each time', need), usd('To add in all', goal - b.v), num('Payments', n)], steps: [`${money(goal)} − ${money(b.v)} = ${money(goal - b.v)}`, `${money(goal - b.v)} ÷ ${n} payments = ${money(need)}`], notes: ['This counts 0% a year. If it grows you’d need less, if it falls more: give me a yearly rate and I’ll work it out with that, like “at 7% a year”.'] };
    }
    const grown = b.v * factor(rate, span.n, span.unit);
    const i = factor(rate, 1, unit) - 1;
    const need = (goal - grown) / series(i, n);
    if (need <= 0) return { headline: `Nothing more is needed: at ${at}, ${b.name} would go from ${money(b.v)} to ${money(grown)} in ${named(span)}, past ${money(goal)}.`, values: [usd('Then', grown)], steps: [`${money(b.v)} × ${qty(1 + rate.v / 100)} ^ ${qty(span.n)} = ${money(grown)}`], notes: [NOTE] };
    return { headline: `To reach ${money(goal)} in ${named(span)} at ${at}, you’d add ${money(need)} ${EACH[unit]}, on top of ${b.name === 'nothing' ? 'nothing else' : `${b.name} (${money(b.v)})`} growing too.`, values: [usd('Each time', need), usd('Without adding', grown)],
      steps: [`${money(b.v)} grows to ${money(grown)}`, `${money(goal)} − ${money(grown)} = ${money(goal - grown)} to come from ${n} payments`, `${spct(rate.v, 2)} ${EACH[rate.unit]} is ${spct(i * 100, 4)} ${EACH[unit]}, so $1 each time comes to ${money(series(i, n))}`, `${money(goal - grown)} ÷ ${series(i, n).toFixed(4)} = ${money(need)}`], notes: [NOTE] };
  }

  // What it comes to.
  if (!rate) throw invite(flow && span ? ` ${money(Math.abs(flow.v))} ${EACH[flow.unit]} for ${named(span)} is ${money(Math.abs(flow.v) * periods(flow, span))} ${flow.take ? 'taken out' : 'of your own money'}.` : '');
  if (!span) throw new Decline('unclear', 'For how long? Give me a number of years, like “for 10 years”.');
  const t = span;
  const grown = b.v * factor(rate, t.n, t.unit);
  const how = rate.unit === 'all' ? `${money(b.v)} × ${qty(1 + rate.v / 100)} = ${money(grown)}` : `${money(b.v)} × ${qty(1 + rate.v / 100)} ^ ${qty(rate.unit === t.unit ? t.n : (t.n / A_YEAR[t.unit]) * A_YEAR[rate.unit])} = ${money(grown)}`;
  if (!flow) {
    const d = r2(r2(grown) - b.v);
    return { headline: `${rate.unit === 'all' ? `With ${spct(rate.v, Number.isInteger(rate.v) ? 0 : 2)} in all` : `At ${at}`}, ${b.name} would go ${b.given ? '' : `from ${money(b.v)} `}to ${money(grown)} in ${named(t)}: ${d < 0 ? `${money(-d)} less` : `${money(d)} more`}.`, values: [usd('Then', grown), usd('Change', d), usd('Now', b.v)], steps: [how], notes: [NOTE] };
  }
  const n = periods(flow, t);
  const i = factor(rate, 1, flow.unit) - 1;
  const own = Math.abs(flow.v) * n;
  const added = flow.v * series(i, n);
  const steps = [`${spct(rate.v, 2)} ${EACH[rate.unit]} is ${spct(i * 100, 4)} ${EACH[flow.unit]}`, `${n} payments of ${money(Math.abs(flow.v))}, each growing until the end: ${money(Math.abs(added))}`];
  if (flow.take) {
    const left = grown + added;
    if (left < 0) throw new Decline('unclear', `${Name} would run out before then. Ask how long it would last.`);
    return { headline: `At ${at}, taking ${money(-flow.v)} ${EACH[flow.unit]} for ${named(t)} would leave ${money(left)} of ${b.name} (${money(b.v)} now).`, values: [usd('Left', left), usd('Taken out', own)], steps: [how, ...steps, `${money(grown)} − ${money(-added)} = ${money(left)}`], notes: [NOTE] };
  }
  const values = [usd('From the deposits', added), usd('Put in', own)];
  if (!b.v) return { headline: `${money(flow.v)} ${EACH[flow.unit]} for ${named(t)} at ${at} comes to ${money(added)}, of which you put in ${money(own)}.`, values, steps, notes: [NOTE] };
  return {
    headline: `${money(flow.v)} ${EACH[flow.unit]} for ${named(t)} at ${at} comes to ${money(added)}, of which you put in ${money(own)}. With ${b.given ? `the ${b.name} you start with` : `${b.name} (${money(b.v)} now)`} growing too, ${money(grown + added)}.`,
    values: [usd('In all', grown + added), ...values, usd('What you start with, grown', grown)], steps: [how, ...steps, `${money(grown)} + ${money(added)} = ${money(grown + added)}`], notes: [NOTE],
  };
}

export const GROWTH = [
  { id: 'what-if-growth', need: 'GROWTH', may: 'SYM', syms: [0, 1], read: () => 'growth at a rate you give, compounded', run: growth },
];
