// Someone asking for the person whose account this is: "how much does he have",
// "Dad wants to know what Apple was when he bought". The calculator only sees
// one account, so the owner is "I" to it, whoever types. Someone else's account
// ("my wife's account") isn't here, and that has to be said, not answered.
// Pure functions, no browser APIs.

const KIN = 'dad|daddy|father|mom|mum|mommy|mummy|mother|grandpa|grandma|grandfather|grandmother|gramps|granny|nana|papa|husband|wife|son|daughter|brother|sister|uncle|aunt|father-in-law|mother-in-law|partner|parents|folks';
const FRIENDS = 'grandson|granddaughter|friend|roommate|neighbou?r|colleague|coworker|boss|cousin|nephew|niece|buddy';
const WHO = `(?:(?:my |our |the )?(?:${KIN}))`;
const SAYS = '(?:wants? (?:me )?to (?:know|see|check|find out|ask)|wanted to (?:know|see)|would like to (?:know|see)|\'d like to (?:know|see)|is (?:asking|wondering)|\'s (?:asking|wondering)|are (?:asking|wondering)|asks|asked|wonders|was wondering|is curious|needs to know)(?: me)?(?: about)?';
const LEAD = new RegExp(`^\\W*(?:(?:so|ok|okay|and|hi|hello),? )?(?:${WHO}|he|she|they) ${SAYS}[,:]? (?=\\S)`, 'i');
/** Another person's account, by name: "my wife's account", "my son's portfolio". */
const OTHERS = new RegExp(`\\b(?:my|our|his|her|their|the) (?:${KIN}|${FRIENDS}|kids?|child|children|boyfriend|girlfriend|fiancee?|spouse)(?:'s|s'?) (?:own )?(?:robinhood|brokerage|account|accounts|portfolio|stocks|shares|holdings|balance|investments|money)\\b|\\b(?:his|her|their) own (?:account|portfolio|robinhood)\\b|\\bsomeone else's (?:account|portfolio)\\b|\\b(?:my|our) (?:${KIN}|${FRIENDS}) (?:has|owns|holds|bought) (?:\\$?\\d|some|a few)|\\bcombined (?:net worth|balance|total|portfolio)\\b`, 'i');
const FIRST = /\b(?:i|i'm|im|i've|ive|i'd|i'll|my|mine|me|we|our|us)\b/i;
const THIRD = /\b(?:he|she|him|his|her|hers|he's|she's|hes|shes|he'd|she'd|he'll|she'll)\b/i;
const THEY = /\b(?:they|their|theirs|they're|they've)\b/i;

const RULES = [
  [/\b(?:he|she)(?:'s|s) (?=(?:got|made|lost|had|been|bought|sold|put|paid|earned|gained|received|taken|deposited|invested|gotten|spent)\b)/gi, "i've "],
  [/\b(?:he|she)(?:'s|s)\b/gi, "i'm"], [/\b(?:he|she)'d\b/gi, "i'd"], [/\b(?:he|she)'ll\b/gi, "i'll"],
  [/\b(?:is|are) (?:he|she|they)\b/gi, 'am i'], [/\bwere they\b/gi, 'was i'], [/\b(?:does|do) (?:he|she|they)\b/gi, 'do i'], [/\b(?:has|have) (?:he|she|they)\b/gi, 'have i'],
  [/\b(?:he|she|they) (?:is|are)\b/gi, "i'm"], [/\b(?:he|she|they) (?:has|have)\b/gi, 'i have'], [/\b(?:he|she) does\b/gi, 'i do'], [/\bthey were\b/gi, 'i was'],
  [/\b(?:he|she) (owns|holds|gets|makes|needs|wants|takes|sells|buys|puts|adds|loses|keeps|pays|earns|receives|deposits|withdraws|invests)\b/gi, (_, v) => `i ${v.replace(/s$/i, '')}`],
  [/\b(?:he|she|they)\b/gi, 'i'], [/\bhimself|herself|themselves\b/gi, 'myself'], [/\b(?:his|their)\b/gi, 'my'], [/\b(?:hers|theirs)\b/gi, 'mine'], [/\bhim|them\b/gi, 'me'],
  [/\bher\b(?= (?:account|portfolio|stocks?|shares|holdings?|cash|balance|dividends?|money|gains?|losses|etfs?|funds?|crypto|average|cost|deposits?|total|last|biggest|largest|best|worst|top|[A-Z]))/g, 'my'], [/\bher\b/gi, 'me'],
];

/**
 * The question as the owner would ask it: { text, as } where `as` is the word
 * that was read as the owner; { other: true } when it is about someone else's
 * account; null when it needs no change, or when it isn't clear whose it is.
 */
export function asOwner(text) {
  let s = String(text ?? '').replace(/[\u2018\u2019]/g, "'").trim();
  if (OTHERS.test(s)) return { other: true };
  // "Did he do it" asks who did something, not what the owner's account did.
  if (/^\W*(?:did|was|is|has) (?:he|she|they|that|it) (?:do|make|done|made|did)?\s*(?:it|that|this|him|her|them)?\W*$/i.test(s)) return null;
  const m = s.match(LEAD);
  if (m) s = s.slice(m[0].length);
  // "Dad", "my mother" as the one the question is about: "how much does dad have".
  const kin = new RegExp(`\\b(does|did|has|is|was|do|have|are|can|could|will|would) ${WHO}\\b(?!'s)`, 'i');
  const named = s.match(kin);
  const third = THIRD.test(s) || (THEY.test(s) && (!!m || new RegExp(`\\b(?:${KIN})\\b`, 'i').test(text)));
  if (!named && !third) return null;
  // "What did my brother make": his account, not this one. A partner or a parent may well be who it belongs to.
  if (named && !m && new RegExp(`\\b(?:my |our |the )(?:son|daughter|brother|sister|uncle|aunt|${FRIENDS})\\b`, 'i').test(named[0])) return { other: true };
  if (named && !third && /\b(?:in|into|to|on) this account\b/i.test(s)) return null;
  const rest = s.replace(new RegExp(WHO, 'gi'), ' ');
  // "He" next to "I": two people, and the account is the one who asks's.
  if ((third || named) && FIRST.test(rest)) return null;
  if (!m && !named && new RegExp(`\\b(?:${FRIENDS})\\b`, 'i').test(s)) return null;
  const as = m?.[0].trim().split(/\s/).slice(0, 1)[0] ?? named?.[0].split(' ').slice(1).join(' ') ?? s.match(THIRD)?.[0] ?? 'they';
  if (named) s = s.replace(kin, (_, v) => `${{ does: 'do', has: 'have', is: 'am', are: 'am' }[v.toLowerCase()] ?? v} i`);
  // "He says he sold it": what he says is what is asked about.
  s = s.replace(/^\W*(?:he|she|they)(?:'s)? (?:says|thinks|said|swears|believes|figures)(?: that)? (?=(?:he|she|they|his|her|their|it)\b)/i, '');
  // "He" about "them" would be the holdings, not the person.
  for (const [re, to] of RULES) s = s.replace(re.source.includes('him|them') ? /\bhim\b/gi : re, to);
  return s && s !== text ? { text: s, as } : null;
}
