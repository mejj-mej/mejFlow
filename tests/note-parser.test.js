import test from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeBankText, parseNote } from '../src/note-parser.js';
import { buildMemory, frequentNotes, shopKey } from '../src/memory.js';
import { ANY_ACCOUNT } from '../src/accounts.js';

const today = '2026-12-31'; // a Thursday
const read = (text, items = []) => parseNote(text, { today, memory: buildMemory(items) });
const brief = (text, items) => read(text, items).map(d => [d.label, d.amount, d.category]);
const expense = (description, amount, category, extra = {}) => ({ id: description + amount, kind: 'expense', description, merchant: description, amount, category, source: 'manual', transaction_date: '2026-12-20', ...extra });

test('a loose sentence keeps only what was bought', () => {
  assert.deepEqual(brief('oh I spend this on coffee'), [['Coffee', null, 'Food & Dining']]);
  assert.deepEqual(brief('oh i spent 150 on coffee'), [['Coffee', 15000, 'Food & Dining']]);
  assert.deepEqual(brief('bumili ako ng gamot 320'), [['Gamot', 32000, 'Health']]);
});
test('several items in one note, with the amount before or after', () => {
  const both = [['Coffee', 15000, 'Food & Dining'], ['Grab', 8000, 'Transportation']];
  assert.deepEqual(brief('coffee 150, grab 80'), both);
  assert.deepEqual(brief('coffee 150 grab 80'), both);
  assert.deepEqual(brief('150 coffee 80 grab'), both);
  assert.deepEqual(brief('coffee 150 tapos grab 80'), both);
  assert.deepEqual(brief('coffee and lunch 385'), [['Coffee and lunch', 38500, 'Food & Dining']]);
});
test('amount styles are read exactly and odd ones are left empty', () => {
  for (const [text, cents] of [['lunch 1.2k', 120000], ['lunch ₱1,234.50', 123450], ['lunch p99', 9900], ['lunch 50 pesos', 5000], ['lunch php 12.05', 1205]]) assert.equal(read(text)[0].amount, cents, text);
  assert.equal(read('coffee 1.005')[0].amount, null);
});
test('quantities, years and shop numbers are not money', () => {
  assert.deepEqual(brief('2 coffee 300'), [['2 coffee', 30000, 'Food & Dining']]);
  assert.deepEqual(brief('2027 planner 450'), [['2027 planner', 45000, 'Other']]);
  assert.deepEqual(brief('7-eleven 89'), [['7-Eleven', 8900, 'Groceries']]);
  assert.deepEqual(brief('13th month 20k'), [['13th month', 2000000, 'Salary']]);
});
test('dates in English and Filipino; one date covers the whole note', () => {
  for (const [text, date] of [['coffee 1 kahapon', '2026-12-30'], ['coffee 100 last friday', '2026-12-25'], ['coffee 100 dec 28', '2026-12-28'], ['rent 8000 12/01', '2026-12-01'], ['coffee 100 3 days ago', '2026-12-28'], ['coffee 100 feb 3', '2026-02-03'], ['coffee 100', today]]) assert.equal(read(text)[0].date, date, text);
  assert.deepEqual(read('groceries 1,842.75 dec 30').map(d => [d.amount, d.date]), [[184275, '2026-12-30']]);
  assert.deepEqual(read('coffee 150, grab 89 kahapon').map(d => d.date), ['2026-12-30', '2026-12-30']);
  assert.equal(parseNote('coffee 100 dec 30', { today: '2027-01-02', memory: buildMemory([]) })[0].date, '2026-12-30');
});
test('payment words set the account, and no bank is assumed', () => {
  assert.deepEqual(read('lunch 200 cash, netflix 549 cc, load 100 via gcash, grab 90').map(d => [d.label, d.payment]), [['Lunch', 'Cash'], ['Netflix', 'Credit card'], ['Load', 'GCash'], ['Grab', ANY_ACCOUNT]]);
  for (const main of ['Maya', 'Landbank', 'BPI']) assert.equal(parseNote('grab 90', { today, memory: buildMemory([]), main })[0].payment, main);
  assert.deepEqual(read('lunch 200 security bank, bpi debit card meds 90, shoes 900 debit card').map(d => [d.label, d.payment]), [['Lunch', 'Security Bank'], ['Meds', 'BPI'], ['Shoes', ANY_ACCOUNT]]);
  assert.deepEqual(read('milk tea bpi, meds 90 metrobank, book 300 unionbank').map(d => [d.label, d.payment]), [['Milk tea', 'BPI'], ['Meds', 'Metrobank'], ['Book', 'UnionBank']]);
  assert.equal(read('bdo to gcash 500')[0].ownMoney, true);
  assert.equal(read('lunch gcash 120')[0].ownMoney, false);
});
test('income is recognised without turning purchases into income', () => {
  assert.deepEqual(read('sweldo 25k').map(d => [d.kind, d.category]), [['income', 'Salary']]);
  assert.deepEqual(read('refund from shopee 300').map(d => [d.kind, d.category]), [['income', 'Other Income']]);
  assert.equal(read('birthday gift for mama 900')[0].kind, 'expense');
  assert.equal(read('i paid my client lunch 500')[0].kind, 'expense');
});
test('moving your own money is flagged, not counted as spending', () => {
  assert.equal(read('gcash cash in 500')[0].ownMoney, true);
  assert.equal(read('coffee 500 gcash')[0].ownMoney, false);
});
test('empty and noisy input gives nothing to save', () => {
  for (const text of ['', '   ', ',,,', null]) assert.deepEqual(read(text), []);
  assert.ok(read('a 1, '.repeat(200)).length <= 12);
});
test('your own habits beat the built-in words after two uses', () => {
  const once = [expense('Coffee beans', '400', 'Groceries')];
  assert.equal(read('coffee', once)[0].category, 'Food & Dining');
  assert.equal(read('coffee', [...once, expense('Coffee refill', '300', 'Groceries')])[0].category, 'Groceries');
  assert.equal(read('coffee beans', once)[0].category, 'Groceries');
});
test('unexplained bank lines teach nothing', () => {
  const guess = expense('Coffee', '400', 'Shopping', { source: 'import', notes: null });
  assert.equal(read('coffee', [guess, guess, guess])[0].category, 'Food & Dining');
  assert.equal(buildMemory([guess]).usual('coffee'), null);
});
test('usual price is the middle of recent prices; frequent notes need two uses', () => {
  const items = [expense('Coffee', '150', 'Food & Dining'), expense('coffee', '160', 'Food & Dining'), expense('Coffee', '900', 'Food & Dining'), expense('Shoes', '2000', 'Shopping')];
  assert.equal(buildMemory(items).usual('COFFEE'), 16000);
  assert.deepEqual(frequentNotes(items, { since: '2026-11-01' }), [{ label: 'Coffee', amount: 16000 }]);
  assert.deepEqual(frequentNotes(items, { since: '2026-12-30' }), []);
});
test('the same shop is recognised through bank noise', () => {
  assert.equal(shopKey('POS PURCHASE STARBUCKS 0123 BGC'), shopKey('Starbucks BGC PH'));
  assert.notEqual(shopKey('POS GRAB'), shopKey('POS SHELL'));
});
test('pasted bank text is told apart from a note', () => {
  assert.equal(looksLikeBankText('coffee 150, grab 80'), false);
  assert.equal(looksLikeBankText('i paid ₱150.00 for lunch with gcash and 80 for the grab home, then coffee'), false);
  assert.equal(looksLikeBankText('You have sent PHP 150.00 of GCash to MARIA S. on 12-30-2026 10:22 AM.'), true);
  assert.equal(looksLikeBankText('You paid P99.00 to 7-ELEVEN using your Maya Wallet on 30 Dec 2026.'), true);
  assert.equal(looksLikeBankText('BDO: You made a purchase of PHP 150.00 at STARBUCKS using your card on 12/30/2026'), true);
  assert.equal(looksLikeBankText('12/30/2026 POS GRAB 250.00 9,565.00\n12/29/2026 POS SHELL 185.00 9,815.00'), true);
});
