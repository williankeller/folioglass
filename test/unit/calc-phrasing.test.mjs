// How real people write: greetings, polite wrappers, slang, roundabout prices,
// questions with two honest readings, two periods, something left out. The
// numbers are the made-up account's, worked out by hand from its fixture:
// 52 NVDA at $186.50 is $9,698.00, bought at $71.24 for $3,704.48, so up $5,993.52.
// Every group of phrasings comes with near misses that must not be read the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { plain } from '../../extension/data/calc-phrase.js';
import { isForModel, nextMemory } from '../../extension/data/asking.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const account = makeAccount(NOW);
const book = makeBook(account);
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' | ');
const near = (r, v) => r.parts.some((p) => p.values?.some((x) => Math.abs(x.v - v) < 0.006));
/** [question, ...numbers that must be in the answer]. */
function answers(rows, b = book) {
  for (const [q, ...values] of rows) {
    const r = calculate(q, b);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    for (const v of values) assert.ok(v instanceof RegExp ? v.test(say(r)) : near(r, v), `${q}: wanted ${v}, got ${say(r)} ${JSON.stringify(r.parts[0].values)}`);
  }
}
function declines(list, why = null, b = book) {
  for (const q of list) { const r = calculate(q, b); assert.equal(r.status, 'declined', `${q}: ${say(r)}`); if (why) assert.match(say(r), why, q); }
}

test('what people say around a question changes nothing', () => {
  answers([
    ['hey siri whats my balance', 58951.9], ['Ok Google, what is my balance?', 58951.9], ['alexa, how much money do i have in my account', 58951.9],
    ['could you please pull up my balance for me', 58951.9], ['would you mind telling me how much cash i have', 1318.55], ["i'd like you to tell me how much nvda i own", 9698],
    ['i was wondering how much cash i have', 1318.55], ['Yes! How much cash do I have, if you don’t mind?', 1318.55], ['let’s check my balance', 58951.9], ['i need my balance', 58951.9],
    ['can u show me my last 3 transactions', 713.6, 750, 41.28], ['read off to me the last five transactions', 713.6, 750, 41.28, 271, 0.52], ['gimme the price of tesla', 481.2], ['wut is my balance', 58951.9], ['how r my stocks doin rn', -331.74],
    ['how much u think i made this week', -381.69], ['how much is in how much is in my account', 58951.9],
  ]);
  // The question is shown as it was written.
  assert.equal(calculate('hey siri whats my balance', book).parts[0].question, 'hey siri whats my balance');
  assert.equal(plain('how much is NVDA worth'), 'how much is NVDA worth');
  // Not wrappers: a company, a condition, an order, someone else's question.
  declines(['google stock price', 'siri stock price', 'can you buy me 5 shares of apple', 'get me 5 shares of apple', 'let me know when apple hits 300', 'tell me if i should sell nvda', 'show me how to buy nvda', 'i want to get 10 shares of tesla', 'how are you doing']);
  answers([['say nvda drops 20% what’s my account worth', 57012.3], ['let me know if nvda is down 10% what do i lose', -969.8]]);
});

test('"if" and "whether" after a wrapper ask, they don’t suppose', () => {
  answers([['can you let me know if my account is up today', -331.74], ['do you know if i’m up this month', 1074.89], ['tell me whether nvda is up today', -2.35], ['could you check if i have any cash', 1318.55]]);
  declines(['tell me if i had sold nvda', 'do you know if apple will go up', 'let me know if i should buy', 'tell me if nvda is a good buy', 'see if you can beat the market']);
});

test('details, information, summaries', () => {
  answers([
    ['can you give me information about my nvda position', 9698], ['give me details on my last trade', 713.6], ['i need to know something about my latest transaction', 713.6, 4, 178.4], ['dividend information for ko', 89.74],
    ['give me a summary of my portfolio', 58951.9, 1318.55, -331.74, 16682.02], ['what’s the status of my account', 58951.9], ['portfolio overview', 58951.9], ['any update on nvda', -2.35, 5993.52],
  ]);
  declines(['status of my deposit', 'status of my order', 'what’s up with my deposit', 'summary of the news', 'details on how dividends work', 'summary of nvda’s 10-k', 'account information', 'what does overview mean']);
});

test('one share’s price, however it is asked', () => {
  for (const q of ['for how much is apple selling', 'what is apple trading at right now', 'how much is apple stock going for', 'how much would it cost to buy a share of apple', 'cost of one share of apple', 'how much is a stock of apple worth', 'how expensive is an apple share', 'apple stock rate', 'tell me the current rate of apple stock', 'what are apple shares selling for', 'what price is apple at', 'what’s the going rate for apple stock', 'list the curent price of apple shares', 'latest price of apple', 'what’s the market price of apple', 'how much would one share of apple cost me', 'what is the stock of apple', 'what’s the value of an apple share']) answers([[q, 271.3]]);
  answers([['micro soft price', 484.2], ['value of one bitcoin', 88250], ['how much are apple and microsoft shares', 271.3, 484.2], ['what are the latest prices of my stocks', 186.5, 612.4, 271.3], ['which of my stocks is the cheapest', 27.45], ['what’s the most expensive stock i own', 612.4]]);
  // "Stock value" can be one share or all of yours: both are given, or it says which.
  answers([['what is the stock value of palantir', 754.4], ['how much is tesla stock', 481.2, 2406]]);
  declines(['how much is amazon stock', 'how much is netflix'], /don’t hold/);
  declines(['what does apple sell', 'how much does apple sell', 'what is the current interest rate', 'what is the rate of my dividends', 'what’s the inflation rate', 'is nvda too expensive to buy', 'price range of nvda', 'how much is a share', 'my spending power', 'earnings per share of nvda']);
});

test('a closing price comes from a saved day, and today’s price is never called one', () => {
  answers([['what did nvidia close at yesterday', /at \$190\.99 on Dec 15, 2026/], ['closing price of apple on friday', /on Dec 11, 2026/], ['difference between yesterdays and todays price for apple', 0.84, 271.3], ['is apple higher than yesterday', 0.84], ['is apple higher than last week', /^Yes\. AAPL is up 1\.7%/]]);
});

test('"how is it doing" says today and since you bought', () => {
  // Today −2.35%: 9,698 − 9,698 ÷ 0.9765 = −233.39.
  for (const q of ['how is nvda doing', 'how’s nvidia been doing', 'is nvda going up', 'is nvidia stock doing well', 'nvda performance', 'has nvidia stock gone up', 'how is nvidia doing in the stock market', 'what’s going on with nvda', 'how is nvda trending']) answers([[q, -2.35, -233.39, 5993.52]]);
  answers([
    ['how are apple and disney doing', 63.28, 2483.6, -7.5, -327.6], ['how are my stocks doing', -125.42, -331.74, 10917.02, 16682.02], ['are my stocks going up or down', 5, 7, -331.74, 16682.02], ['how is my portfolio performing', 16682.02, -331.74], ['is my crypto up', -69.48, 1127.7],
    ['how is nvda doing today', -2.35], ['how did my stocks do today', -125.42, -331.74], ['have stocks gone up or down today for tesla', 1.92], ['have nvidia shares gone up today', -2.35],
  ]);
  // Your own gain on it stays since you bought.
  assert.doesNotMatch(say(calculate('how much am i up on nvda', book)), /today/);
  declines(['how will apple do this week', 'is nvda going up tomorrow', 'will my stocks go up', 'how is the stock market doing', 'are stocks going up', 'is ko increasing its dividend', 'how is apple expected to do', 'is nvda growing its earnings', 'how would nvda do in a recession', 'what is the current market trend', 'did nvda go up 5% today']);
});

test('how something is doing when what you paid wasn’t read', () => {
  const b = makeBook({ ...account, details: null });
  answers([['how is nvda doing', -2.35], ['are my stocks going up', -331.74]], b);
  assert.match(calculate('how is nvda doing', b).parts[0].notes.join(' '), /haven’t read what you paid/);
});

test('spending is money put into buys', () => {
  // This month: 4 × 178.40 + 10 × 27.10 = 713.60 + 271.00. November: 598.75 + 2 × 264.20.
  answers([
    ['where did all my money go this month', 984.6], ['how much money have i dropped this month', 984.6], ['what was my spending last month', 1127.15], ['total spending this month', 984.6], ['have i spent a lot this month', 984.6],
    ['what have my expenditures been at ko', 2650.5], ['check my spending history', 713.6, 271, 598.75, 528.4, 344], ['how much did i spend on the 10th', 713.6], ['how much do i spend a month', 8270.75 / 12],
  ]);
  // Before the record starts: what is known, and that it isn't the whole answer. 28 × 182.60 = 5,112.80.
  answers([['how much have i spent on apple since 2019', 5112.8, 528.4, /can’t see trades before Nov 17, 2025/]]);
  declines(['how much did i spend on gas', 'how much did i spend at apple last year', 'how much are my living expenses', 'what is my spending limit', 'how much did the price of gas go up']);
});

test('income in other words', () => {
  answers([
    ['what do i make yearly', 563.64], ['how much money do i bring in', 563.64], ['how much am i earning per month', 46.97], ['what is my monthly payout', 551.64 / 12], ['how much should my income be for the month', 41.8, 64.75, 72.85],
    ['what’s my estimated annual income', 574.99], ['when is my next payout', 8.1], ['where is my dividend', 22.95, 41.28], ['how much money have i earned', 16682.02, 556.75],
  ]);
  declines(['what’s my hourly wage', 'how much do i make at my job', 'what is my income after taxes', 'where is my deposit', 'where does my dividend come from', 'what are my earnings', 'when is nvda earning', 'how much can i expect on my next check']);
});

test('money left, and money kept elsewhere', () => {
  answers([['is there any money left', 1318.55], ['how much have i got left', 1318.55], ['what is my available balance', 1318.55], ['is there any money in my account', 58951.9], ['did any money come into my account this month', 750], ['how much money went into my account last month', 500],
    ['check my bank balance', 58951.9, 1318.55, /can’t see your bank/], ['how much money is in my bank account', 58951.9, /can’t see your bank/]]);
  declines(['what is my chase balance', 'how much do i have in my bank of america account'], /only see your Robinhood/);
  declines(['how much do i have in the bank', 'what’s my savings balance', 'how much did i move to my bank account', 'is my bank account safe', 'is there any cash in voo', 'how much do i owe', 'do i have any cash left over from selling disney', 'what is my credit card balance']);
});

test('days of the month', () => {
  answers([['what did i buy on the 10th', 713.6], ['my transactions on the 7th', 41.28], ['transactions on the first of this month', 0], ['transactions since the 5th', 713.6, 750, 41.28], ['show transactions between the 5th and the 12th', 713.6, 750, 41.28], ['what was my balance on the 10th', /on Dec 10, 2026/], ['transactions for the month of november', 11], ['transactions for the date of the 23rd', /Nov 23, 2026/]]);
  declines(['the 10th biggest holding', 'my 10th trade', 'what did i buy on the 31st of last month', 'how much did i spend on the 45th', 'what will nvda be worth on the 23rd', 'is the 23rd a trading day']);
});

test('"a few" is answered only when it doesn’t matter how many', () => {
  answers([['what have i bought in the last few days', 0]]);
  declines(['transactions over the past few weeks', 'how much did i make in the last few days', 'dividends in the past few months'], /Say how many/);
  declines(['how much did i spend on food in the last few days'], /food/);
});

test('two periods: both, and the difference', () => {
  // 984.60 − 1,127.15 = −142.55; dividends 41.80 − 74.78 = −32.98.
  answers([
    ['did i spend more this month than last month', /^No\. /, 984.6, 1127.15, -142.55], ['did i spend less this month than last', /^Yes\. /, -142.55], ['how much more did i spend in november than october', 1127.15 - 344], ['compare my spending this month and last month', -142.55],
    ['did i get more dividends this month than last month', /^No\. /, -32.98], ['is my income up from last month', 41.8, 77.65], ['difference in dividends between october and november', 74.78], ['am i up more this week than last week', /^No\. /, -381.69, 1228.07], ['did i make more today than yesterday', /^No\. /, -331.74],
    ['did nvda do better this week than last week', /^No\. /], ['which was better this week or last week', /Last week was \$1,609\.76 better/],
  ]);
  declines(['did i make more this month than last month', 'did i spend more this month on nvda than voo', 'were dividends higher in 2025 than 2024', 'how does this month compare to last month', 'did i spend more than 500 this month']);
});

test('two holdings in one question about a change', () => {
  answers([['how much did nvda and aapl change this week', -275.08, 25.2], ['nvda and ko this month', -75.84, 121.5], ['which did better this month nvda or apple', /NVDA is −0\.8%.*AAPL is \+3\.1%/]]);
  declines(['nvda and netflix this week', 'nvda and apple next week', 'did i buy more nvda than apple this month']);
});

test('leaving something out', () => {
  // This month 1,074.89 in all, −75.84 of it NVDA. Today −331.73 in all, 45.32 of it TSLA.
  answers([
    ['how much did i make this month excluding nvda', 1150.73], ['excluding nvda, how much did i make this month', 1150.73], ['how much did i make on everything but nvda this month', 1150.73], ['how much did i make today without tesla', -377.05], ['how did my portfolio do this week without crypto', -307.72],
    ['biggest holding besides voo', 9698], ['what’s my smallest holding besides pltr', 1006.2], ['biggest holding besides nvda', 14697.6], ['largest holding not counting etfs', 9698],
    ['dividends this month excluding ko', 41.8], ['dividends this year excluding ko', 455.01], // 544.75 − 89.74
  ]);
  declines(['biggest holding besides nvda last month', 'is nvda my biggest holding besides voo', 'biggest dividend besides ko', 'how much did i make this month excluding dividends', 'how much did i spend this month excluding nvda', 'biggest holding besides netflix', 'how much did i make this month excluding netflix']);
});

test('second biggest, more than half', () => {
  answers([['what’s my second biggest holding', 9698], ['third largest position', 7596.4], ['my 2nd biggest stock', 9698, 7596.4], ['is nvda more than half of my portfolio', /^No/], ['do i have over half my portfolio in stocks', /^Yes/], ['is nvda less than a quarter of my portfolio', /^Yes/]]);
  declines(['second best stock', 'what’s the second dividend i got', 'which was my second trade', 'is more than half of my portfolio in tech', 'nvda more than half of voo', 'are more than half my stocks up']);
});

test('asked for fun', () => {
  answers([['am i a millionaire', 58951.9, 941048.1], ['am i rich yet?', 58951.9], ['how close am i to being a millionaire', 941048.1], ['how much more do i need to become a millionaire', 941048.1]]);
  declines(['when will i be a millionaire', 'am i rich enough to retire', 'can i get rich', 'how rich is warren buffett', 'what should i do to be a millionaire', 'how much do i need to invest monthly to be a millionaire']);
});

test('arithmetic on a percent', () => {
  // 1 ÷ 0.8 = 1.25; 1 ÷ 0.5 = 2; 1 ÷ 0.75 = 1.3333.
  answers([
    ['if i lose 20%, what rate of return do i need to break even?', 25], ['if my portfolio drops 50% how much does it need to gain to recover', 100], ['after a 20% loss what gain do i need to break even', 25], ['how much gain to recover from a 20% loss', 25], ['if a stock falls 25% how much does it have to go up to get back to even', 100 / 3], ['my portfolio is down 20%, what do i need to get back to even', 25],
    ['if i invest $500 and it goes up 20% how much do i have', 100, 600], ['if i put $1000 in and it drops 15% how much do i lose', 150, 850], ['what is $1000 after a 60% gain', 600, 1600], ['what is 15% of 2000', 300], ['what’s 3% of $58,000', 1740],
  ]);
  declines(['if i lose 20% in nvda what do i need to break even', 'if i lose 20% a year how long to recover', 'if i lose 20% then lose 10% what gain do i need to break even', 'if i invest 1000 and it goes up 10% every year how much do i have', 'if i invest 10000 at 7% a year how much will i have in 10 years', 'if i invest $1000 a month and it goes up 10%', 'if i had invested $1000 and it went up 60% what would i have', 'if i invest $1000 and it goes up 10% and then drops 10%', 'what is 10% more than 500', 'what’s 10% of my dividends']);
});

test('buying with a sum, and transactions by size', () => {
  // 800 ÷ 271.30 = 2.948765.
  answers([['how many shares of apple can i get for 800$', 800 / 271.3, 2], ['how many shares of apple will 800 dollars buy', 2], ['if i have 800 dollars how many apple shares can i buy', 2], ['do i have enough cash for 3 shares of apple', /^Yes/], ['how much would it cost to buy 10 shares of nvda', 1865]]);
  answers([['transactions over $700 this month', 713.6, 750], ['transactions under $10 this month', 0.52], ['do i have any pending transactions', 22.95, 1], ['transactions involving palantir', 0.07]]);
  declines(['can i get my average cost down to 100', 'my last transactions over $500', 'transactions over 10%']);
});

test('money coming in, the biggest item, lists', () => {
  // This month: 750.00 deposited; 41.28 from VOO and 0.52 from NVDA.
  answers([['what money came in this month', 791.8, 750, 41.8], ['how much money did i receive last month', 577.65, 500, 77.65], ['largest transaction this month', 750], ['smallest transaction last month', 0.07], ['how many purchases did i make in november', 2, 1127.15], ['show me everything i bought in november', 1127.15],
    ['which of my stocks are doing badly', -327.6, -136.5, 2], ['what stocks are up today', 5], ['is my balance above 60000', /^No/], ['do i have at least 50000 in my account', /^Yes/]]);
  assert.doesNotMatch(say(calculate('which of my stocks are doing badly', book)), /NVDA/);
  declines(['what’s my best transaction', 'is everything i bought up', 'how much did my trades came in', 'is nvda over 5000', 'what’s the difference between a stock and an etf', 'how much is a dollar worth', 'remind me to check my stocks', 'when will my money come in']);
});

test('awkward accounts say what they can', () => {
  const margin = makeBook({ ...account, snap: { ...account.snap, buyingPower: 90000 } });
  assert.doesNotMatch(say(calculate('check my bank balance', margin)), /90,000/);
  assert.doesNotMatch(say(calculate('portfolio summary', margin)), /90,000/);
  for (const q of ['how is nvda doing', 'am i rich', 'where is my dividend', 'biggest holding besides nvda', 'portfolio summary', 'check my bank balance', 'did i spend more this month than last month']) assert.equal(calculate(q, makeBook({ now: NOW })).status, 'declined', q);
});

test('what goes to a model, and what "it" is, use the question’s own words', () => {
  const r = calculate('hey google, how is nvda doing', book);
  assert.equal(nextMemory(r, book).sym, 'NVDA');
  const why = calculate('hey siri, why did nvda fall', book);
  assert.equal(nextMemory(why, book).sym, 'NVDA');
  assert.ok(isForModel(why.parts[0], book));
});
