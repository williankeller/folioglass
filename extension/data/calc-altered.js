// A follow-up that changes one thing in the question just answered: "what about
// Palantir", "and September?", "20%?", "and if Bitcoin did too", "what if it
// falls to 200". The question before, with the new holding, group, period, amount
// or percent in place of its own, is the whole question. Nothing is guessed:
// one new thing, one place for it, and no other word that could mean something.
// Pure functions, no browser APIs, and nothing of the matcher's.
import { slotsOf } from './reader-slots.js';

/** What may stand before the new thing: "ok and what about", "same for", "and if". */
const LEAD = /^(?:(?:so|ok|okay|and|but|or|then|now|well|hm+|oh|sorry|i mean|no) )*(?:(?:what|how)(?:'s|s)? about |what if |same (?:for|with|question for|thing for) |(?:do|make it|try|say|for|with|in|on|if|as of) )?$/;
/** And after it: "did too", "instead". */
const TAIL = /^(?: (?:then|too|instead|please|though|tho|as well|also|did|does|do|did the same|does the same|did that|rather))*$/;
/** "What if it falls to 200", "and up 20%?": which way, whether to a price, and how far. */
const MOVE = /^(?:(?:so|ok|okay|and|but|or|then|now|what|how|about|if|when|say|suppose) )*(?:(?:it|that|they|\{SYM\}) )?(drops?|falls?|goes down|went down|dropped|fell|down|goes up|went up|rises?|rose|up|climbs?|goes|went|gets|hits?|reaches)( to)? \{(?:USD|N|PCT)\}(?: a share)?(?: instead| then| though)?$/;
/** Words a period can start with; any other gets "in" or "on" before it. */
const DATED = /^(?:in|on|over|for|during|since|between|from|this|last|past|next|the|today|yesterday|ytd|before|after|until|by)\b/i;

/** A period told from the one before: "the month before that". What it is depends on that one, which the rules work out (calc-frame.js). */
export const FROM_THAT = /\b(?:before|after|following|preceding) (?:that|it|this|those)\b|\b(?:the )?(?:one|month|week|year|quarter|day)s? (?:before|earlier|prior|after)\W*$/i;
/** "Swap Microsoft for Apple" within a question about several: one out, another in. */
const SWAP = /^(?:(?:now|ok|okay|and|so|actually|no|please|can you|could you) )*(?:swap|switch|change|replace)(?: out)? \{SYM\} (?:for|with|to|by|into) \{SYM2\}(?: in (?:that|it|there))?(?: please| instead| then)?$/;
/** "What if I just use the cash", after an amount. */
const FROM_CASH = /\b(?:use|using|take it (?:out )?(?:of|from)|pay (?:it |for it )?(?:with|from|out of)|spend)\b.*\bcash\b/i;

const plain = (s) => s.replace(/[’‘]/g, "'");

/**
 * The whole question that a change to the one before makes, or null. `past` is
 * the text that was answered, `book` what is held.
 */
export function changed(text, past, book) {
  if (!past) return null;
  const now = slotsOf(plain(text), book);
  const old = slotsOf(plain(past), book);
  if (now.blocked || old.blocked || now.odd.length) return null;
  if (!now.slots.length) {
    const sums = old.slots.filter((s) => s.name === 'USD');
    return FROM_CASH.test(text) && old.slots.length === 1 && sums.length === 1 ? `If I spend ${sums[0].fill} do I have enough cash?` : null;
  }
  if (FROM_THAT.test(text)) return null;
  const said = now.text.replace(/[?!.,;:…]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  const syms = old.slots.filter((s) => s.kind === 'SYM');
  // Only where the question is about several holdings: after one about a single holding it may well be a trade.
  if (SWAP.test(said) && syms.length > 1 && now.slots.length === 2) {
    const [a, b] = now.slots; const out = syms.find((s) => s.value === a.value) ?? syms.find((s) => s.value === b.value);
    const into = out?.value === a.value ? b : a;
    if (!out || syms.some((s) => s.value === into.value)) return null;
    return old.slots.reduce((q, s) => (s.shown.startsWith('{') ? q.replace(s.shown, s === out ? into.value : s.kind === 'SYM' ? s.value : s.fill) : q), old.text);
  }
  const move = said.match(MOVE);
  if (move) {
    // Only within a "what if" about one holding: "falls to 200" alone could be about the account.
    const of = now.slots.find((s) => s.kind === 'SYM') ?? (syms.length === 1 ? syms[0] : null);
    const n = now.slots.find((s) => s.kind === 'NUM');
    if (!of || !n || !/\bif\b/.test(old.text) || syms.length !== 1) return null;
    if (move[2] || /^(?:hit|reach|get|goes$|went$)/.test(move[1])) return n.name === 'PCT' ? null : `If ${of.value} goes to $${n.value} how much do I make?`;
    const had = old.slots.find((s) => s.kind === 'NUM');
    if (n.name !== 'PCT' && !(n.name === 'N' && had?.name === 'PCT')) return null;
    return `If ${of.value} ${/^(?:drop|fall|fell|goes down|went down|down)/.test(move[1]) ? 'drops' : 'goes up'} ${n.value}% what happens to my account?`;
  }
  if (now.slots.length !== 1) return null;
  // "And Disney" after "if I sold all my Coke": as well, or instead?
  if (now.slots[0].kind === 'SYM' && /^(?:(?:so|ok|okay) )*(?:and|plus)\b/.test(said) && /\b(?:sell|sold|buy|bought|together|combined|swap|split)\b/.test(old.text)) return null;
  const [s] = now.slots;
  const at = said.indexOf(s.shown);
  if (at < 0 || !LEAD.test(said.slice(0, at)) || !TAIL.test(said.slice(at + s.shown.length))) return null;
  const spots = old.slots.filter((x) => x.kind === s.kind && (s.kind !== 'NUM' || x.name === s.name || s.name === 'N'));
  if (spots.length !== 1 || String(spots[0].value) === String(s.value)) return null;
  const [spot] = spots;
  // "Two weeks ago" after "last week" could be a week or a day, and "since last buy" is of what?
  if (s.kind === 'TIME' && (/\blast (?:buy|sale|trade|time)\b/i.test(s.fill) || (s.time?.kind ?? '') !== (spot.time?.kind ?? ''))) return null;
  let fill = s.kind === 'SYM' ? s.value : s.fill;
  // "If Tesla doubled", "and if Bitcoin did too": both.
  if (s.kind === 'SYM' && /\bif\b/.test(old.text) && /\b(?:too|as well|also)\b/.test(said)) fill = `${spot.value} and ${s.value}`;
  if (s.kind === 'NUM' && s.name === 'N' && s.num?.unit !== 'x') fill = spot.name === 'PCT' ? `${s.value}%` : spot.name === 'USD' ? `$${s.value}` : fill;
  if (s.kind === 'TIME' && !DATED.test(fill)) fill = `${/\d/.test(fill) && !/^\d{4}$/.test(fill) ? 'on' : 'in'} ${fill}`;
  // Everything else stays word for word.
  const parts = old.text.split(spot.shown);
  if (parts.length !== 2) return null;
  const back = (t) => old.slots.reduce((q, x) => (x === spot || !x.shown.startsWith('{') ? q : q.replace(x.shown, x.kind === 'SYM' ? x.value : x.fill)), t);
  // "AAPL?", then "MSFT": the one before was itself a piece of something.
  if (!/[a-z]{2}/i.test(`${parts[0]} ${parts[1]}`.replace(/\b(?:in|on|the|for|and|what|about|how|or)\b/gi, ''))) return null;
  return `${back(parts[0])}${fill}${back(parts[1])}`.replace(/\s+/g, ' ').trim();
}

/** "Yay", "wow ok": said to the answer, and no question. */
export const REACTION = /^\W*(?:(?:oh|ah|haha|lol|wow|ok|okay|yes|no|so|well)\W+)*(?:yay+|nice|cool|great|wow|lol|lmao|haha+|hm+|ugh|damn|omg|sweet|awesome|good|ok|okay|phew|yikes|oof|woo+h?o*|hooray|perfect|got it|i see|makes sense|fair enough|not bad|too bad|sad|ouch|excellent|amazing|brilliant|lovely|wonderful)(?: (?:then|ok|good|one|stuff|lol|haha|man|bro|to know))?\W*$/i;
/** A form of asking: a question mark, a word that asks, or a verb before its subject. */
const ASKS = /\?|(?:^|[.!;:])\W*(?:(?:and|ok|okay|so|hi|hello|hey|please|well|now|but|or|yo)\W+)*(?:how|hows|what|whats|which|when|where|who|whos|why|did|do|does|am|is|are|was|were|have|has|can|could|would|will|should|show|list|give|gimme|tell|if|any|total|name|find|calc|compare|see|check|let)\b|\b(?:how (?:much|many)|what|which|when|tell me|show me|want to (?:know|see)|how \w+ (?:is|are|was)|(?:did|do|am|have) (?:i|we)|is this|who won)\b/i;
const DEED = /\b(?:got|had|was|were|went|turned|rained|ran|ate|worked|broke|moved|lost|paid|spent|cost|charged|made|watched|slept|finished|done|raised|won|came|took|left|is|are|gave|met|saw|called|started|quit|visited|fixed)\b/i;
/** What makes a statement one about an account after all: "lost money on it", "the dividend came". */
const MONEY = /\b(?:accounts?|portfolio|stocks?|shares?|money|cash|dividends?|divs?|deposit\w*|withdr\w+|gains?|loss(?:es)?|profits?|invest\w*|markets?|funds?|etfs?|crypto|coins?|bought|sold|buy|sell|cover|afford|positions?|holdings?|interest|trades?|earnings|basis|average|avg|balance|worth|ticker|yield|fees?|commissions?|income|return\w*|statement|need|want|costs? of|both|together)\b/i;
/** Words that say nothing either way. */
const CHAT = /^(?:lol|lmao+|omg|bro|dude|tho|though|hm+|nah|yeah|yes|no|ok|okay|like|just|so|wow|ugh|haha+|sorry|please|well|way|right|maybe|also|too|then|now|oh|man|really|very|pretty|kinda|sorta|finally|still|out|up|off|on|it|its|some|something)$/i;
/**
 * "Got my hair done today", "my boss was down today": a statement about something
 * else, whatever day or sum is in it. `read` is readQuestion's reading of it.
 */
export function remark(text, read) {
  if (ASKS.test(text) || !DEED.test(text) || MONEY.test(text) || read.syms.length || read.groups.length) return false;
  return read.unknown.some((w) => w.length > 2 && !CHAT.test(w));
}
/** A time told by the question before: "in that time", "since then", "price then". */
export const THAT_TIME = /\b(?:that|the same|this same) (?:time|period|stretch|day|date|week|month|year|quarter|window|span)\b|\b(?:since|by|back|until) then\b|\b(?:was|were|did|had|price|cost)\b.*\bthen\W*$|\bin between\b|\bat the time\b/i;
/** The one holding in other words: "the whole position". */
export const POSITION = /\b(?:the|this|that|my)? ?(?:whole|entire|full|total) (?:position|stake|holding)\b|\b(?:this|that|the) (?:position|stake|stock|share|company|coin)\b/i;
/** Words that stand for the one holding just spoken of. "That" by itself may be a sum or an answer, so it isn't one of them. */
const HOLDING = /\b(?:(?:that|this|the) (?:one|stock|share|holding|position|company|coin|etf|fund)|(?:the|my)? ?(?:whole|entire|full) position|it)(?!['’]?(?:s|ll|d)\b)\b/i;
const ITS = /\bits\b(?! (?:been|a|an|the|not|just|like|up|down)\b)/i;
/** "It" that stands for nothing: "is it true", "how is it going", "does it matter". */
const EMPTY = /\b(?:is|was|does|did|would|will|can|could|should|has) it (?:possible|true|normal|ok|okay|good|bad|better|worth it|matter|too|safe|time|work|mean|take|look|make sense|sound|count|include|been)\b|\b(?:how(?:'s| is) it going|that's it|thats it|sorry|i mean|it (?:seems|looks like|says|said|depends|means)|make it|made it|worth it|do it|did it all|keep it up|hit it|(?:put|add|move|invest|split|take|use|spend|throw|reinvest) it)\b/i;
/** "That day", "then": the day the last answer named. */
const DAY = /\b(?:on |at |by )?(?:that|the same|this) (?:day|date|time|point)\b|(?<=\b(?:was|were|did|had|cost)\b.*)\bthen(?=\W*$)|\bback then\b/i;
const SINCE = /\bsince (?:then|that (?:day|date|time|point)|it)\b/i;
/** A stretch of time and no day: "in that time", "over the same period". */
const SPAN = /\b(?:in|over|during|for|within|through) (?:that|the same|this) (?:time|period|stretch|span|window)\b|\bthe same time\b|\bthat (?:month|week|year|quarter)\b/i;
const VERSUS = /^\W*(?:(?:and|so|ok) )*(?:was|is) (.+?) (?:any )?(better|worse)\W*$/i;
const PRICE_THEN = /^\W*(?:and |so |ok )*(?:(?:the|its|share|what was the|what was its) )*price (?:then|that day|on that day|at the time|back then)\W*$|^\W*(?:and |so )*what (?:was|did) (?:it|the price|the share|a share|one share)(?: (?:at|cost|be))? (?:then|that day|on that day|back then|at the time)\W*$/i;
/** "What drove it?", "why?", after an answer about one day. */
const CAUSE = /^\W*(?:(?:and|ok|okay|so|wow|oh)\W+)*(?:what (?:drove|caused|moved|made|did|was behind|led to|pushed) (?:it|that)(?: (?:up|down|happen|day|move|drop|jump|gain|loss))?|why(?: (?:is|was) (?:it|that))?|what happened(?: (?:then|there|that day|on that day))?|which (?:one|holding|stock|share)s? (?:drove|caused|moved|did|made|was behind) (?:it|that|most of (?:it|that)))\W*$/i;
/** "I had it", "the last one": said of the question itself, or of more than one. */
const MANY = /\b(?:them|those|these|they|both|each|all of (?:it|them)|the (?:two|other|others|rest)|another|else|instead)\b/i;

/**
 * The whole question when a word points at what the last answer named: its one
 * holding ("how much of it do I have"), or its day ("what drove it?", after the
 * best day). `memory` is what calc-frame.js keeps of that answer. Null when
 * nothing is pointed at, or it could be more than one thing.
 */
export function pointed(text, memory, book) {
  if (!memory?.text || memory.lost || memory.missed || memory.gap || memory.answered === false) return null;
  const said = plain(text);
  const now = slotsOf(said, book);
  if (now.blocked || now.odd.length) return null;
  const has = now.slots.some((s) => s.kind === 'TIME');
  const named = now.slots.some((s) => s.kind === 'SYM' || s.kind === 'GROUP');
  const of = memory.sym ?? (memory.syms?.length === 1 ? memory.syms[0] : null);
  // "Was yesterday better?", after a question about today: than today, and in that order, so that yes and no are right.
  const versus = !named && said.match(VERSUS);
  if (versus && has) {
    const times = slotsOf(memory.text, book).slots.filter((s) => s.kind === 'TIME');
    if (!of && times.length === 1 && times[0].fill.toLowerCase() !== versus[1].toLowerCase()) return { q: `was ${versus[1]} ${versus[2]} than ${times[0].fill}`, by: 'versus' };
    return null;
  }
  if (memory.day && !has && !SPAN.test(said)) {
    // "Up since then?" after a buy is about that buy; after anything else, since that day.
    if (SINCE.test(said)) {
      if (of && !named && /\b(?:buy|bought)\b/i.test(memory.text) && /\b(?:up|down|gone|go|went|grown|moved|done|doing)\b/i.test(said) && !MANY.test(said)) return { q: `Is my last ${of} buy up?`, by: 'lot', of };
      return { q: said.replace(SINCE, `since ${memory.day}`), by: 'day' };
    }
    // After a buy it is what was paid, and not the day's price.
    if (of && !named && PRICE_THEN.test(said)) return /\b(?:buy|bought)\b/i.test(memory.text) ? { q: `When did I last buy ${of}?`, by: 'lot', of } : { q: `What was the price of ${of} on ${memory.day}?`, by: 'day' };
    if (CAUSE.test(said)) return { q: `What moved my account on ${memory.day}?`, by: 'day' };
    if (DAY.test(said) && !MANY.test(said)) { const q = said.replace(DAY, `on ${memory.day}`); return { q, by: 'day' }; }
  }
  if (named) return null;
  const one = memory.sym ?? (memory.syms?.length === 1 ? memory.syms[0] : !memory.syms?.length && memory.list?.length === 1 ? memory.list[0] : null);
  if (!one || MANY.test(said) || EMPTY.test(said) || DAY.test(said)) return null;
  const spots = said.match(new RegExp(HOLDING.source, 'gi')) ?? [];
  const its = ITS.test(said);
  if (spots.length + (its ? 1 : 0) !== 1) return null;
  return { q: its ? said.replace(ITS, `${one}'s`) : said.replace(HOLDING, one), by: 'holding', of: one };
}
