// What people add around a money question that isn't part of it: who asks, what
// it's for, how they feel ("my wife wants to know", "for college", "I'm
// nervous"), and where a sum comes from ("grandma sent 250").
//
// Something is only left out when every word in it is on the lists below: one
// word that isn't (a number, a holding, a group, a period, a concept, a "not")
// and it stays, so the question is declined as before. Only questions that
// could not be answered are tried again this way, and the answer says what was
// left out. Pure functions, no browser APIs.

const set = (s) => new Set(s.split(/\s+/));

const PEOPLE = set(`grandma grandpa grandmother grandfather granny nana mom mum mommy mother dad daddy father parents wife husband spouse partner therapist doctor girlfriend boyfriend fiance fiancee
  son sons daughter daughters kid kids child children baby grandkids grandson granddaughter grandchildren niece nephew brother sister sibling uncle aunt cousin friend friends buddy boss coworker accountant advisor adviser neighbor neighbour family roommate inlaws stepson stepdaughter hubby`);
const PURPOSES = set(`college school tuition university education retirement retire retiring retired wedding honeymoon vacation trip travel travelling traveling house home car boat truck condo apartment kitchen roof renovation remodel
  downpayment emergency gifts gift present surprise fun hobby nursery adoption graduation move moving records notes budget budgeting curiosity spreadsheet`);
const FEELINGS = set(`worried worry worrying nervous scared afraid anxious excited happy sad curious confused bored stressed stressing panicking panic tired dumb stupid silly noob newbie beginner rookie clueless sorry honest freaking wild insane hate love embarrassed proud frustrated annoyed
  asked asking wants wondering wonders`);
/** Words that join the ones above, and say nothing by themselves. */
const JOIN = set(`i i'm im i've ive am is are was be been my our the a an to of so just really very kinda kind sort pretty bit little about it it's its this that all for and because cause cuz bc want wants wanna need needs know keep keeps me us you he she they him her his their says said tell told thinking think
  trying try help here question questions with new in on at will would like hope hoping saving save planning plan paying pay going get getting have has soon someday sometime one day lot also always who guys stuff things thing feel feeling feels gonna work office home`);
const FIXED = /^(?:(?:i'?m |i am )?(?:not (?:really |quite |too )?sure (?:how|if|what) (?:this|it|that|any of this|i'm doing|im doing|to ask)(?: works?| even works?| is right| right)?|(?:i have |i've )?no (?:idea|clue)(?: what i'?m doing| how (?:this|it) works| about (?:this|any of this))?|(?:very |pretty |kinda |totally |brand )?new(?: (?:to|at) (?:this|all this|investing|stocks|it|the app))?|first time (?:here|asking|using this|doing this)|bear with me|help me out(?: here)?|i don'?t (?:get|understand) (?:this|any of this)(?: stuff)?|quick (?:one|q|question)|not (?:trying|wanting|meaning) to be \w+|no offense|not gonna lie|one more(?: thing| question)?|last one|(?:i know )?this (?:is|might be|may be) (?:a )?(?:dumb|silly|stupid|weird|basic)(?: question)?|don'?t (?:laugh|judge)(?: me)?|long story|asking for a friend|(?:i )?hope (?:that|this) makes sense|does that make sense|not a big deal|no big deal|(?:just )?(?:being )?(?:nosy|nosey)))$/;
const BIG_BUY = /\b(?:buy|buying|bought|get|getting|purchase|purchasing|pay for|paying for|fix|fixing) (?:(?:a|an|our|my|the|some)(?: (?:first|new|bigger|used|second))? )?(house|home|car|boat|truck|condo|apartment|kitchen|roof|gifts?|presents?)\b/g;

const clean = (s) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[?.!,;:"()]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Whether a piece of text only says who, what for or how they feel. */
export function isAside(piece) {
  const s = clean(piece).replace(BIG_BUY, '$1');
  if (!s) return false;
  if (FIXED.test(s)) return true;
  let kind = false;
  const ws = s.split(' ');
  for (const [i, w] of ws.entries()) {
    const owner = w.match(/^([a-z]+)'s$/)?.[1];
    if (owner && PEOPLE.has(owner)) { if (!PURPOSES.has(ws[i + 1] ?? '')) return false; kind = true; continue; }
    if (PEOPLE.has(w) || PURPOSES.has(w) || FEELINGS.has(w)) { kind = true; continue; }
    if (/^(?:fund|expenses|costs|savings|purposes|reasons|planning)$/.test(w) && PURPOSES.has(ws[i - 1] ?? '')) continue;
    if (w === 'down' && ws[i + 1] === 'payment') { kind = true; continue; }
    if (w === 'payment' && ws[i - 1] === 'down') continue;
    if (w === 'rainy' && ws[i + 1] === 'day') { kind = true; continue; }
    if (!JOIN.has(w)) return false;
  }
  return kind;
}

const ASKS = "(?:how|what|whats|what's|which|when|whens|who|am|is|are|do|does|did|has|have|was|can|could|if|show|list)\\b";
/** What a question that would change with its purpose looks like: "enough for a house", "on track for retirement". */
const MATTERS = /\b(?:on track|ready|enough|need|needs|should|goal|goals|target|targets|afford|able|too much|set aside|earmarked)\b/i;
/** Money already given or kept for something: "how much did I put in for college" may mean only that part. */
const EARMARKED = /\b(?:have|had|did|put in|saved?|spent|deposit\w*|contribut\w*|withdr\w*|paid)\b/i;
const SUPPOSES = /\b(?:if|can|could|would|will|if i|suppose|at \d[\d.]*\s?%)\b/i;

const NUMBER = '(\\$?\\d[\\d,]*(?:\\.\\d+)?k?)';
const WINDFALL = '(?:(?:birthday|christmas|holiday|work|year[- ]end|tax|wedding|graduation) )?(?:gift|bonus|refund|paycheck|check|cheque|inheritance|windfall|settlement|rebate|present|birthday money|tip)';
const dollars = (n) => (n.startsWith('$') ? n : `$${n}`);
const who = '(?:my |our |the |his |her )*[a-z]+(?:(?: and| &)(?: my| our)? [a-z]+)?';
const SOURCE = new RegExp(`^\\W*(?:(?:${who})(?: just| recently)? (?:sent|gave|gifted|wired|venmoed|zelled|mailed|lent|handed|left|is sending|is giving)(?: me| us)?|(?:i|we)?(?:'ve|'m)?(?: just| recently| finally)*(?: ?(?:got paid|got|received|found|won|inherited|earned|saved(?: up)?|have(?: an extra)?|had|getting)))(?: about| around| a| an| another)* ${NUMBER}(?: dollars| bucks)?((?: ${WINDFALL})?)((?: (?:from|for) [a-z' ]+?)?)(?:\\s*[,;.!]+| and| so| -)*\\s+(?=${ASKS}|if\\b)`, 'i');
const giver = (s) => { const m = s.match(new RegExp(`^\\W*((?:my |our |the )*)([a-z]+)(?:(?: and| &)(?: my| our)? ([a-z]+))? (?:just |recently )?(?:sent|gave|gifted|wired|venmoed|zelled|mailed|lent|handed|left|is sending|is giving)`, 'i')); return m ? [m[2], m[3]].filter(Boolean).every((w) => PEOPLE.has(w.toLowerCase())) : null; };

/** "What can I buy in VOO", "how many shares of SCHD is that": a sum named before, turned into shares. */
function withSum(rest, n) {
  const r = rest.replace(/[?.!\s]+$/, '');
  let m;
  if ((m = r.match(/^(?:what|how much|how many(?: shares)?) (?:can|could|would) i (?:buy|get|afford) (?:in|of|with (?:it|that) in|worth of) (.+?)(?: (?:with|for) (?:it|that|this))?$/i))) return `how much ${m[1]} can i buy with ${n}`;
  if ((m = r.match(/^how (?:much|many)(?: shares)?(?: of)? (.+?) (?:(?:can|could|would) i (?:buy|get|afford)|(?:is|would) that(?: be)?|(?:does|would|will|can) (?:that|it|this) (?:buy|get)(?: me)?)(?: (?:with|for) (?:it|that|this))?$/i))) return `how much ${m[1]} can i buy with ${n}`;
  if ((m = r.match(/^how (?:much|many)(?: shares)?(?: of)? ([a-z.$&]+)$/i))) return `how much ${m[1]} can i buy with ${n}`;
  if ((m = r.match(/^((?:what )?if i (?:put|invest|throw|stick|dump)) (?:it|that|this|them)(?: all)? (.+)$/i))) return `${m[1]} ${n} ${m[2]}`;
  if ((m = r.match(/^(?:can|could) i (?:buy|get|afford) (.+?)(?: with (?:it|that|this))?$/i))) return `can i buy ${m[1]} with ${n}`;
  return null;
}

/**
 * The question without its side remarks: { text, left: [what was left out],
 * maybe }, or null when there are none that are safe to leave out. maybe: the
 * remark could narrow the question, so only offer the shorter one, don't answer it.
 */
export function withoutAsides(text) {
  let s = String(text).replace(/\s+/g, ' ').trim();
  const left = [];
  let maybe = false;
  const m = s.match(SOURCE);
  if (m && giver(m[0]) !== false && (!m[3] || isAside(m[3]))) {
    const t = withSum(s.slice(m[0].length), dollars(m[1]));
    if (t) { s = t; left.push(m[0].replace(/[\s,;.!-]+$/, '').replace(/ (?:and|so)$/i, '').trim()); }
  }
  // "A $2,000 gift", "a gift of $2,000": the amount is what counts.
  s = s.replace(new RegExp(`\\b(?:a |an |my |the |her |his )?${NUMBER} (${WINDFALL})\\b(?! (?:from|of|today|this|last))`, 'i'), (_, n, w) => { left.push(w); return dollars(n); })
    .replace(new RegExp(`\\b(?:a |an |my |the |her |his )?(${WINDFALL}) of ${NUMBER}`, 'i'), (_, w, n) => { left.push(w); return dollars(n); });
  // Whole clauses, wherever they stand.
  const parts = s.split(/((?:\s*(?:,(?!\d)|[;:!?])+|\s*\.(?=\s|$)|\s+-+)\s*|\s+but\s+)/i);
  const kept = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i].trim() && isAside(parts[i])) left.push(parts[i].trim());
    else if (parts[i].trim()) kept.push(`${parts[i].trim()}${parts[i + 1] && i + 2 < parts.length ? parts[i + 1].replace(/\s+but\s+/i, ', ') : ''}`);
  }
  if (!kept.length) return null;
  s = kept.join(kept.length > 1 ? ' ' : '').replace(/\s+/g, ' ').replace(/[\s,;:-]+$/, '').trim();
  // At the front without a comma: "my dad asked how much tesla I own".
  const words = s.split(' ');
  for (let n = Math.min(12, words.length - 2); n >= 2; n--) {
    const head = words.slice(0, n).join(' ');
    const rest = words.slice(n).join(' ');
    // "My nephew wants to know if I own Tesla" asks; it doesn't suppose.
    const whether = /^(?:if|whether) /i.test(rest) && /\b(?:know|asked|asking|asks|wondering|wonders)$/i.test(head);
    if (whether && isAside(head)) { left.push(head); s = `tell me ${rest}`; break; }
    if (new RegExp(`^${ASKS}`, 'i').test(rest) && isAside(head) && !/^(?:what|how|which|when|if|is|are|do|does|did|can|will)\b/i.test(head)) { left.push(head); s = rest; break; }
  }
  // At the end: "for college", "because I'm retiring".
  const tail = s.match(/^(.*\S)\s+((?:for|because|cause|cuz|bc|towards?|to (?:pay for|help(?: with)?|fund|cover)|so (?:that )?i can|so (?:my|our)) (?:\S+ ?){1,8}?)[?.!\s]*$/i);
  if (tail) {
    // The longest end that is all side remark.
    let best = null;
    for (const at of [...s.matchAll(/\s(?=(?:for|because|cause|cuz|bc|towards?|to (?:pay for|help|fund|cover)|so (?:that )?i can|so (?:my|our))\b)/gi)]) {
      const end = s.slice(at.index).trim();
      if (isAside(end) && end.split(' ').length >= 2) { best = [s.slice(0, at.index).trim(), end.replace(/[?.!\s]+$/, '')]; break; }
    }
    if (best) {
      [s] = best; left.push(best[1]);
      if (/^(?:for|towards?|to)\b/i.test(best[1]) && EARMARKED.test(s) && !SUPPOSES.test(s)) maybe = true;
    }
  }
  if (!left.length || !s || MATTERS.test(s)) return null;
  return { text: s, left, maybe };
}
