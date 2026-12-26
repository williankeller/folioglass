// Small repairs to how a question is spelled, before any of it is read: names
// said as "the Schwab fund" or "S C H D", periods calc-time.js has no pattern
// for ("a fortnight", "December first"), numbers written the European way, and
// short words typed wrong. The rules and the matcher both read what comes out,
// so a wording only has to be known once. Pure functions, no browser APIs.

import { KNOWN_ETFS } from './portfolio.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = `(?:${MONTHS.map((m) => (m === 'may' ? m : `${m}|${m.slice(0, 3)}`)).join('|')}|sept)`;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty[- ]first', 'twenty[- ]second', 'twenty[- ]third', 'twenty[- ]fourth', 'twenty[- ]fifth', 'twenty[- ]sixth', 'twenty[- ]seventh', 'twenty[- ]eighth', 'twenty[- ]ninth', 'thirtieth', 'thirty[- ]first'];
const nthOf = (w) => ORDINALS.findIndex((o) => new RegExp(`^${o}$`, 'i').test(w)) + 1;
const ORD = `(?:${[...ORDINALS].reverse().join('|')})`;
const monthOf = (w) => MONTHS.findIndex((m) => m.slice(0, 3) === w.toLowerCase().slice(0, 3));
const LAST = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

/** Words too short, or too far off, for the spelling check in calc-read.js. */
const SPELLED = {
  year: 'yeer yaer yera yr\'s', years: 'yeers yaers', days: 'dayz dais dasy', day: 'dya', weeks: 'weaks wks', week: 'weak wk', month: 'mounth monht mnth', months: 'mounths monhts mnths', summer: 'sumer summr', since: 'sinse cince sicne sinc', how: 'hpw hwo hou hom', buying: 'bying buyin', power: 'powr', much: 'mutch muhc mcuh muc', there: 'thier ther', have: 'hav hvae ahve', would: 'wud wuld', could: 'cud cuold',
  what: 'wat waht wht', whats: 'wats wots', amount: 'amout ammount amoutn', whole: 'hole', worth: 'wurth worht', paid: 'payd payed', gain: 'gian', dollars: 'dolars dollers dollors', schwab: 'schawb schwabb shwab scwab schwb', vanguard: 'vangaurd vanguad', cash: 'cahs', total: 'totl toatl', bought: 'bougt bot', income: 'incom', fund: 'fnd', stock: 'stok stoc stick', stocks: 'stoks stocs', change: 'chg', account: 'accnt accout acount', yesterday: 'yday ystrday', dividends: 'divies', every: 'evry', did: 'did\'ve',
};
const FIX = new Map(Object.entries(SPELLED).flatMap(([right, wrong]) => wrong.split(' ').map((w) => [w, right])));
/** A word that is also right as it stands, unless it follows or precedes these. */
const ONLY = { weak: /\b(?:this|last|past|next|per) weak\b(?! \w)/i, hole: /\b(?:my|the) hole (?:thing|account|lot|portfolio|bunch)\b/i, stick: /\bstick\b(?! (?:to|with|it|around))/i, wat: /^\W*wat\b/i, ther: /\bin ther\b/i, bot: /\bi bot\b/i, hou: /^\W*hou\b/i, hom: /\bhom (?:much|many)\b/i, hav: /\bhav\b/i };

/** Short words typed wrong, put right. held: whether a word in capitals is a holding. */
export function spelt(s, held = () => false) {
  return s.replace(/[A-Za-z']+/g, (w) => { const low = w.toLowerCase(); const right = FIX.get(low); if (!right || (w === w.toUpperCase() && w.length > 1 && w.length < 5 && /[a-z]/.test(s)) || held(w.toUpperCase()) || (ONLY[low] && !ONLY[low].test(s))) return w; return /^[A-Z]/.test(w) ? right[0].toUpperCase() + right.slice(1) : right; });
}

/** What you hold that a fund maker's name can only mean: "the Schwab fund" with one Schwab fund. */
function makersFund(book, start) {
  const mine = book.symbols.filter((s) => start.test(s) && (book.held(s)?.kind === 'etf' || KNOWN_ETFS.has(s)));
  return mine.length === 1 ? mine[0] : null;
}

export function tidied(text, book) {
  let s = String(text ?? '').replace(/[\u2018\u2019]/g, "'");
  const was = s;
  // ---- Numbers ----
  s = s.replace(/\b(\d{1,3}(?:\.\d{3})+),(\d{2})(?!\d)/g, (_, a, b) => `${a.replace(/\./g, ',')}.${b}`).replace(/(?<![\d,.])0,(\d+)(?![\d,])/g, '0.$1');
  s = s.replace(/\bper cent\b/gi, 'percent').replace(/\b(\d+) pieces\b/gi, '$1 shares').replace(/\bpieces (?=of )/gi, 'shares ');
  s = s.replace(/\bcalendar (?=(?:year|month|quarter)\b)/gi, '').replace(/\b(interest\b.*?) on my savings\b(?! acc)/gi, '$1 on my cash');
  // "Since the summer" is since it ended, however the rest is written.
  s = s.replace(/\bsince (?:the |this )?summer(?: ended)?\b/gi, 'since Sep 1');
  // "I sold Tesla a couple of months ago": no day to look up.
  if (/\b(?:sold|bought)\b/i.test(s)) s = s.replace(/,? (?:about |around |like )?a (?:couple|few)(?: of)? (?:weeks|months) ago\b/gi, '');
  // ---- Names ----
  s = s.replace(/(?<![A-Za-z])(?:[A-Z] ){1,4}[A-Z](?![A-Za-z'])/g, (w) => { if (w.length === 3) return book.held(w.replace(' ', '')) && !/^[AI] /.test(w) ? w.replace(' ', '') : w; const t = w.replace(/ /g, ''); const hit = [t, t.slice(0, -1)].find((x) => x.length > 2 && (book.held(x) || KNOWN_ETFS.has(x))); return !hit ? w : hit === t ? t : `${hit} ${t.at(-1)}`; });
  s = s.replace(/\b(?:schawb|schwabb|shwab|scwab|schwb)\b/gi, 'schwab');
  if (/schwab/i.test(s) && !book.held('SCHW')) {
    const sym = makersFund(book, /^SCH[A-Z]$/);
    if (sym) s = s.replace(/\b(?:charles )?schwab(?:'s)?(?: (?:(?:us )?dividend )?(?:funds?|etfs?|one))\b(?! (?:account|balance))/gi, sym).replace(/(?<!\b(?:at|with|on|my|from|to|over|via|a) )\bschwab\b(?!'?s? ?(?:account|balance|app|login|brokerage|portfolio|bank|checking|savings|us|dividend))/gi, sym);
  }
  s = s.replace(/\breality income\b/gi, 'Realty Income').replace(/\bvee[- ]oh[- ]oh\b/gi, 'VOO').replace(/\b(?:the )?(?:company of the mouse|mouse house|house of mouse)\b/gi, 'Disney').replace(/\bthe (?=(?:nasdaq(?:[- ]100)?|s&p(?: 500)?|sp500) (?:fund|etf|one)\b)/gi, '').replace(/\b(nasdaq|s&p) one\b/gi, '$1 fund');
  s = s.replace(/\bmag(?:nificent)?[- ]?(?:7|seven)\b/gi, 'magnificent 7');
  s = s.replace(/\ball (?:two|three|four|five|\d{1,2}) (?:of )?(?=(?:my|the) )/gi, 'all ');
  // "All three combined", "the 12 holdings" with 12 of them: no number of anything.
  s = s.replace(/\ball (?:two|three|four|five|\d{1,2})(?: of (?:them|those|these))?(?= (?:combined|together|in all|added)\b|\W*$)/gi, 'all');
  s = s.replace(/\b(the|my|all|all my|of) (\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?=(?:holdings|positions|investments|names)\b)/gi, (w, a, n) => ((Number(n) || COUNT[n.toLowerCase()]) === book.symbols.length ? `${a === 'of' ? 'of my' : a} ` : w));
  // "My three ETFs", with three of them.
  s = s.replace(/\b(my|the|all my) (\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) (etfs|funds|stocks|individual stocks|coins)\b(?! (?:to|that will))/gi, (w, a, n, g) => { const kind = /etf|fund/i.test(g) ? 'etf' : /coin/i.test(g) ? 'crypto' : 'stock'; return (Number(n) || COUNT[n.toLowerCase()]) === book.symbols.filter((x) => book.held(x)?.kind === kind).length ? `${a} ${g}` : w; });
  s = s.replace(/^\W*(?:ok(?:ay)?,? )?(?:(?:just )?one more|another one|quick one|next one|last one)(?: thing| question| for you)?\s*[.,:!-]+\s+(?=\S+ \S)/i, '');
  // ---- Periods ----
  s = s.replace(/\b(?:the )?(?:last|past|previous) fortnight\b/gi, 'the last 2 weeks').replace(/\b(?:a|one) fortnight ago\b/gi, '2 weeks ago').replace(/\b(?:this|the|a) fortnight\b/gi, 'the last 2 weeks').replace(/\bfortnight\b/gi, '2 weeks');
  s = s.replace(new RegExp(`\\b(${MONTH}) (?:the )?(${ORD})(?=\\W*$|[,.?!]|\\s+(?:and|to|till|until|how|what|did|i|was|were|is|20\\d\\d|through|compared)\\b)`, 'gi'), (_, m, o) => `${m} ${nthOf(o)}`);
  s = s.replace(new RegExp(`\\bthe (${ORD}) of (${MONTH})\\b(?! (?:dividends?|deposits?|payments?))`, 'gi'), (_, o, m) => `${m} ${nthOf(o)}`);
  s = s.replace(new RegExp(`\\b((?:between|from)\\b.*?\\b(?:and|to|till|until|through) )(?:the )?(?:end|last day) of (${MONTH})\\b(?! \\d{1,2}\\b)`, 'gi'), (_, a, m) => `${a}${m} ${LAST[monthOf(m)]}`).replace(new RegExp(`\\b(between|from) (?:the )?(?:start|beginning) of (${MONTH})\\b(?! \\d{1,2}\\b)(?=.*\\b(?:and|to|till|until|through)\\b)`, 'gi'), '$1 $2 1');
  s = s.replace(new RegExp(`\\bsince (?:the )?(?:very )?(?:first week|beginning|start|1st) (?:of|in) (${MONTH})\\b`, 'gi'), (_, m) => `since the start of ${m}`);
  // "June, July and August": from the first to the last, when they follow each other.
  s = s.replace(new RegExp(`\\b(?:(?:in|over|during|for) )?(${MONTH})(?:, ?| )(${MONTH})(?:,? (?:and |& )?)(${MONTH})\\b`, 'gi'), (w, a, b, c) => { const [x, y, z] = [a, b, c].map(monthOf); return y === x + 1 && z === y + 1 ? `between ${a} and ${c}` : w; });
  // From the Thursday to the Sunday, of the last one that has been.
  s = s.replace(/\b(?:(?:on|over|during|for) )?(?:the )?thanksgiving (?:weekend|week)\b/gi, () => {
    const day = (y) => { const first = new Date(y, 10, 1).getDay(); return 1 + ((4 - first + 7) % 7) + 21; };
    const y = new Date(book.now).getFullYear();
    const year = new Date(y, 10, day(y)).getTime() > book.now ? y - 1 : y;
    const d = day(year);
    return `from ${d + 3 > 30 ? `Nov ${d} ${year} to Dec ${d - 27} ${year}` : `Nov ${d} ${year} to Nov ${d + 3} ${year}`}`;
  });
  // "Dividends from September 1", with no end to it: since then.
  s = s.replace(new RegExp(`\\b((?:dividends?|deposits?|deposited|interest|income|trades?|buys?|bought|sold|sales|made|make|gains?|gained|lost|earned|received|change[ds]?)\\b[^,.]*?) from (${MONTH} \\d{1,2}(?:st|nd|rd|th)?)(?: on(?:wards?)?)?(?=\\W*$)`, 'i'), '$1 since $2');
  // "What was my account at a week ago": worth.
  s = s.replace(/\b((?:what|where|how much) (?:was|is|were) (?:my|the) (?:account|portfolio|balance)) at (?=on\b|in\b|\d|a |the |yesterday|last|back)/gi, '$1 worth ').replace(/\bworth back (?=on|in)/gi, 'worth ');
  // ---- Words ----
  s = spelt(s, (w) => !!book.held(w));
  return s === was ? String(text ?? '') : s;
}
