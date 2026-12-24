// Dates and periods in a question ("last month", "since Dec 3", "in the past
// 90 days", "next quarter") -> exact start and end times, in local time. The
// answer always shows the dates it used, so a different reading is visible.
// Pure functions, no browser APIs.

const DAY = 86400e3;
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTHS = Object.fromEntries(MONTH_NAMES.flatMap((m, i) => [[m, i], [m.slice(0, 3), i]]).concat([['sept', 8]]));
const WEEKDAYS = Object.fromEntries(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].flatMap((d, i) => [[d, i], [d.slice(0, 3), i]]).concat([['tues', 2], ['thurs', 4]]));
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, couple: 2, 'couple of': 2, 'a couple of': 2, 'a couple': 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, thirty: 30, sixty: 60, ninety: 90 };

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

const NUM = '(\\d{1,3}|a couple of|a couple|couple of|couple|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|thirty|sixty|ninety)';
const UNIT = '(day|week|month|quarter|year)s?';
const MON = `(${Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')})`;
const WD = `(${Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join('|')})`;
const PRE = '(?:(?:in|over|for|during|within|from|on|of|the|by|as of|as|at|through|throughout|across|so far) )*';
const numOf = (s) => NUMBER_WORDS[s] ?? Number(s);

const span = (from, to, label, extra = {}) => ({ kind: 'span', from, to, label, ...extra });
const point = (at, label, extra = {}) => ({ kind: 'point', from: startOfDay(at), to: endOfDay(at), label, ...extra });

/** Rules tried in order; the longest match wins. Each returns a period, or null. */
const RULES = [
  [`${PRE}(?:so far )?today(?: so far)?`, (_, now) => ({ ...point(now, 'today'), today: true })],
  [`${PRE}yesterday`, (_, now) => ({ ...point(shift(now, -1, 'day'), 'yesterday'), yesterday: true })],
  [`${PRE}since yesterday`, (_, now) => span(startOfDay(shift(now, -1, 'day')), now, 'since yesterday', { since: true })],
  [`${PRE}tomorrow`, (_, now) => ({ ...point(shift(now, 1, 'day'), 'tomorrow'), future: true })],
  [`${PRE}(?:so far )?(?:this|current) ${UNIT}(?: so far)?`, (m, now) => { const [a, b] = calendar(now, m[1]); return span(a, now, `this ${m[1]}`, { unit: m[1], calendarTo: b }); }],
  [`${PRE}(?:${UNIT} to date|(wtd|mtd|qtd|ytd))`, (m, now) => { const u = m[1] ?? { wtd: 'week', mtd: 'month', qtd: 'quarter', ytd: 'year' }[m[2]]; const [a, b] = calendar(now, u); return span(a, now, `this ${u}`, { unit: u, calendarTo: b }); }],
  [`(?:(?:in|over|for|during|from|on|of) )*(?:last|previous|prior) (day|week|month|quarter|year)`, (m, now) => { const [a, b] = calendar(shift(calendar(now, m[1])[0], -1, 'day'), m[1]); return span(a, b, `last ${m[1]}`, { unit: m[1], past: true }); }],
  [`${PRE}(?:the )?(?:past|last|previous|prior|trailing) ${NUM} ${UNIT}`, (m, now) => rolling(numOf(m[1]), m[2], now)],
  [`(?:(?:in|over|for|during|within|from|on|of|through) )*(?:the (?:past|last|previous)|past) (day|week|month|quarter|year)`, (m, now) => rolling(1, m[1], now)],
  [`${PRE}(?:next|coming|following|upcoming) ${NUM} ${UNIT}`, (m, now) => ahead(numOf(m[1]), m[2], now)],
  [`${PRE}(?:the )?(?:next|coming) (week|month|quarter|year)`, (m, now) => {
    if (/\bthe (next|coming)\b/.test(m[0])) return ahead(1, m[1], now);
    const [, b] = calendar(now, m[1]); const [a2, b2] = calendar(b + 1, m[1]); return span(a2, b2, `next ${m[1]}`, { future: true, unit: m[1] });
  }],
  [`${PRE}(?:the )?(?:rest of (?:the|this) (month|quarter|year)|(?:before |until |till )?(?:the )?end of (?:the |this )?(month|quarter|year)|year end)`, (m, now) => { const u = m[1] ?? m[2] ?? 'year'; return span(now, calendar(now, u)[1], `the rest of this ${u}`, { future: true }); }],
  [`(?:before|by|until|till|through) (?:the )?end of (${MON}(?: 20\\d\\d)?)`, (m, now) => until(m[1], now)],
  [`(?:before|by|until|till) (${MON}(?: \\d{1,2}(?:st|nd|rd|th)?)?(?: 20\\d\\d)?)`, (m, now) => until(m[1], now, true)],
  [`since ${NUM} ${UNIT} ago`, (m, now) => ({ ...rolling(numOf(m[1]), m[2], now), since: true })],
  [`${PRE}${NUM} ${UNIT} ago`, (m, now) => point(shift(now, -numOf(m[1]), m[2]), `${m[1]} ${m[2]}${numOf(m[1]) === 1 ? '' : 's'} ago`, { ago: true })],
  [`since (?:the )?last (week|month|quarter|year)`, (m, now) => { const [a] = calendar(now, m[1]); return span(shift(now, -1, m[1]) < a ? shift(now, -1, m[1]) : a, now, `since a ${m[1]} ago`, { since: true }); }],
  [`since (?:the )?(?:start|beginning) of (?:the |this )?(week|month|quarter|year)`, (m, now) => span(calendar(now, m[1])[0], now, `this ${m[1]}`, { since: true, unit: m[1] })],
  [`since (?:last |this past )?${WD}`, (m, now) => { const t = lastWeekday(m[1], now); return span(t, now, `since ${dateLabel(t)}`, { since: true }); }],
  [`(?:on )?(?:last |this past )?${WD}`, (m, now) => { if (m[1].length <= 3 && !/^on |last/.test(m[0])) return null; const t = lastWeekday(m[1], now); return point(t, dateLabel(t)); }],
  [`${PRE}(?:between|from) (.+?) (?:and|to|until|through) (.+)`, (m, now) => { const a = day(m[1], now); const b = day(m[2], now); return a && b && b.to >= a.from ? span(a.from, Math.min(b.to, Math.max(now, b.from)), `${dateLabel(a.from)} to ${dateLabel(b.to)}`) : null; }],
  [`since ((?:last )?${MON}(?: \\d{1,2}(?:st|nd|rd|th)?)?(?: 20\\d\\d)?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|20\\d\\d-\\d\\d-\\d\\d|20\\d\\d)`, (m, now) => { const d = day(m[1], now); return d && span(d.from, now, `since ${dateLabel(d.from)}`, { since: true }); }],
  [`((?:${PRE})(?:last )?${MON}(?: \\d{1,2}(?:st|nd|rd|th)?)?(?: 20\\d\\d)?)`, (m, now) => {
    // "may" and "mar" alone are everyday words: they need "in", a day or a year.
    if (/^(may|mar|sun|sat|dec|jan)$/.test(m[1])) return null;
    return day(m[1].replace(/^(?:in|over|for|during|within|from|on|of|the|by|as of|as|at|through|throughout|across|so far) /g, ''), now);
  }],
  [`${PRE}(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MON}(?: 20\\d\\d)?`, (m, now) => day(`${m[2]} ${m[1]}${(m[0].match(/ 20\d\d$/) ?? [''])[0]}`, now)],
  [`${PRE}(\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|20\\d\\d-\\d\\d-\\d\\d)`, (m, now) => day(m[1], now)],
  [`${PRE}(?:year |tax year )?(20\\d\\d)`, (m, now) => day(m[1], now)],
].map(([re, fn]) => [new RegExp(`^(?:${re})(?= |$)`), fn]);

function rolling(n, unit, now) {
  return span(startOfDay(shift(now, -n, unit)), now, `the last ${n === 1 ? '' : `${n} `}${unit}${n === 1 ? '' : 's'}`, { rolling: true, n, unit });
}
function ahead(n, unit, now) {
  return span(now, endOfDay(shift(now, n, unit)), `the next ${n === 1 ? '' : `${n} `}${unit}${n === 1 ? '' : 's'}`, { future: true, n, unit });
}
/** "Before the end of January": from now until then. */
function until(s, now, startOnly = false) {
  const d = day(s, now);
  const t = d?.future || (d?.calendarTo ?? 0) > now ? d : d?.ahead;
  if (!t) return null;
  const to = startOnly ? t.from - (t.kind === 'point' ? 0 : 1) : t.calendarTo ?? t.to;
  return to > now ? span(now, to, `by ${dateLabel(to)}`, { future: true }) : null;
}
function lastWeekday(name, now) {
  const back = (new Date(now).getDay() - WEEKDAYS[name] + 7) % 7 || 7;
  return startOfDay(shift(now, -back, 'day'));
}

/** One date, month or year in words -> a period. Without a year it is the latest one, with the coming one in `ahead`. */
function day(s, now) {
  let m;
  const y0 = new Date(now).getFullYear();
  if ((m = s.match(/^(20\d\d)$/))) {
    const y = Number(m[1]);
    return span(ymd(y, 0), Math.min(ymd(y + 1, 0) - 1, y === y0 ? now : Infinity), String(y), { unit: 'year', calendarTo: ymd(y + 1, 0) - 1, ...(y > y0 ? { future: true } : {}) });
  }
  if ((m = s.match(/^(20\d\d)-(\d\d)-(\d\d)$/))) return exact(Number(m[1]), Number(m[2]) - 1, Number(m[3]), now);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) return exact(m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null, Number(m[1]) - 1, Number(m[2]), now);
  if ((m = s.match(new RegExp(`^(last )?${MON}(?: (\\d{1,2})(?:st|nd|rd|th)?)?(?: (20\\d\\d))?$`)))) {
    const mon = MONTHS[m[2]];
    if (m[3]) return exact(m[4] ? Number(m[4]) : null, mon, Number(m[3]), now);
    const y = m[4] ? Number(m[4]) : ymd(y0, mon) <= now ? y0 : y0 - 1;
    const from = ymd(y, mon);
    const name = `${MONTH_NAMES[mon][0].toUpperCase()}${MONTH_NAMES[mon].slice(1)}`;
    const next = m[4] || m[1] ? null : ymd(y + (ymd(y, mon + 1) > now ? 0 : 1), mon);
    return span(from, Math.min(ymd(y, mon + 1) - 1, from <= now ? now : Infinity), `${name} ${y}`, {
      unit: 'month', calendarTo: ymd(y, mon + 1) - 1, ...(from > now ? { future: true } : {}),
      ...(next && next !== from ? { ahead: span(next, ymd(new Date(next).getFullYear(), mon + 1) - 1, `${name} ${new Date(next).getFullYear()}`, { future: true, unit: 'month' }) } : {}),
    });
  }
  return null;
}
function exact(y, mon, d, now) {
  const y0 = new Date(now).getFullYear();
  if (mon > 11 || d < 1 || d > new Date(y ?? 2028, mon + 1, 0).getDate()) return null;
  const year = y ?? (ymd(y0, mon, d) <= now ? y0 : y0 - 1);
  const t = ymd(year, mon, d);
  return point(t, dateLabel(t), { exact: true, ...(t > now ? { future: true } : {}), ...(y == null ? { ahead: point(ymd(year + 1, mon, d), dateLabel(ymd(year + 1, mon, d)), { exact: true, future: true }) } : {}) });
}

/** The longest period starting at words[i], as { len, time }, or null. */
export function timeAt(words, i, now) {
  const s = words.slice(i, i + 12).join(' ');
  let best = null;
  for (const [re, fn] of RULES) {
    const m = s.match(re);
    if (!m) continue;
    const len = m[0].split(' ').length;
    if (best && best.len >= len) continue;
    const time = fn(m, now);
    if (time) best = { len, time };
  }
  return best;
}

/** Every word the rules know, so the spelling fixer can use them. */
export const TIME_WORDS = [...Object.keys(MONTHS), ...Object.keys(WEEKDAYS), 'today', 'yesterday', 'tomorrow', 'week', 'weeks', 'month', 'months', 'quarter', 'quarters', 'year', 'years', 'since', 'past', 'ago', 'between', 'until', 'during', 'over', 'start', 'beginning', 'end', 'before', 'ytd', 'mtd', 'qtd', 'wtd'];
export const DAY_MS = DAY;
