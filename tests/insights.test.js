import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedBalance, makeAnchor, readBalance, spreadGap } from '../src/balance.js';
import { comparedToLastMonth, dailyAllowance, dailySpending, repeatingPayments } from '../src/insights.js';
import { createNoteStore } from '../src/note-store.js';
import { ANY_ACCOUNT, accountOf } from '../src/accounts.js';

const tx = (date, amount, extra = {}) => ({ transaction_date: date, amount, kind: 'expense', description: 'Coffee', category: 'Food & Dining', payment_method: 'BDO', ...extra });
const draft = (label, amount = null) => ({ label, amount });

test('balance text is read exactly', () => {
  for (const [text, cents] of [['12,345.60', 1234560], ['₱500', 50000], ['0', 0], ['PHP 1.5', 150]]) assert.equal(readBalance(text), cents);
  for (const text of ['', '-5', 'abc', '1.234', '1e5']) assert.equal(readBalance(text), null);
});
test('only things that touch the account change the expected balance', () => {
  const before = [tx('2026-12-30', '100.00')];
  const anchor = makeAnchor(1000000, before, '2026-12-30', 'BDO');
  assert.equal(expectedBalance(anchor, before, 'BDO'), 1000000);
  const after = [...before, tx('2026-12-31', '185.00'), tx('2026-12-31', '50.00', { payment_method: 'Cash' }), tx('2026-12-31', '500.00', { kind: 'income', payment_method: null }), tx('2026-11-01', '999.00')];
  assert.equal(expectedBalance(anchor, after, 'BDO', 'BDO'), 1031500);
  assert.equal(expectedBalance(anchor, [], 'BDO'), 1010000);
  assert.deepEqual(['GCash', 'PayMaya', 'BPI credit card', 'Cash', 'BDO Unibank', 'Bank transfer', null, 'ShopeePay'].map(payment_method => accountOf({ payment_method }, 'BPI')), ['GCash', 'Maya', null, null, 'BDO', 'BPI', 'BPI', null]);
  assert.equal(accountOf({ payment_method: null }), null, 'no bank is assumed');
  const gcash = [...after, tx('2026-12-31', '70.00', { payment_method: 'GCash' })];
  assert.equal(expectedBalance({ balance: 20000, date: '2026-12-31', counted: 0 }, gcash, 'GCash'), 13000);
  assert.equal(expectedBalance(anchor, gcash, 'BDO', 'BDO'), 1031500);
});
test('what names no account follows the main account, even when it is picked or changed later', () => {
  const noted = date => tx(date, '100.00', { payment_method: null });
  const before = [noted('2026-12-30')], after = [...before, noted('2026-12-31')];
  const gcash = makeAnchor(50000, before, '2026-12-30', 'GCash'), maya = makeAnchor(20000, before, '2026-12-30', 'Maya');
  assert.deepEqual([expectedBalance(gcash, after, 'GCash'), expectedBalance(maya, after, 'Maya')], [50000, 20000]);
  assert.deepEqual([expectedBalance(gcash, after, 'GCash', 'GCash'), expectedBalance(maya, after, 'Maya', 'GCash')], [40000, 20000]);
  assert.deepEqual([expectedBalance(gcash, after, 'GCash', 'Maya'), expectedBalance(maya, after, 'Maya', 'Maya')], [50000, 10000]);
});
test('one unknown item takes the whole gap', () => {
  assert.deepEqual(spreadGap([draft('Coffee')], 18500, () => null), { drafts: [{ label: 'Coffee', amount: 18500, estimated: true }], left: 0 });
});
test('typed amounts stay, usual prices fill in, and the rest goes to the unknown item', () => {
  const usual = label => ({ Coffee: 15000 })[label] ?? null;
  const { drafts, left } = spreadGap([draft('Coffee'), draft('Grab', 8000), draft('Gift')], 50000, usual);
  assert.deepEqual(drafts.map(d => [d.label, d.amount]), [['Coffee', 15000], ['Grab', 8000], ['Gift', 27000]]);
  assert.equal(left, 0);
  assert.equal(drafts.reduce((sum, d) => sum + d.amount, 0), 50000);
});
test('two unknown prices are kept together instead of invented', () => {
  assert.deepEqual(spreadGap([draft('Gift'), draft('Toy')], 50000, () => null).drafts.map(d => [d.label, d.amount]), [['Gift, Toy', 50000]]);
});
test('too little or too much is reported, never hidden', () => {
  assert.equal(spreadGap([draft('Coffee', 10000)], 18500, () => null).left, 8500);
  const over = spreadGap([draft('Coffee', 20000), draft('Grab')], 18500, () => null);
  assert.equal(over.left, -1500);
  assert.equal(over.drafts[1].amount, null);
});
test('daily totals cover each day of the month in cents', () => {
  const days = dailySpending([tx('2026-02-03', '0.10'), tx('2026-02-03', '0.20'), tx('2026-02-28', '5'), tx('2026-02-03', '900', { kind: 'income' }), tx('2026-03-03', '7')], '2026-02');
  assert.equal(days.length, 28);
  assert.deepEqual([days[2].total, days[2].count, days[27].total], [30, 2, 500]);
});
test('daily allowance counts today and stops at zero', () => {
  assert.deepEqual(dailyAllowance({ budget: 100000, spent: 40000, month: '2026-12', today: '2026-12-30' }), { daysLeft: 2, perDay: 30000, over: 0 });
  assert.deepEqual(dailyAllowance({ budget: 100, spent: 400, month: '2026-12', today: '2026-12-31' }), { daysLeft: 1, perDay: 0, over: 300 });
  assert.equal(dailyAllowance({ budget: 1, spent: 0, month: '2026-11', today: '2026-12-31' }), null);
});
test('a running month is compared with the same days of last month', () => {
  const items = [tx('2026-12-05', '300'), tx('2026-11-05', '100'), tx('2026-11-25', '999')];
  assert.deepEqual(comparedToLastMonth(items, '2026-12', '2026-12-10'), { before: 10000, change: 20000, partial: true });
  assert.equal(comparedToLastMonth(items, '2026-11', '2026-12-10'), null);
});
test('bills repeat after two months, other things after three', () => {
  const bill = { description: 'Netflix', category: 'Subscriptions' };
  const found = repeatingPayments([tx('2026-12-05', '549', bill), tx('2026-11-05', '549', bill), tx('2026-12-06', '150'), tx('2026-11-06', '150')], '2026-12-31');
  assert.deepEqual(found, [{ label: 'Netflix', category: 'Subscriptions', amount: 54900, next: '2027-01-05' }]);
  assert.equal(repeatingPayments([tx('2026-05-05', '549', bill), tx('2026-04-05', '549', bill)], '2026-12-31').length, 0);
});
test('waiting notes are separate per account and survive damaged storage', () => {
  const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const note = { id: '1', label: 'Coffee', text: 'coffee', category: 'Food & Dining', date: '2026-12-31', kind: 'expense' };
  const check = { balance: 5, date: '2026-12-31', counted: 0 }, empty = { main: ANY_ACCOUNT, notes: [], anchors: {}, moves: [], debts: [] };
  const debt = { id: 'd', person: 'Ana', direction: 'out', amount: 50000, date: '2026-12-31', payment: null, note: '' };
  const move = { transaction_date: '2026-12-31', amount: '500.00', kind: 'expense', payment_method: 'BDO', merchant: 'GCASH CASH IN' };
  const mine = createNoteStore('a', storage);
  assert.equal(mine.save({ main: 'GCash', notes: [note], anchors: { GCash: check }, moves: [move], debts: [debt] }), true);
  assert.deepEqual(mine.load(), { main: 'GCash', notes: [note], anchors: { GCash: check }, moves: [move], debts: [debt] });
  assert.deepEqual(createNoteStore('b', storage).load(), empty);
  data.set('mejflow:notes:v1:a', '{"notes":[{"id":1}],"anchor":{"balance":"x"},"moves":[{"amount":"-1"}],"debts":[{"id":"x","person":"","amount":1.5}]}');
  assert.deepEqual(mine.load(), empty);
  data.set('mejflow:notes:v1:a', JSON.stringify({ notes: [], anchor: check }));
  assert.deepEqual([mine.load().anchors, mine.load().main], [{ BDO: check }, 'BDO'], 'a check from the BDO-only version still counts the same way');
  data.set('mejflow:notes:v1:a', JSON.stringify({ main: 'Not a bank' }));
  assert.equal(mine.load().main, ANY_ACCOUNT);
  data.set('mejflow:notes:v1:a', 'not json');
  assert.deepEqual(mine.load(), empty);
  assert.equal(createNoteStore('a', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }).save(empty), false);
});
