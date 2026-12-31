import test from 'node:test';
import assert from 'node:assert/strict';
import { NOT_MOVED, couldBePerson, debtMoves, debtTotals, findLineForDebt, readDebt } from '../src/debts.js';
import { parseNote } from '../src/note-parser.js';
import { buildMemory } from '../src/memory.js';
import { expectedBalance, makeAnchor } from '../src/balance.js';
import { reviewLines } from '../src/matching.js';
import { ANY_ACCOUNT } from '../src/accounts.js';

const today = '2026-12-31', memory = buildMemory([]);
const entry = (person, direction, amount, extra = {}) => ({ id: `${person}${direction}${amount}`, person, direction, amount, date: '2026-12-30', payment: 'BDO', note: '', ...extra });
const parse = (text, debts = []) => parseNote(text, { today, memory, people: debtTotals(debts), main: 'BDO' });
const read = (text, debts) => parse(text, debts).map(d => [d.debt?.person, d.kind, d.amount, d.payment, Boolean(d.debt?.settles)]);

test('lending and borrowing are read in English and Filipino', () => {
  for (const text of ['lent ana 500', 'i lent 500 to ana', 'pinautang ko si ana 500', 'ana borrowed 500 from me', 'umutang si ana 500 sa akin', 'oh lent ana 500 for lunch']) assert.deepEqual(read(text), [['Ana', 'expense', 50000, 'BDO', false]], text);
  for (const text of ['borrowed 500 from ana', 'umutang ako kay ana 500', 'i borrowed 500 from ana']) assert.deepEqual(read(text), [['Ana', 'income', 50000, 'BDO', false]], text);
  assert.deepEqual(read('lent ana cruz 500 gcash'), [['Ana Cruz', 'expense', 50000, 'GCash', false]]);
  assert.equal(parse('lent ana 500 for lunch kahapon')[0].debt.note, 'lunch');
  assert.equal(parse('lent ana 500 kahapon')[0].date, '2026-12-30');
});
test('saying who owes whom does not move money', () => {
  assert.deepEqual(read('ana owes me 200 for lunch'), [['Ana', 'expense', 20000, NOT_MOVED, false]]);
  assert.deepEqual(read('utang ni ana 200'), [['Ana', 'expense', 20000, NOT_MOVED, false]]);
  assert.deepEqual(read('i owe ana 200'), [['Ana', 'income', 20000, NOT_MOVED, false]]);
  assert.deepEqual(read('utang ko kay ana 200'), [['Ana', 'income', 20000, NOT_MOVED, false]]);
});
test('a payment only settles utang with someone on the list, in the right direction', () => {
  const owesMe = [entry('Ana', 'out', 50000)], iOwe = [entry('Ana', 'in', 50000)];
  for (const text of ['ana paid me back 200', 'ana paid me 200', 'nagbayad na si ana 200', 'binayaran na ako ni ana 200']) assert.deepEqual(read(text, owesMe), [['Ana', 'income', 20000, 'BDO', true]], text);
  for (const text of ['paid back ana 200', 'i paid ana back 200', 'binayaran ko na si ana 200', 'paid ana 200', 'bayad utang kay ana 200']) assert.deepEqual(read(text, iOwe), [['Ana', 'expense', 20000, 'BDO', true]], text);
  assert.equal(parse('ana paid me back', owesMe)[0].amount, null);
  for (const [text, debts] of [['paid ana 200', owesMe], ['paid ana 200', []], ['office paid me back 300', owesMe], ['client paid me 5000', []]]) assert.equal(parse(text, debts)[0].debt, undefined, text);
  assert.equal(parse('office paid me back 300')[0].kind, 'income');
  assert.equal(parse('paid back ana 200')[0].label, 'Paid back ana');
});
test('ordinary notes are never taken for utang', () => {
  for (const text of ['coffee 150', 'paid meralco 1500', 'milk tea with ana 180', 'nagbayad ako sa tubero 500', 'bayad kuryente 900', 'gave mama 1000']) {
    assert.equal(parse(text)[0].debt, undefined, text);
  }
});
test('names that are also accounts, and missing names, are handled', () => {
  assert.deepEqual(read('lent maya 500'), [['Maya', 'expense', 50000, 'BDO', false]]);
  assert.deepEqual(parse('lent 500').map(d => [d.debt.person, d.label]), [['', '']]);
  assert.equal(readDebt('coffee'), null);
});
test('several items keep their own meaning', () => {
  assert.deepEqual(parse('coffee 150, lent ana 500').map(d => Boolean(d.debt)), [false, true]);
});
test('totals follow each person whatever the capitals', () => {
  const people = debtTotals([entry('Ana', 'out', 50000), entry('ana', 'in', 20000), entry('Ben', 'in', 90000), entry('Cy', 'out', 100), entry('Cy', 'in', 100)]);
  assert.deepEqual(people.map(p => [p.person, p.net, p.entries.length]), [['Ben', -90000, 1], ['Ana', 30000, 2], ['Cy', 0, 2]]);
});
test('utang changes the balance only when money moved', () => {
  const anchor = makeAnchor(1000000, [], '2026-12-30', 'BDO');
  const moves = debtMoves([entry('Ana', 'out', 50000), entry('Ben', 'in', 20000), entry('Cy', 'out', 70000, { payment: null }), entry('Dan', 'out', 10000, { payment: 'GCash' })]);
  assert.equal(expectedBalance(anchor, moves, 'BDO'), 970000);
  // With no main account picked, money still moved. It just isn't known from where.
  const [lent] = parseNote('lent ana 500', { today, memory });
  assert.equal(lent.payment, ANY_ACCOUNT);
  const unnamed = debtMoves([entry('Ana', 'out', 50000, { payment: lent.payment })]);
  assert.deepEqual([expectedBalance(anchor, unnamed, 'BDO'), expectedBalance(anchor, unnamed, 'BDO', 'BDO')], [1000000, 950000]);
});
test('the bank line for noted utang is not added as spending', () => {
  const line = (raw, amount, extra = {}) => ({ raw, amount, date: '2026-12-31', kind: 'expense', account: 'BDO', sure: true, ...extra });
  const moves = debtMoves([entry('Ana', 'out', 50000)]);
  const review = lines => reviewLines(lines, { items: [], notes: [], memory, moves }).map(r => [r.status, r.include]);
  assert.deepEqual(review([line('Transfer ANA C', 50000)]), [['own', false]]);
  assert.deepEqual(review([line('Transfer ANA C', 50000), line('Transfer ANA C', 50000)]), [['own', false], ['new', true]], 'one entry covers one line');
  assert.deepEqual(review([line('POS JOLLIBEE', 50000)]), [['new', true]]);
  assert.deepEqual(review([line('Transfer ANA C', 50000, { account: 'GCash' })]), [['new', true]]);
  assert.equal(couldBePerson('POS ANALYTICS SHOP', 'Ana'), false);
});
test('utang typed after the bank line finds it', () => {
  const saved = { id: '1', source: 'import', notes: null, kind: 'expense', amount: '500.00', payment_method: 'BDO', transaction_date: '2026-12-30', merchant: 'Transfer ANA C', description: 'Transfer Ana C' };
  const [draft] = parse('lent ana 500');
  assert.equal(findLineForDebt(draft, [saved]), saved);
  assert.equal(findLineForDebt({ ...draft, payment: NOT_MOVED }, [saved]), null);
  assert.equal(findLineForDebt(draft, [{ ...saved, notes: 'rent' }]), null);
});
