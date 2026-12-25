// "Did you mean": for a question that was declined, at most three questions in
// plain words that can be answered, for the person to pick from. Only when the
// rest of the question makes one clear calculation: a word that isn't known is
// taken out, an amount is read each way, a name is spelled as a ticker. Nothing
// here is an answer: the question stays declined until one is tapped. Pure functions.

import { readQuestion } from './calc-read.js';

/** Words that aren't known, but turn a question around: taking one out would ask the opposite. */
const TURNS = /^(?:unless|without|hardly|barely|neither|nor|nobody|nothing|lack|instead|before|after|until|otherwise|excluding|avoid|stop|prevent|opposite|versus|only|just)$/i;
const NOTHING = new Set(['TIME', 'IT', 'POINTER', 'HOWMUCH', 'HOWMANY', 'WHICH', 'WHEN', 'HOWTO', 'UNKNOWN', 'UNCLEAR', 'ALL', 'IF', 'NUM', 'WHERE', 'TOTAL']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A question as a person would write it: "how much nvda do i have" -> "How much NVDA do I have?" */
function written(s, q) {
  let t = s.replace(/\s+/g, ' ').replace(/\s+([?.,!])/g, '$1').replace(/[\s?.,!;:]+$/, '').trim().replace(/\bi\b/g, 'I').replace(/\bi'(m|ve|d|ll)\b/g, "I'$1").replace(/^(what|how|when)s\b/i, "$1's");
  for (const x of q.syms) if (x.low === x.symbol.toLowerCase()) t = t.replace(new RegExp(`(?<![\\w$])${esc(x.text)}(?![\\w])`, 'i'), x.symbol);
  return `${t[0].toUpperCase()}${t.slice(1)}?`;
}
/** Small words left hanging once a word is gone: "my balance on the", "a in NVDA". */
const tidy = (s) => {
  let t = s.replace(/\s+/g, ' ').trim();
  for (let was; was !== t;) { was = t; t = t.replace(/[\s,]+(?:of|in|on|at|to|for|from|by|with|the|a|an|my|and|or|is|are|than|vs|like|as|about|so|but|very)(?=\s*[?.!,]*$)/i, '').replace(/\b(?:a|an|the) (?=(?:in|on|of|for|from|to|at|is|are|do|did|and)\b)/gi, '').replace(/^(?:and|or|so|but|of|for|on|in|with|to|the) (?=(?:how|what|which|when|am|is|are|do|did|my)\b)/i, '').trim(); }
  return t;
};

const without = (text, words) => { let s = text; for (const w of words) s = s.replace(new RegExp(`(?<![\\w$])${esc(w)}(?:'s)?(?![\\w])`, 'i'), ' '); return tidy(s); };

/** Questions the declined one may have meant, best first; each still has to be tried. */
function tries(part, text, q) {
  const out = [];
  const syms = q.syms;
  const [, few] = part.reason.match(/^“A few (days|weeks|months|years)”/) ?? [];
  if (few) return [3, 4, 5].map((n) => text.replace(/\b(last|past|previous) (?:few|several) (?=days|weeks|months|years)/i, `$1 ${n} `));
  // What you made, or when companies report.
  if (/^\W*(?:what(?:'s| is| are)? |whats |i need to know )?my earnings\W*$/i.test(text)) return ['how much am i up', 'how much income did i get this year', 'which of my holdings report earnings next'];
  if (part.code === 'unknown-words' || q.unknown.length) {
    const words = [...new Set(q.unknown)];
    const known = q.tokens.filter((t) => !NOTHING.has(t.tag) && t.tag !== 'NOT');
    if (words.length <= 2 && known.length >= 1 && known.length + 1 >= words.length && !words.some((w) => TURNS.test(w)) && !q.has('NOT', 'EXCEPT', 'SHOULD', 'HOWTO')) out.push(without(text, words));
    return out;
  }
  // "Buy TSLA with 200": dollars or shares.
  if (/\$[\d,.]+ or [\d,.]+ shares/.test(part.reason)) {
    const [, n] = text.match(/(?<![\w$.])(\d[\d,]*(?:\.\d+)?k?)\b(?!\s?%)/) ?? [];
    if (n) {
      const sym = syms[0]?.text;
      const plain = text.replace(new RegExp(`(?<![\\w$.])${esc(n)}\\b`), '#');
      const buying = sym && /\b(?:can|could) i (?:buy|get|afford)\b/i.test(text);
      out.push(plain.replace('#', `$${n}`));
      out.push(buying ? `can i buy ${n} shares of ${sym}` : plain.replace('#', `${n} shares`));
    }
    return out;
  }
  if (part.code === 'unclear') {
    const [, tick] = part.reason.match(/ticker\. Write \$([A-Z.]+) if/) ?? part.reason.match(/whether “[^”]+” is ([A-Z.]+)\. Write/) ?? [];
    if (tick) { const [, word] = part.reason.match(/whether “([^”]+)” is/) ?? []; if (word) out.push(text.replace(new RegExp(`\\b${esc(word)}\\b`, 'i'), `$$${tick}`)); }
    const [, list] = part.reason.match(/^You hold ([A-Z. and,]+)\. Which one/) ?? [];
    const both = list && q.tokens.find((t) => t.tag === 'UNCLEAR');
    if (both?.text) for (const s of list.split(/, | and /)) out.push(text.replace(new RegExp(`\\b${esc(both.text)}\\b`, 'i'), s));
    if (/company’s own results/.test(part.reason) && syms.length === 1) out.push(`how much am i up on ${syms[0].symbol}`, `how much did ${syms[0].symbol} pay me in dividends`);
    return out;
  }
  if (q.has('CLOSE') && syms.length === 1 && !q.time) out.push(`what was the price of ${syms[0].symbol} yesterday`, `what is the price of ${syms[0].symbol} now`);
  if (q.has('WHY') && part.code === 'not-in-data') out.push(syms.length === 1 ? `how is ${syms[0].symbol} doing` : 'what moved my account the most today');
  // "How do I see my balance": the number itself.
  if (q.has('HOWTO')) out.push(tidy(text.replace(/^.*?\b(?:how (?:do|can|would) i|how to|where (?:do|can) i) (?:get|see|check|view|find|look up|know|calculate|figure out|work out|tell)(?: out)?\b/i, 'what is ')).replace(/^what is (?=(?:how|what|which|when|if)\b)/i, ''));
  return out;
}

/**
 * part: a declined part. text: the question in plain words. ask(q): calculate()
 * without suggestions, with nothing remembered. maybe: a shorter question that
 * could be meant. Returns at most three questions, each of which has an answer.
 */
export function suggestionsFor(part, text, book, ask, maybe = null) {
  if (part.status !== 'declined' || part.need || part.code === 'advice' && !/use its help pages/.test(part.reason)) return [];
  const q = readQuestion(text, book);
  const out = [];
  const seen = new Set();
  for (const t of [...(maybe ? [maybe] : []), ...tries(part, text, q)]) {
    if (!t || t.toLowerCase() === text.toLowerCase()) continue;
    const said = written(t, readQuestion(t, book));
    const r = ask(said);
    if (r.status !== 'answered' || seen.has(said)) continue;
    seen.add(said); out.push(said);
    if (out.length === 3) break;
  }
  return out;
}
