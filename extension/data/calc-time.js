// Dates and periods in a question ("last month", "since Dec 3", "in the past
// 90 days", "next quarter") -> exact start and end times, in local time. The
// answer always shows the dates it used, so a different reading is visible.
// Pure functions, no browser APIs.

const DAY = 86400e3;
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTHS = Object.fromEntries(MONTH_NAMES.flatMap((m, i) => [[m, i], [m.slice(0, 3), i]]).concat([['sept', 8]]));
const WEEKDAYS = Object.fromEntries(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].flatMap((d, i) => [[d, i], [d.slice(0, 3), i]]).concat([['tues', 2], ['thurs', 4]]));
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, couple: 2, 'couple of': 2, 'a couple of': 2, 'a couple': 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, eighteen: 18, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90, hundred: 100, 'a hundred': 100, 'one hundred': 100 };
const UNITS = { d: 'day', w: 'week', wk: 'week', mo: 'month', qtr: 'quarter', y: 'year', yr: 'year' };
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4 };

const startOfDay = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const endOfDay = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1; };
const ymd = (y, m, d = 1) => new Date(y, m, d).getTime();

export const dateLabel = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Moves a date by whole days, weeks, months or years (clamped to the month's last day). */
export function shift(t, n, unit) {
  const d = new Date(t);
  if (unit === 'day') d.setDate(d.getDate() + n);
  else if (unit === 'week') d.setDate(d.getDate() + 7 * n);
  else {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n * { month: 1, quarter: 3, year: 12 }[unit]);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return d.getTime();
}

/** The calendar week (from Monday), month, quarter or year containing t: [start, end]. */
export function calendar(t, unit) {
  const d = new Date(t);
  const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
  if (unit === 'day') return [startOfDay(t), endOfDay(t)];
  if (unit === 'week') { const s = day - ((d.getDay() + 6) % 7); return [ymd(y, m, s), ymd(y, m, s + 7) - 1]; }
  if (unit === 'month') return [ymd(y, m), ymd(y, m + 1) - 1];
  if (unit === 'quarter') { const q = m - (m % 3); return [ymd(y, q), ymd(y, q + 3) - 1]; }
  return [ymd(y, 0), ymd(y + 1, 0) - 1];
}

const alt = (o) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const NUM = `(\\d{1,3}|${alt(NUMBER_WORDS)})`;
const UNIT = '(day|week|month|quarter|year|wk|mo|qtr|yr)s?'; // after "this" or "last"
const NUNIT = '(day|week|month|quarter|year|wk|mo|qtr|yr|d|w|y)s?'; // after a number: "30 d"
const MON = `(${alt(MONTHS)})`;
const WD = `(${alt(WEEKDAYS)})`;
// A day of the month, unless it counts something: "in march 10 shares".
const DOM = '\\d{1,2}(?:st|nd|rd|th)?(?! (?:shares?|coins?|units?|percent|pct|dollars?|bucks|trades?|times?|days?|weeks?|months?|years?)\\b)';
/** Any one date, month, quarter or year, for day(). */
const DATE = `(?:(?:last |this |next )?(?:the )?(?:${MON}(?: ${DOM})?(?: 20\\d\\d)?|${DOM} (?:of )?${MON}(?: 20\\d\\d)?|\\d{1,2}/\\d{1,2}(?:/(?:\\d{4}|\\d\\d))?|20\\d\\d-\\d\\d-\\d\\d|q[1-4](?: 20\\d\\d)?|20\\d\\d))`.replaceAll(MON, `(?:${alt(MONTHS)})`);
const HOLIDAY = "christmas eve|christmas|xmas|halloween|new year's|new years|new year|valentines|valentine's|independence|fourth of july|4th of july|thanksgiving|black friday|labor day";
/** A date, a weekday or a holiday: the ends of "from Monday to now". */
const ANYDAY = `(?:${DATE}|(?:last )?(?:${Object.keys(WEEKDAYS).filter((d) => d.length > 5).join('|')})|${HOLIDAY})`;
const PRE = '(?:(?:in|over|for|during|within|from|on|of|the|by|as of|as|at|through|throughout|across|so far) )*';
const PERIOD_NOUN = '(?= (?:returns?|performance|gains?|loss|losses|change|growth)\\b)';
const numOf = (s) => NUMBER_WORDS[s] ?? Number(s);
const unitOf = (s) => UNITS[s] ?? s;

const span = (from, to, label, extra = {}) => ({ kind: 'span', from, to, label, ...extra });
const point = (at, label, extra = {}) => ({ kind: 'point', from: startOfDay(at), to: endOfDay(at), label, ...extra });
/** A date that can be read two ways, or doesn't exist: the question is declined, with this reason. */
const unclear = (why) => ({ unclear: why });
const thisSoFar = (u, now, extra = {}) => { const [a, b] = calendar(now, u); return span(a, now, `this ${u}`, { unit: u, calendarTo: b, ...extra }); };
const lastWhole = (u, now) => { const [a, b] = calendar(shift(calendar(now, u)[0], -1, 'day'), u); return span(a, b, `last ${u}`, { unit: u, past: true }); };

const NTH = '(\\d{1,2})(?:st|nd|rd|th)';
/** A day of the month without its month: the latest one that has come, or the one in the month named. */
function theNth(said, n, month, now) {
  if (!/\b(on|from|for|the|by|since|as of|between)\b/.test(said)) return null;
  const dom = n ? Number(n) : 1;
  const d = new Date(now);
  const real = (back) => { const t = new Date(d.getFullYear(), d.getMonth() - back, dom); return dom >= 1 && t.getDate() === dom ? t.getTime() : null; };
  const back = month === 'last month' ? 1 : month === 'next month' ? -1 : month ? 0 : null;
  const at = back != null ? real(back) : [0, 1, 2].map(real).find((t) => t != null && t <= now);
  if (at == null) return unclear('That date doesn’t exist.');
  if (/\bsince\b/.test(said)) return at > now ? null : span(at, now, `since ${dateLabel(at)}`, { since: true });
  const ahead = back == null ? [0, -1, -2].map(real).find((t) => t != null && t > now) : null;
  return point(at, dateLabel(at), { exact: true, ...(at > now ? { future: true } : {}), ...(at === startOfDay(now) ? { today: true } : {}), ...(ahead ? { ahead: point(ahead, dateLabel(ahead), { exact: true, future: true }) } : {}) });
}

/** Something on record a period can be measured from. */
const EVENT = '(?:last|latest|most recent|previous|first) (?:buy|purchase|trade|sale|sell|deposit|withdrawal)';
/** Folioglass's own first snapshot: "since you started tracking". */
const KEEPING = '(?:tracking|saving|recording|watching|keeping (?:track|records|history)|using|collecting)';
const FIRST_SAVED = `since (?:(?:the |your |my )?(?:very )?first (?:saved )?(?:snapshot|save|(?:saved )?day|record)(?: (?:that )?(?:you|i|we|folioglass) (?:first )?(?:saved|save|have|took|recorded|tracked))?|(?:you|i|we|folioglass|this|the app|this app|the extension|this extension) (?:have |has )?(?:first |last )?(?:(?:started|began|begun|start) ${KEEPING}|saved|installed|(?:been )?${KEEPING})(?: (?:it|this|me|my account|my portfolio|folioglass|the app|the extension|this app|this extension|track))*|(?:folioglass|the app|this app|the extension) (?:started|began)|(?:the |your )?(?:tracking|saving|records?|snapshots?|data) (?:started|began|starts|begins|start|begin))`;
const ALL_OF = '(?:all|the whole|your whole|the entire|the full|all the|all your|all of the)';
const ALL_SAVED = `(?:(?:over|in|across|from) ${ALL_OF} (?:saved |recorded )?|${ALL_OF} (?:saved|recorded) )(?:history|snapshots?|records?|data)(?: (?:that )?(?:you|we) (?:have|saved|keep))?`;

/** Rules tried in order; the longest match wins. Each returns a period, or null. */
const RULES = [
  [`${PRE}(?:so far )?todays?(?: so far)?`, (_, now) => ({ ...point(now, 'today'), today: true })],
  [`${PRE}yesterdays?`, (_, now) => ({ ...point(shift(now, -1, 'day'), 'yesterday'), yesterday: true })],
  // Money that came in yesterday counts, but a price change starts from yesterday's close: see forChange().
  [`${PRE}since yesterday(?: close|s close)?`, (_, now) => span(startOfDay(shift(now, -1, 'day')), now, 'since yesterday', { since: true, close: true })],
  [`${PRE}tomorrow`, (_, now) => ({ ...point(shift(now, 1, 'day'), 'tomorrow'), future: true })],
  [`${PRE}(?:so far )?(?:this|current) ${UNIT}(?: so far)?`, (m, now) => thisSoFar(unitOf(m[1]), now)],
  [`(?:for|in|over|during) the (week|month|quarter|year)(?: so far)?`, (m, now) => thisSoFar(m[1], now)],
  // "On the 10th", "the 1st of last month". "The 10th biggest" isn't a date.
  [`(?:(?:on|from|for|of|by|as of|since) )*(?:the )?(?:date (?:of )?)?(?:the )?(?:${NTH}|first(?= of |$| (?:and|to|how|what)\\b))(?: day)?(?: of (?:the )?(this month|last month|month|next month))?(?= (?:and|to|until|till|what|how|did|do|does|is|was|were|for|in|on|by|with|at)\\b|$)`, (m, now) => theNth(m[0], m[1], m[2], now)],
  [`(?:from|between) the ${NTH} (?:to|and|until|till|through|thru) (?:the )?${NTH}(?: of (?:the )?(this month|last month))?`, (m, now) => {
    const [a, b] = [theNth('on', m[1], m[3], now), theNth('on', m[2], m[3], now)];
    if (a?.unclear || b?.unclear) return a?.unclear ? a : b;
    return b.from < a.from || b.future ? unclear('I can’t tell which month you mean. Add the month.') : span(a.from, b.to, `${dateLabel(a.from)} to ${dateLabel(b.to)}`);
  }],
  [`${PRE}all (week|month|quarter|year)(?: long)?`, (m, now) => thisSoFar(m[1], now)],
  [`${PRE}(?:(?:this )?${UNIT} to date|(wtd|mtd|qtd|ytd))`, (m, now) => thisSoFar(m[1] ? unitOf(m[1]) : { wtd: 'week', mtd: 'month', qtd: 'quarter', ytd: 'year' }[m[2]], now)],
  [`(?:(?:in|over|for|during|from|on|of) )*(?:last|(?:the )?(?:previous|prior)) ${UNIT}`, (m, now) => lastWhole(unitOf(m[1]), now)],
  [`${PRE}(?:the |this )?(?:past|last|previous|prior|trailing) ${NUM} ${NUNIT}`, (m, now) => rolling(numOf(m[1]), unitOf(m[2]), now)],
  [`${PRE}(?:the |this )?(?:past|last) (\\d{1,2})m`, (m, now) => rolling(Number(m[1]), 'month', now)],
  [`${PRE}(?:the |this )?(?:past|last) (?:24|twenty four) (?:hours|hrs|hour|h)`, (_, now) => rolling(1, 'day', now)],
  [`${PRE}(?:the )?(?:ttm|trailing (?:twelve|12) months?|trailing year)`, (_, now) => rolling(12, 'month', now)],
  [`(?:the )?day before yesterday`, (_, now) => point(shift(now, -2, 'day'), dateLabel(shift(now, -2, 'day')))],
  [`(?:in |over |during )?(?:the )?(week|month|quarter|year) before(?: last| that)?(?= *$)`, (m, now) => { const [a, b] = calendar(lastWhole(m[1], now).from - 1, m[1]); return span(a, b, `the ${m[1]} before last`, { unit: m[1] }); }],
  [`${PRE}(?:the |this )?(?:past|last) (?:hour|few hours|\\d+ (?:hours|minutes|mins))`, () => unclear('I only save your account about once a day, so I can’t measure hours. Ask about today or yesterday.')],
  // "VOO 14d return", "NVDA 7d".
  [`(\\d{1,3}) (d|w)(?= (?:returns?|performance|gains?|loss|change|move)\\b|$)`, (m, now) => rolling(Number(m[1]), unitOf(m[2]), now)],
  [`(?:(?:in|over|for|during|within|from|on|of|through) )*(?:the (?:past|last)|(?:this )?past) ${UNIT}`, (m, now) => rolling(1, unitOf(m[1]), now)],
  [`${NUM} (day|week|month|quarter|year|mo|yr)s?${PERIOD_NOUN}`, (m, now) => rolling(numOf(m[1]), unitOf(m[2]), now)],
  [`${PRE}(?:next|coming|following|upcoming) ${NUM} ${NUNIT}`, (m, now) => ahead(numOf(m[1]), unitOf(m[2]), now)],
  [`${PRE}(?:the )?(?:next|coming) ${UNIT}`, (m, now) => {
    const u = unitOf(m[1]);
    if (/\bthe (next|coming)\b/.test(m[0])) return ahead(1, u, now);
    const [, b] = calendar(now, u); const [a2, b2] = calendar(b + 1, u); return span(a2, b2, `next ${u}`, { future: true, unit: u });
  }],
  [`${PRE}(?:the )?(?:rest of (?:the|this) (week|month|quarter|year)|(?:before |until |till )?(?:the )?end of (?:the |this )?(week|month|quarter|year)|(?:before |until |till )?(?:the )?(?:year end|eoy|eom|eoq))`, (m, now) => { const u = m[1] ?? m[2] ?? { eom: 'month', eoq: 'quarter' }[m[0].slice(-3)] ?? 'year'; return span(now, calendar(now, u)[1], `the rest of this ${u}`, { future: true }); }],
  [`${PRE}end of last (week|month|quarter|year)`, (m, now) => { const t = lastWhole(m[1], now).to; return point(t, dateLabel(t)); }],
  [`${PRE}(?:start|beginning) of (?:the |this )?(week|month|quarter|year)`, (m, now) => { const [t] = calendar(now, m[1]); return point(t, dateLabel(t)); }],
  [`(?:before|by|until|till|through) (?:the )?end of (${DATE})`, (m, now) => until(m[1], now)],
  [`before (${DATE})`, (m, now) => until(m[1], now, true)],
  [`(?:by|until|till) (${DATE})`, (m, now) => until(m[1], now, !/\d(?:st|nd|rd|th)?$/.test(m[1]) || /^20\d\d$/.test(m[1]))],
  [`before ${NUM} ${NUNIT}`, (m, now) => { const [n, u] = [numOf(m[1]), unitOf(m[2])]; return point(shift(now, -n, u), `${n === 1 ? 'a' : n} ${u}${n === 1 ? '' : 's'} ago`, { ago: true, back: { n, unit: u } }); }],
  [`since ${NUM} ${NUNIT} ago`, (m, now) => ({ ...rolling(numOf(m[1]), unitOf(m[2]), now), since: true })],
  [`${PRE}${NUM} ${NUNIT} ago`, (m, now) => { const [n, u] = [numOf(m[1]), unitOf(m[2])]; return point(shift(now, -n, u), `${n === 1 ? 'a' : n} ${u}${n === 1 ? '' : 's'} ago`, { ago: true, back: { n, unit: u } }); }],
  // "Since last year" could start on either January 1, or a year ago.
  [`since (?:the )?(?:last|past|previous) ${UNIT}`, (m, now) => { const u = unitOf(m[1]); return u === 'week' || u === 'month' ? { ...rolling(1, u, now), label: `since a ${u} ago`, since: true } : unclear(`“${m[0]}” could start on different days. Give me a date, or say “the last ${u}”.`); }],
  [`since (?:the )?(?:very )?(?:start|beginning) of (?:the |this )?${UNIT}`, (m, now) => { const u = unitOf(m[1]); return span(calendar(now, u)[0], now, `this ${u}`, { since: true, unit: u }); }],
  [`since (?:the )?(?:first|1st)(?: day)? of (${DATE})`, (m, now) => { const d = edgeOf(m[1], now, true); return !d || d.future ? null : span(d.from, now, `since ${dateLabel(d.from)}`, { since: true }); }],
  [`since (?:the )?(?:start|beginning) of last ${UNIT}`, (m, now) => { const t = lastWhole(unitOf(m[1]), now).from; return span(t, now, `since ${dateLabel(t)}`, { since: true }); }],
  [`since (?:the )?end of last ${UNIT}`, (m, now) => { const t = lastWhole(unitOf(m[1]), now).to; return span(startOfDay(t), now, `since ${dateLabel(t)}`, { since: true }); }],
  [`since (?:last |this past )?${WD}`, (m, now) => {
    if (sameWeekday(m[1], now) && !/last|past/.test(m[0])) return unclear(`Today is a ${fullDay(m[1])}, so I can’t tell which ${fullDay(m[1])} you mean. Give me the date.`);
    const t = lastWeekday(m[1], now); return span(t, now, `since ${dateLabel(t)}`, { since: true });
  }],
  [`${PRE}(?:next|coming|upcoming|this coming) ${WD}`, (m, now) => {
    if (/next/.test(m[0])) return unclear(`“Next ${fullDay(m[1])}” can mean two different days. Give me the date.`);
    const t = shift(lastWeekday(m[1], now), sameWeekday(m[1], now) ? 14 : 7, 'day'); return point(t, dateLabel(t), { future: true });
  }],
  [`(?:from |on )?(?:last |this past |this )?${WD}`, (m, now) => {
    if (m[1].length <= 3 && !/^on |last|past/.test(m[0])) return null;
    if (/^this (?!past)/.test(m[0]) || (sameWeekday(m[1], now) && !/last|past/.test(m[0]))) return unclear(`I can’t tell which ${fullDay(m[1])} you mean. Give me the date.`);
    const t = lastWeekday(m[1], now); return point(t, dateLabel(t));
  }],
  [`${PRE}between (${ANYDAY}) and (${ANYDAY}|\\d{1,2}(?:st|nd|rd|th)?|today|yesterday|now)`, (m, now) => range(m[1], m[2], now)],
  // "From the start of Nov 30 to Dec 6": that day as well, so from the evening before, as for a week.
  [`(?:from )?the start of (${MON} ${DOM}(?: 20\\d\\d)?) to (${ANYDAY})`.replaceAll(MON, `(?:${alt(MONTHS)})`), (m, now) => { const r = range(m[1], m[2], now); return r?.days ? { ...r, days: false, label: `the start of ${r.label}` } : r; }],
  [`(?:from )?(${ANYDAY}) (?:to|until|till|through|thru) (${ANYDAY}|\\d{1,2}(?:st|nd|rd|th)?|today|yesterday|now)`, (m, now) => range(m[1], m[2], now)],
  [`since (?:the )?(?:(?:start|beginning) of )?(${DATE})`, (m, now) => {
    const d = day(m[1], now);
    if (!d || d.unclear) return d;
    if (d.future) return unclear(`${d.label} hasn’t happened yet, so nothing has changed since then.`);
    // "Since December": all of it, so from the evening before, like "this month". "Since Dec 1" is from that day.
    return span(d.from, now, `since ${d.unit === 'month' ? `the start of ${d.label}` : dateLabel(d.from)}`, { since: true });
  }],
  [`since (?:the )?end of (${DATE})`, (m, now) => { const d = day(m[1], now); return !d || d.unclear || (d.calendarTo ?? d.to) > now ? null : span(startOfDay(d.to), now, `since ${dateLabel(d.to)}`, { since: true }); }],
  [`(${PRE})(${DATE})`, (m, now) => {
    // "may" and "mar" alone are everyday words: they need "in", a day or a year.
    if (/^(may|mar|sun|sat|dec|jan|march|sep)$/.test(m[0])) return null;
    // A bare "1/2" is as likely a half as a date; "2030" alone as likely a number as a year.
    if (/^\d\/\d$/.test(m[2]) && !/\b(on|by|as of|from) $/.test(m[1])) return null;
    if (/^20\d\d$/.test(m[2]) && (Number(m[2]) < 2010 || Number(m[2]) > new Date(now).getFullYear() + 2)) return null;
    return day(m[2], now);
  }],
  [`${PRE}(?:month|quarter|year|day) of (${DATE})`, (m, now) => day(m[1], now)],
  // "The week of Jan 18": Monday to Sunday around it. "The week of December" isn't one.
  [`${PRE}(?:the )?week (?:of|starting|beginning) (${DATE})`, (m, now) => weekOf(day(m[1], now), now)],
  [`${PRE}(?:year |tax year )(20\\d\\d)`, (m, now) => day(m[1], now)],
  [`${PRE}(first|second|third|fourth|1st|2nd|3rd|4th) quarter(?: of)?(?: (20\\d\\d)| (?:the|this) year)?`, (m, now) => day(`q${ORDINALS[m[1]]}${m[2] ? ` ${m[2]}` : / year$/.test(m[0]) ? ` ${new Date(now).getFullYear()}` : ''}`, now)],
  [`${PRE}(?:h([12])|([12])h)(?: (20\\d\\d))?`, (m, now) => half(Number(m[1] ?? m[2]), m[3] ? Number(m[3]) : null, now)],
  [`${PRE}(first|second|1st|2nd) half of (?:(20\\d\\d)|(last|this|the) year)`, (m, now) => {
    const y = m[2] ? Number(m[2]) : new Date(now).getFullYear() - (m[3] === 'last' ? 1 : 0);
    return half(ORDINALS[m[1]], y, now);
  }],
  // "Since mid November" starts on the 15th; "since early November" on the 1st, "since late November" on no day in particular.
  [`since (?:the )?(?:about |around )?(mid|middle|early|late)(?: of|-| in)? (?:the )?(${DATE})`, (m, now) => {
    const d = day(m[2], now);
    if (!d || d.unclear || d.unit !== 'month') return null;
    if (m[1] === 'early') return d.from > now ? null : span(d.from, now, `since the start of ${d.label}`, { since: true });
    if (!/^mid/.test(m[1])) return unclear(`“${m[1][0].toUpperCase()}${m[1].slice(1)} ${d.label}” could start on different days. Give me the date, like “since ${dateLabel(shift(d.from, 24, 'day'))}”.`);
    const t = shift(d.from, 14, 'day');
    return t > now ? unclear(`${dateLabel(t)} hasn’t come yet.`) : span(t, now, `since ${dateLabel(t)}`, { since: true });
  }],
  [`(?:(?:in|during|over|around|on|from) )*(?:the )?(mid|middle|early|late)(?: of|-| in)? (?:the )?(${DATE})`, (m, now) => {
    const d = day(m[2], now);
    if (!d || d.unclear || d.unit !== 'month') return null;
    const [a, b] = { m: [10, 20], e: [0, 10], l: [20, 40] }[m[1][0]];
    const from = shift(d.from, a, 'day'); const to = Math.min(shift(d.from, b, 'day') - 1, calendar(d.from, 'month')[1]);
    return from > now ? null : span(from, Math.min(to, now), `${dateLabel(from)} to ${dateLabel(Math.min(to, now))}`);
  }],
  // "The start of November", "the end of October".
  [`${PRE}(?:the )?(?:start|beginning|open|opening|first day|1st day|first|1st) of (${DATE})`, (m, now) => edgeOf(m[1], now, true)],
  [`${PRE}(?:the )?(?:end|close|closing|last day) of (${DATE})`, (m, now) => edgeOf(m[1], now, false)],
  // "What was I worth this time last month".
  [`(?:at |around |about |from )*(?:this|the same|same) (?:time|day) (?:last|a|the previous) (week|month|year)(?: ago)?`, (m, now) => point(shift(now, -1, m[1]), `a ${m[1]} ago`, { ago: true, back: { n: 1, unit: m[1] } })],
  // "What did I have before December": the evening before it.
  [`before (${DATE})`, (m, now) => { const d = day(m[1], now); return !d || d.unclear || d.future ? null : point(d.from - 1, dateLabel(d.from - 1), { edge: true }); }],
  // "Before New Year", "by Christmas", when it is close: from now until then.
  [`(?:before|by|until|till) (?:the )?(new years?(?: eve|'s eve|'s)?|christmas|xmas|holidays|end of (?:the|this) year)(?: day)?`, (m, now) => {
    const y = new Date(now).getFullYear();
    const to = (/new year|end of/.test(m[1]) ? ymd(y + 1, 0) : ymd(y, 11, 25)) - 1;
    return to > now && to - now < 60 * DAY ? span(now, to, `by ${dateLabel(to)}`, { future: true }) : null;
  }],
  // "Two Fridays ago", "the first week of December", "after Thanksgiving".
  [`${PRE}(two|three|2|3) ${WD}s ago`, (m, now) => { const t = shift(lastWeekday(m[2], now), -7 * (numOf(m[1]) - 1), 'day'); return point(t, dateLabel(t)); }],
  [`${PRE}(?:the )?(first|second|third|fourth|last) week of (${DATE})`, (m, now) => {
    const d = day(m[2], now);
    if (!d || d.unclear || d.unit !== 'month') return null;
    const from = m[1] === 'last' ? shift(calendar(d.from, 'month')[1] + 1, -7, 'day') : shift(d.from, 7 * (ORDINALS[m[1]] - 1), 'day');
    const to = shift(from, 7, 'day') - 1;
    return from > now ? null : span(from, Math.min(to, now), `${dateLabel(from)} to ${dateLabel(Math.min(to, now))}`);
  }],
  [`after (${ANYDAY})`, (m, now) => { const d = named2(m[1], now) ?? day(m[1], now); return !d || d.unclear || d.future || (d.calendarTo ?? d.to) >= startOfDay(now) ? null : span((d.calendarTo ?? d.to) + 1, now, `after ${d.kind === 'point' ? dateLabel(d.from) : d.label}`, { since: true }); }],
  [`${PRE}(?:the )?(?:week of )?(${HOLIDAY})(?: day)?(?: week)?`, (m, now) => { if (!/\bweek\b/.test(m[0])) return null; const [a, b] = calendar(holiday(m[1], now), 'week'); return span(a, Math.min(b, now), `${dateLabel(a)} to ${dateLabel(Math.min(b, now))}`); }],
  // Measured from something on record: resolveEvents() puts the date in.
  [`since (?:my |the )?(${EVENT})(?: (?:it|that|them))?`, (m, now) => eventOf(m[1], now, 'since')],
  [`before (?:my |the )?(${EVENT})`, (m, now) => eventOf(m[1], now, 'before')],
  [`${PRE}(?:${FIRST_SAVED}|${ALL_SAVED})`, (_, now) => ({ ...span(0, now, 'since my first snapshot', { since: true }), event: { what: 'snapshot' } })],
  [`${PRE}(?:the |your )?(?:very )?first (?:saved )?(?:snapshot|(?:saved )?day)(?: (?:that )?(?:you|i|we|folioglass) (?:first )?(?:saved|save|have|took|recorded|tracked)| of (?:the |your )?(?:history|records?|snapshots?|data))`, (_, now) => ({ ...point(now, 'the day of my first snapshot'), event: { what: 'snapshot', on: true } })],
  [`(since |${PRE})(?:last )?(${HOLIDAY})(?: day)?`, (m, now) => {
    const t = holiday(m[2], now);
    return /since/.test(m[1]) ? span(t, now, `since ${dateLabel(t)}`, { since: true }) : point(t, dateLabel(t), { exact: true });
  }],
].map(([re, fn]) => [new RegExp(`^(?:${re})(?= |$)`), fn]);

/** The latest one of a holiday that has come, in the United States, where Robinhood is. */
function holiday(name, now) {
  const nth = (y, month, weekday, n) => { const first = new Date(y, month, 1).getDay(); return ymd(y, month, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1)); };
  const on = {
    christmas: (y) => ymd(y, 11, 25), xmas: (y) => ymd(y, 11, 25), 'christmas eve': (y) => ymd(y, 11, 24), halloween: (y) => ymd(y, 9, 31), 'new year': (y) => ymd(y, 0, 1), 'new years': (y) => ymd(y, 0, 1), 'new year\'s': (y) => ymd(y, 0, 1), 'valentines': (y) => ymd(y, 1, 14), 'valentine\'s': (y) => ymd(y, 1, 14),
    'independence': (y) => ymd(y, 6, 4), 'fourth of july': (y) => ymd(y, 6, 4), '4th of july': (y) => ymd(y, 6, 4), thanksgiving: (y) => nth(y, 10, 4, 4), 'black friday': (y) => shift(nth(y, 10, 4, 4), 1, 'day'), 'labor day': (y) => nth(y, 8, 1, 1),
  }[name];
  const y = new Date(now).getFullYear();
  return on(y) <= now ? on(y) : on(y - 1);
}

/** The first or last day of a named month, quarter or year. */
function edgeOf(name, now, first) {
  const d = day(name, now);
  if (!d || d.unclear || !['month', 'quarter', 'year'].includes(d.unit)) return null;
  const at = first ? d.from : d.calendarTo ?? d.to;
  return point(at, dateLabel(at), { edge: true, ...(at > now ? { future: true } : {}) });
}
function eventOf(said, now, which) {
  const kinds = /buy|purchase/.test(said) ? ['buy'] : /sale|sell/.test(said) ? ['sell'] : /deposit/.test(said) ? ['deposit'] : /withdraw/.test(said) ? ['withdrawal'] : ['buy', 'sell'];
  const event = { what: said.replace(/^(?:latest|most recent|previous)/, 'last').replace('sell', 'sale'), kinds, first: /^first/.test(said) };
  return which === 'since' ? { ...span(0, now, `since your ${event.what}`, { since: true }), event } : { ...point(now, `before your ${event.what}`), event: { ...event, before: true } };
}

/**
 * Puts the date in a period that starts at something on record: "since my last
 * buy" of the holding the question names, or "since you started tracking".
 * Returns the time, or { unclear } saying why there is no such date.
 */
export function resolveEvent(time, sym, book) {
  const { event } = time;
  if (!event) return time;
  if (event.what === 'snapshot') {
    const from = book.records[0]?.readAt;
    if (!from) return { unclear: 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.' };
    return event.on ? point(from, dateLabel(from)) : { ...time, from, label: `since ${dateLabel(from)}, my first snapshot`, whole: true };
  }
  const trade = event.kinds.some((k) => k === 'buy' || k === 'sell');
  const items = (book.activity ?? []).filter((a) => a.status === 'done' && event.kinds.includes(a.kind) && (!trade || !sym || a.symbol === sym)).sort((a, b) => b.date - a.date);
  if (!items.length) return { unclear: `I don’t see ${/^first/.test(event.what) ? 'that' : `your ${event.what}${trade && sym ? ` of ${sym}` : ''}`} on your History page.` };
  if (event.first) return { unclear: `Your ${event.what} may be older than the History I read. Give me a date instead.` };
  const [item] = items;
  const of = trade ? ` of ${item.symbol ?? item.name}` : '';
  if (event.before) return { ...point(startOfDay(item.date) - 1, `before your ${event.what}${of}`), event: { ...event, item } };
  return { ...span(startOfDay(item.date), book.now, `since your ${event.what}${of} on ${dateLabel(item.date)}`, { since: true }), event: { ...event, item } };
}

function half(n, year, now) {
  const y0 = new Date(now).getFullYear();
  const y = year ?? (n === 2 && ymd(y0, 6) > now ? y0 - 1 : y0);
  const [a, b] = [ymd(y, n === 1 ? 0 : 6), ymd(y, n === 1 ? 6 : 12) - 1];
  return span(a, a <= now ? Math.min(b, now) : b, `the ${n === 1 ? 'first' : 'second'} half of ${y}`, { calendarTo: b, ...(a > now ? { future: true } : {}) });
}
function rolling(n, unit, now) {
  if (!n) return null;
  return span(startOfDay(shift(now, -n, unit)), now, `the last ${n === 1 ? '' : `${n} `}${unit}${n === 1 ? '' : 's'}`, { rolling: true, n, unit });
}
function ahead(n, unit, now) {
  if (!n) return null;
  return span(now, endOfDay(shift(now, n, unit)), `the next ${n === 1 ? '' : `${n} `}${unit}${n === 1 ? '' : 's'}`, { future: true, n, unit });
}
/** "Before the end of January": from now until then. "By Mar 3" includes that day, "before Mar 3" doesn't. */
function until(s, now, startOnly = false) {
  const d = day(s, now);
  if (!d || d.unclear) return d;
  const t = d.future || (d.calendarTo ?? 0) > now ? d : d.ahead;
  if (!t) return null;
  // "Before November" said in December is more likely the one just gone.
  if (t === d.ahead && t.from - now > 183 * DAY) return unclear(`I can’t tell which year you mean by “${s}”. Add the year.`);
  const to = startOnly ? t.from - 1 : t.calendarTo ?? t.to;
  return to > now ? span(now, to, `by ${dateLabel(to)}`, { future: true }) : null;
}
/** A weekday or a holiday as one end of a range, or null. */
function named2(s, now) {
  const wd = s.match(new RegExp(`^(last )?(${Object.keys(WEEKDAYS).filter((d) => d.length > 5).join('|')})$`));
  if (wd) { const t = lastWeekday(wd[2], now); return point(t, dateLabel(t)); }
  return new RegExp(`^(?:${HOLIDAY})$`).test(s) ? point(holiday(s, now), dateLabel(holiday(s, now))) : null;
}
/** "Between Oct 1 and Nov 15", "from nov 1 to 15", "from October to now". */
function range(s1, s2, now) {
  const yearless = (s) => !/20\d\d|\/\d+\/|last|this/.test(s);
  const month = s1.match(new RegExp(`(?:${alt(MONTHS)})`))?.[0];
  if (/^\d{1,2}(st|nd|rd|th)?$/.test(s2)) { if (!month || !/\d/.test(s1)) return null; s2 = `${month} ${s2}${s1.match(/ 20\d\d$/)?.[0] ?? ''}`; }
  // "Oct 1 to Nov 15 2025": the year belongs to both.
  const y = s2.match(/ (20\d\d)$/)?.[1];
  let a = named2(s1, now) ?? day(y && month && yearless(s1) ? `${s1} ${y}` : s1, now);
  const b = s2 === 'now' || s2 === 'today' ? span(startOfDay(now), now, 'now') : s2 === 'yesterday' ? point(shift(now, -1, 'day'), 'yesterday') : named2(s2, now) ?? day(s2, now);
  if (!a || !b) return null;
  if (a.unclear || b.unclear) return a.unclear ? a : b;
  const end = b.calendarTo ?? b.to;
  if (end < a.from) {
    // "Between November and January": last year's November, unless this January is still ahead.
    if (!yearless(s1) || !yearless(s2) || (b.ahead && b.ahead.from > now && new Date(b.ahead.from).getFullYear() === new Date(now).getFullYear())) return unclear(`I can’t tell which years you mean by “${s1} to ${s2}”. Add the year.`);
    a = day(/^\d{1,2}\/\d{1,2}$/.test(s1) ? `${s1}/${new Date(a.from).getFullYear() - 1}` : `${s1} ${new Date(a.from).getFullYear() - 1}`, now);
    if (!a || a.unclear || end < a.from) return null;
  }
  const to = a.from > now ? end : Math.min(end, Math.max(now, b.kind === 'point' ? b.to : 0));
  // "Between Jan 18 and Jan 25", for something to come: the next ones, as with a single date.
  const [c, d] = [a.ahead, b.ahead ?? (b.future ? b : null)];
  const coming = c && d ? { ahead: span(c.from, d.calendarTo ?? d.to, `${dateLabel(c.from)} to ${dateLabel(d.calendarTo ?? d.to)}`, { future: true }) } : {};
  return span(a.from, to, `${dateLabel(a.from)} to ${dateLabel(to)}`, a.from > now ? { future: true } : { ...coming, ...(a.kind === 'point' ? { days: true } : {}) });
}
const fullDay = (name) => { const d = Object.keys(WEEKDAYS).find((k) => k.length > 5 && WEEKDAYS[k] === WEEKDAYS[name]); return d[0].toUpperCase() + d.slice(1); };
const sameWeekday = (name, now) => new Date(now).getDay() === WEEKDAYS[name];
function lastWeekday(name, now) {
  const back = (new Date(now).getDay() - WEEKDAYS[name] + 7) % 7 || 7;
  return startOfDay(shift(now, -back, 'day'));
}

/** The calendar week a day is in, and the one to come when the year wasn't said. Null when it isn't one day. */
function weekOf(d, now) {
  if (!d || d.unclear || d.kind !== 'point') return d?.unclear ? d : null;
  const week = (x) => { const [a, b] = calendar(x.from, 'week'); const to = a > now ? b : Math.min(b, Math.max(now, endOfDay(x.from))); return span(a, to, `${dateLabel(a)} to ${dateLabel(to)}`, a > now ? { future: true } : { calendarTo: b }); };
  return { ...week(d), ...(d.ahead ? { ahead: week(d.ahead) } : {}) };
}

/** One date, month, quarter or year in words -> a period. Without a year it is the latest one, with the coming one in `ahead`. */
function day(text, now) {
  const which = text.match(/^(last|this|next) /)?.[1] ?? null;
  const s = text.replace(/^(last|this|next) /, '').replace(/^the /, '').replace(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MON}`), '$2 $1');
  let m;
  const y0 = new Date(now).getFullYear();
  if ((m = s.match(/^(20\d\d)$/))) {
    if (which) return null;
    const y = Number(m[1]);
    return span(ymd(y, 0), Math.min(ymd(y + 1, 0) - 1, y === y0 ? now : Infinity), String(y), { unit: 'year', calendarTo: ymd(y + 1, 0) - 1, ...(y > y0 ? { future: true } : {}) });
  }
  if ((m = s.match(/^(20\d\d)-(\d\d)-(\d\d)$/))) return exact(Number(m[1]), Number(m[2]) - 1, Number(m[3]), now);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d\d))?$/))) return which ? null : exact(m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null, Number(m[1]) - 1, Number(m[2]), now);
  if ((m = s.match(/^q([1-4])(?: (20\d\d))?$/))) return named(which, 'quarter', (y) => ymd(y, 3 * m[1] - 3), `Q${m[1]}`, m[2], now);
  if ((m = s.match(new RegExp(`^${MON}(?: (\\d{1,2})(?:st|nd|rd|th)?)?(?: (20\\d\\d))?$`)))) {
    const mon = MONTHS[m[1]];
    if (m[2]) return which && which !== 'this' ? unclear(`I can’t tell which year you mean by “${text}”. Add the year.`) : exact(m[3] ? Number(m[3]) : which ? y0 : null, mon, Number(m[2]), now);
    return named(which, 'month', (y) => ymd(y, mon), `${MONTH_NAMES[mon][0].toUpperCase()}${MONTH_NAMES[mon].slice(1)}`, m[3], now);
  }
  return null;
}
/**
 * A named month or quarter. Alone it is the latest one that has begun. "Last
 * March" said in December could be this year's or last year's, so it's unclear
 * unless the latest one was in another year.
 */
function named(which, unit, startIn, name, year, now) {
  const y0 = new Date(now).getFullYear();
  if (which && year) return null;
  const which2 = () => unclear(`“${which} ${name}” could mean two different years. Add the year.`);
  let y = year ? Number(year) : startIn(y0) <= now ? y0 : y0 - 1;
  if (which === 'this') y = y0;
  if (which === 'last') { if (y === y0) { if (calendar(startIn(y0), unit)[1] < now) return which2(); y -= 1; } }
  if (which === 'next') { if (startIn(y0) > now) return which2(); y = y0 + 1; }
  const [from, end] = calendar(startIn(y), unit);
  const next = year || which || end >= now ? null : calendar(startIn(y + 1), unit);
  return span(from, from <= now ? Math.min(end, now) : end, `${name} ${y}`, {
    unit, calendarTo: end, ...(from > now ? { future: true } : {}),
    ...(next ? { ahead: span(next[0], next[1], `${name} ${y + 1}`, { future: true, unit }) } : {}),
  });
}
function exact(y, mon, d, now) {
  const y0 = new Date(now).getFullYear();
  if (mon > 11) return null; // "24/7" isn't a date
  const real = (yr) => mon >= 0 && d >= 1 && d <= new Date(yr, mon + 1, 0).getDate();
  if (!real(y ?? 2028)) return unclear('That date doesn’t exist.');
  const year = y ?? (ymd(y0, mon, d) <= now ? y0 : y0 - 1);
  if (!real(year)) return unclear('February 29 only exists in leap years. Add the year.');
  const t = ymd(year, mon, d);
  const next = y == null && real(year + 1) ? ymd(year + 1, mon, d) : null;
  return point(t, dateLabel(t), { exact: true, ...(t > now ? { future: true } : {}), ...(t === startOfDay(now) ? { today: true } : {}), ...(next ? { ahead: point(next, dateLabel(next), { exact: true, future: true }) } : {}) });
}

/** The period a price change is measured over: "since yesterday" counts from yesterday's close, which makes it today's move. */
export const forChange = (time) => (time.close ? { ...time, from: startOfDay(time.to) } : time);

/** The longest period starting at words[i], as { len, time }, or { len, unclear: why } when it can't be pinned down, or null. */
export function timeAt(words, i, now) {
  const s = words.slice(i, i + 14).join(' ');
  let best = null;
  for (const [re, fn] of RULES) {
    const m = s.match(re);
    if (!m) continue;
    const len = m[0].split(' ').length;
    if (best && best.len >= len) continue;
    const time = fn(m, now);
    if (time) best = time.unclear ? { len, unclear: time.unclear } : { len, time };
  }
  return best;
}

/** Every word the rules know, so the spelling fixer can use them. */
export const TIME_WORDS = [...Object.keys(MONTHS), ...Object.keys(WEEKDAYS), 'today', 'yesterday', 'tomorrow', 'week', 'weeks', 'month', 'months', 'quarter', 'quarters', 'year', 'years', 'since', 'past', 'ago', 'between', 'until', 'during', 'over', 'start', 'first', 'second', 'third', 'fourth', 'hours', 'beginning', 'end', 'before', 'ytd', 'mtd', 'qtd', 'wtd', 'ttm', 'eoy', 'eom', 'eoq', 'todays', 'yesterdays', 'thanksgiving', 'christmas', 'halloween'];
export const DAY_MS = DAY;
