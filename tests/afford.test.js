import test from 'node:test';
import assert from 'node:assert/strict';
import { affordPlan, readQuestion } from '../src/afford.js';
import { everydaySpending, nextPayday, weeklyRecap } from '../src/insights.js';

const today = '2026-12-31';
const tx = (date, amount, extra = {}) => ({ transaction_date: date, amount, kind: 'expense', description: 'Lunch', category: 'Food & Dining', payment_method: 'BDO', ...extra });
const pay = date => tx(date, '20000', { kind: 'income', category: 'Salary', description: 'Payroll' });
const bill = date => tx(date, '549', { description: 'Netflix', category: 'Subscriptions' });
const plan = (amount, extra = {}) => affordPlan({ amount, category: 'Shopping', items: [], moves: [], anchors: { BDO: { balance: 1000000, date: today, counted: 0 } }, people: [], budgets: [], today, ...extra });

test('questions are told apart from notes', () => {
  for (const [text, rest] of [['Can I afford shoes 1500?', 'shoes 1500'], ['can i still buy a bag 900', 'a bag 900'], ['kaya ko pa ba shoes 1500', 'shoes 1500'], ['kaya ba ang shoes 1500?', 'shoes 1500'], ['shoes 1500 kaya ba?', 'shoes 1500'], ['Can I afford ', '']]) assert.equal(readQuestion(text), rest, text);
  for (const text of ['', 'coffee 150', 'canton 40', 'kaya toast 90', 'buy milk 80']) assert.equal(readQuestion(text), null, text);
});
test('payday comes from the last two, and stops when pay stops', () => {
  assert.equal(nextPayday([pay('2026-12-15'), pay('2026-12-30')], today), '2027-01-14');
  assert.equal(nextPayday([pay('2026-11-30'), pay('2026-12-30')], today), '2027-01-30');
  assert.equal(nextPayday([pay('2026-12-30')], today), null);
  assert.equal(nextPayday([pay('2026-06-15'), pay('2026-06-30')], today), null);
});
test('everyday spending leaves out bills and needs a week of records', () => {
  assert.equal(everydaySpending([tx(today, '100')], today), null);
  assert.equal(everydaySpending([tx('2026-12-22', '100'), tx(today, '200'), bill('2026-12-25'), tx('2026-12-24', '8000', { category: 'Rent & Housing' })], today), 3000);
});
test('bills, utang and the price all come off the balance', () => {
  const items = [bill('2026-11-05'), bill('2026-12-05')];
  const result = plan(150000, { items, people: [{ net: -50000 }, { net: 90000 }] });
  assert.deepEqual([result.balance, result.billsTotal, result.owed, result.left], [1000000, 54900, 50000, 745100]);
  assert.deepEqual([result.until, result.days, result.verdict], ['2027-01-30', 30, 'fits']);
});
test('a bill after payday is not counted', () => {
  const items = [pay('2026-12-15'), pay('2026-12-30'), bill('2026-11-20'), bill('2026-12-20')];
  assert.deepEqual([plan(1000, { items }).payday, plan(1000, { items }).bills.length], ['2027-01-14', 0]);
});
test('the answer is no, tight, or unknown when it should be', () => {
  assert.deepEqual([plan(1000001).verdict, plan(1000001).left], ['no', -1]);
  assert.equal(plan(1000000).verdict, 'fits', 'nothing to compare with, and exactly enough');
  const daily = Array.from({ length: 30 }, (_, i) => tx(`2026-12-${String(i + 2).padStart(2, '0')}`, '300', { payment_method: 'Cash' }));
  assert.deepEqual([plan(50000, { items: daily }).verdict, plan(200000, { items: daily }).verdict], ['fits', 'tight']);
  const budgets = [{ month: '2026-12-01', category: 'Shopping', amount: '1000.00' }];
  assert.deepEqual([plan(150000, { budgets }).verdict, plan(150000, { budgets }).budgetLeft], ['tight', -50000]);
  assert.equal(plan(1000, { anchors: {} }).verdict, 'unknown');
  assert.equal(plan(1000, { anchors: {}, budgets }).verdict, 'fits');
});
test('the recap compares two full weeks', () => {
  assert.equal(weeklyRecap([], today), null);
  const items = [tx('2026-12-31', '150'), tx('2026-12-30', '150'), tx('2026-12-25', '900', { description: 'Shoes', category: 'Shopping' }), tx('2026-12-24', '500'), tx('2026-12-18', '200'), tx('2026-12-17', '999')];
  const recap = weeklyRecap(items, today);
  assert.deepEqual([recap.from, recap.total, recap.change, recap.quietDays], ['2026-12-25', 120000, 50000, 4]);
  assert.deepEqual([recap.top.category, recap.often.name, recap.often.count, recap.biggest.name, recap.riser], ['Shopping', 'Lunch', 2, 'Shoes', { category: 'Shopping', by: 90000 }]);
});
test('a week after a quiet one names no habit', () => {
  const recap = weeklyRecap([tx('2026-12-31', '150'), tx('2026-12-01', '80')], today);
  assert.deepEqual([recap.change, recap.riser], [15000, null]);
});
test('a first week is not compared with days before the app was used', () => {
  const recap = weeklyRecap([tx('2026-12-31', '150'), tx('2026-12-23', '80')], today);
  assert.deepEqual([recap.change, recap.riser, recap.quietDays], [null, null, 0]);
});
