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
