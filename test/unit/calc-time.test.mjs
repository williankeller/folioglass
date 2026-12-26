// Dates and periods in Ask's calculator. Every expected date was worked out by
// hand from a calendar, not from the code.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York'; // a zone with daylight saving time
const { timeAt, shift, calendar, forChange } = await import('../../extension/data/calc-time.js');

const two = (n) => String(n).padStart(2, '0');
const show = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const at = (y, m, d, h = 15) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 16); // a Wednesday

/** "from to" in days, "unclear", or null; only when the whole phrase was understood. */
function read(phrase, now = NOW) {
  const words = phrase.split(' ');
  const r = timeAt(words, 0, now);
  if (!r) return null;
  if (r.unclear) return 'unclear';
  assert.equal(r.len, words.length, `"${phrase}" was only partly read`);
  return `${show(r.time.from)} ${show(r.time.to)}`;
}
const check = (now, table) => { for (const [phrase, want] of Object.entries(table)) assert.equal(read(phrase, now), want, `${phrase} on ${show(now)}`); };

test('days and calendar periods', () => {
  check(NOW, {
    today: '2026-12-16 2026-12-16',
    yesterday: '2026-12-15 2026-12-15',
    tomorrow: '2026-12-17 2026-12-17',
    'this week': '2026-12-14 2026-12-16', // weeks start on Monday
    'last week': '2026-12-07 2026-12-13',
    'next week': '2026-12-21 2026-12-27',
    'this month': '2026-12-01 2026-12-16',
    'last month': '2026-11-01 2026-11-30',
    'the previous month': '2026-11-01 2026-11-30',
    'next month': '2027-01-01 2027-01-31',
    'this quarter': '2026-10-01 2026-12-16',
    'last quarter': '2026-07-01 2026-09-30',
    'this year': '2026-01-01 2026-12-16',
    'year to date': '2026-01-01 2026-12-16',
    ytd: '2026-01-01 2026-12-16',
    'so far this year': '2026-01-01 2026-12-16',
    'all year': '2026-01-01 2026-12-16',
    'last year': '2025-01-01 2025-12-31',
    'last yr': '2025-01-01 2025-12-31',
    'in 2025': '2025-01-01 2025-12-31',
    'the rest of the year': '2026-12-16 2026-12-31',
    'end of last month': '2026-11-30 2026-11-30',
  });
});

test('rolling periods count back from today, unlike calendar ones', () => {
  check(NOW, {
    'past 7 days': '2026-12-09 2026-12-16',
    'the past week': '2026-12-09 2026-12-16',
    'this past month': '2026-11-16 2026-12-16',
    'the last month': '2026-11-16 2026-12-16',
    'last 90 days': '2026-09-17 2026-12-16', // 16 in Dec + 30 + 31 + 13 left of Sep
    'last 6 mo': '2026-06-16 2026-12-16',
    'past 6m': '2026-06-16 2026-12-16',
    'last 30 d': '2026-11-16 2026-12-16',
    'past 24 hours': '2026-12-15 2026-12-16',
    'the last twelve months': '2025-12-16 2026-12-16',
    'the next 90 days': '2026-12-16 2027-03-16', // 15 left of Dec + 31 + 28 + 16
    'a couple of weeks ago': '2026-12-02 2026-12-02',
    'ten days ago': '2026-12-06 2026-12-06',
    'a month ago': '2026-11-16 2026-11-16',
    'last 0 days': null,
  });
  // "Last 24 hours" is one rolling day, not the calendar day before.
  assert.deepEqual([timeAt(['past', '24', 'hours'], 0, NOW).time.unit, timeAt(['past', '24', 'hours'], 0, NOW).time.rolling], ['day', true]);
  // "My 3 month return" is a period only before a word like "return".
  assert.equal(timeAt(['3', 'month', 'return'], 0, NOW).len, 2);
  assert.equal(timeAt(['10', 'year', 'treasury'], 0, NOW), null);
});

test('since', () => {
  check(NOW, {
    'since the beginning of the year': '2026-01-01 2026-12-16',
    'since the start of november': '2026-11-01 2026-12-16',
    'since october': '2026-10-01 2026-12-16',
    'since oct 5th': '2026-10-05 2026-12-16',
    'since 2025': '2025-01-01 2026-12-16',
    'since monday': '2026-12-14 2026-12-16',
    'since last month': '2026-11-16 2026-12-16',
    'since the end of october': '2026-10-31 2026-12-16',
    'since dec 28': '2025-12-28 2026-12-16', // this year's hasn't come yet
    'since last year': 'unclear',
    'since wednesday': 'unclear', // today is one
  });
});

test('months: the latest one, with the coming one kept for future questions', () => {
  check(NOW, {
    'in march': '2026-03-01 2026-03-31',
    'in december': '2026-12-01 2026-12-16',
    'last december': '2025-12-01 2025-12-31', // this one isn't over
    'last march': 'unclear', // this year's or last year's?
    'next march': '2027-03-01 2027-03-31',
    'nov 2025': '2025-11-01 2025-11-30',
    march: null, // also a verb
    may: null,
  });
  const march = timeAt(['in', 'march'], 0, NOW).time;
  assert.equal(`${show(march.ahead.from)} ${show(march.ahead.to)}`, '2027-03-01 2027-03-31');
  assert.equal(timeAt(['in', 'december'], 0, NOW).time.ahead, undefined);
});

test('January looks back into last year', () => {
  check(at(2027, 1, 15), {
    'last month': '2026-12-01 2026-12-31',
    'last december': '2026-12-01 2026-12-31',
    'last quarter': '2026-10-01 2026-12-31',
    'in december': '2026-12-01 2026-12-31',
    'last january': '2026-01-01 2026-01-31',
    'this january': '2027-01-01 2027-01-15',
    'next february': 'unclear', // in two weeks, or in 2028?
  });
  check(at(2027, 1, 1), { 'last week': '2026-12-21 2026-12-27', 'this week': '2026-12-28 2027-01-01', yesterday: '2026-12-31 2026-12-31' });
});

test('month ends and leap years', () => {
  check(at(2026, 3, 31), { 'a month ago': '2026-02-28 2026-02-28', 'last month': '2026-02-01 2026-02-28', 'over the next month': '2026-03-31 2026-04-30' });
  check(at(2024, 3, 30), { 'a month ago': '2024-02-29 2024-02-29', 'last month': '2024-02-01 2024-02-29' });
  check(at(2024, 2, 29), { 'a year ago': '2023-02-28 2023-02-28', 'the past year': '2023-02-28 2024-02-29', 'feb 29': '2024-02-29 2024-02-29' });
  assert.equal(show(shift(at(2026, 12, 31), 2, 'month')), '2027-02-28');
  assert.equal(show(shift(at(2026, 11, 30), -1, 'quarter')), '2026-08-30');
});

test('Mondays, Sundays and weekday names', () => {
  check(at(2026, 12, 14), { 'this week': '2026-12-14 2026-12-14', 'last week': '2026-12-07 2026-12-13', 'last monday': '2026-12-07 2026-12-07', 'on monday': 'unclear', 'last friday': '2026-12-11 2026-12-11' });
  check(at(2026, 12, 20), { 'this week': '2026-12-14 2026-12-20', 'last week': '2026-12-07 2026-12-13', 'next week': '2026-12-21 2026-12-27', 'last sunday': '2026-12-13 2026-12-13' });
  check(NOW, { 'on monday': '2026-12-14 2026-12-14', friday: '2026-12-11 2026-12-11', 'next friday': 'unclear', 'this friday': 'unclear', 'coming friday': '2026-12-18 2026-12-18', sat: null });
  assert.equal(timeAt(['coming', 'friday'], 0, NOW).time.future, true);
});

test('days when the clocks change still run from midnight to midnight', () => {
  // US clocks went forward on Mar 8 and back on Nov 1, 2026.
  const spring = timeAt(['yesterday'], 0, at(2026, 3, 9)).time;
  assert.equal(`${show(spring.from)} ${clock(spring.from)} ${show(spring.to)} ${clock(spring.to)}`, '2026-03-08 00:00 2026-03-08 23:59');
  assert.equal(spring.to + 1 - spring.from, 23 * 3600e3);
  const autumn = timeAt(['yesterday'], 0, at(2026, 11, 2)).time;
  assert.equal(`${show(autumn.from)} ${clock(autumn.from)} ${show(autumn.to)} ${clock(autumn.to)}`, '2026-11-01 00:00 2026-11-01 23:59');
  assert.equal(autumn.to + 1 - autumn.from, 25 * 3600e3);
  check(at(2026, 3, 9), { 'past 7 days': '2026-03-02 2026-03-09', 'last week': '2026-03-02 2026-03-08' });
  const [a, b] = calendar(at(2026, 11, 1), 'week');
  assert.equal(`${show(a)} ${clock(a)} ${show(b)} ${clock(b)}`, '2026-10-26 00:00 2026-11-01 23:59');
});

test('quarters and halves by name', () => {
  check(NOW, {
    q3: '2026-07-01 2026-09-30',
    'in q4': '2026-10-01 2026-12-16',
    'q1 2025': '2025-01-01 2025-03-31',
    'the third quarter': '2026-07-01 2026-09-30',
    'the first half of 2026': '2026-01-01 2026-06-30',
    'the second half of the year': '2026-07-01 2026-12-16',
    'last q2': 'unclear',
  });
  check(at(2026, 2, 10), { q3: '2025-07-01 2025-09-30' });
});

test('exact dates, and dates that do not exist', () => {
  check(NOW, {
    'nov 27': '2026-11-27 2026-11-27',
    'on november 27th 2025': '2025-11-27 2025-11-27',
    'on the 3rd of december': '2026-12-03 2026-12-03',
    '5 may': '2026-05-05 2026-05-05',
    '12/05': '2026-12-05 2026-12-05', // month first, as Robinhood writes it
    '12/25': '2025-12-25 2025-12-25',
    '11/3/25': '2025-11-03 2025-11-03',
    '2026-11-05': '2026-11-05 2026-11-05',
    'on 1/2': '2026-01-02 2026-01-02',
    '1/2': null, // a half, more likely
    '24/7': null,
    '2/30': 'unclear',
    'feb 30': 'unclear',
    'feb 29': 'unclear', // 2026 has none
    'feb 29 2028': '2028-02-29 2028-02-29',
    2000: null, // more likely an amount
    'over the summer': null,
  });
  assert.equal(timeAt(['dec', '16'], 0, NOW).time.today, true);
  // A number after a month isn't always a day.
  assert.equal(timeAt(['in', 'november', '10', 'shares'], 0, NOW).len, 2);
});

test('ranges', () => {
  check(NOW, {
    'between oct 1 and nov 15': '2026-10-01 2026-11-15',
    'from october to november': '2026-10-01 2026-11-30',
    'nov 1 to 15': '2026-11-01 2026-11-15',
    'from oct 1 to today': '2026-10-01 2026-12-16',
    'oct 1 to nov 15 2025': '2025-10-01 2025-11-15',
    'between november and january': '2025-11-01 2026-01-31',
    'between 10/1 and 11/15': '2026-10-01 2026-11-15',
    'between nov 15 and dec 28': 'unclear', // Dec 28 is ahead, or last year's
  });
  // Words after the range are left for the rest of the reader.
  assert.equal(timeAt('between oct 1 and nov 15 did i buy'.split(' '), 0, NOW).len, 6);
});

test('until a coming date', () => {
  check(NOW, {
    'before the end of january': '2026-12-16 2027-01-31',
    'by march 3': '2026-12-16 2027-03-03', // that day counts
    'before march 3': '2026-12-16 2027-03-02', // and here it doesn't
    'by january': '2026-12-16 2026-12-31',
    'before november': 'unclear', // the one just gone, or next year's?
  });
});

test('halves, trailing spans and a price change since yesterday', () => {
  check(NOW, {
    h1: '2026-01-01 2026-06-30', 'h2 2025': '2025-07-01 2025-12-31', 'in the first half of 2026': '2026-01-01 2026-06-30',
    'ttm': '2025-12-16 2026-12-16', 'trailing 12 months': '2025-12-16 2026-12-16', '14 d': '2026-12-02 2026-12-16',
    'this month to date': '2026-12-01 2026-12-16', 'before one month': '2026-11-16 2026-11-16', 'by eoy': '2026-12-16 2026-12-31',
  });
  // Yesterday's dividend is "since yesterday"; a price moves since yesterday's close.
  const { time } = timeAt(['since', 'yesterday'], 0, NOW);
  assert.equal(show(time.from), '2026-12-15');
  assert.equal(show(forChange(time).from), '2026-12-16');
  assert.equal(forChange(timeAt(['this', 'week'], 0, NOW).time).from, calendar(NOW, 'week')[0]);
});
