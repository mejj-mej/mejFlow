import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBankText, parseBank } from '../src/bdo-parser.js';
import { explainLine, findLineForNote, needsNote, prettyShop, reviewLines, toImport } from '../src/matching.js';
import { buildMemory } from '../src/memory.js';
import { payload } from '../src/transactions.js';

// Synthetic text only. BDO publishes no official sample, so these cover likely shapes, not confirmed ones.
const today = '2026-12-31';
const parse = text => parseBank(text, { today });
const brief = text => parse(text).lines.map(l => [l.date, l.raw, l.amount, l.kind]);

test('CSV with a preamble, quoted commas and separate debit and credit columns', () => {
  assert.deepEqual(brief('Account,001234567890\nPosting Date,Description,Debit,Credit,Running Balance\n12/28/2026,"POS STARBUCKS BGC, TAGUIG",185.00,,"9,815.00"\n12/29/2026,PAYROLL ACME,,"25,000.00","34,815.00"'),
    [['2026-12-28', 'POS STARBUCKS BGC, TAGUIG', 18500, 'expense'], ['2026-12-29', 'PAYROLL ACME', 2500000, 'income']]);
});
test('copied rows use the running balance to tell in from out, newest or oldest first', () => {
  const rows = ['12/30/2026 POS GRAB PH 250.00 9,565.00', '12/29/2026 JUAN 5,000.00 9,815.00', '12/28/2026 POS SHELL 100.00 4,815.00'];
  const kinds = list => Object.fromEntries(parse(list.join('\n')).lines.map(l => [l.raw, l.kind]));
  assert.deepEqual(kinds(rows), { 'POS GRAB PH': 'expense', JUAN: 'income', 'POS SHELL': 'expense' });
  assert.deepEqual(kinds([...rows].reverse()), kinds(rows));
});
test('cells copied onto their own lines are joined back into rows', () => {
  assert.deepEqual(brief('Dec 30, 2026\nPOS PURCHASE JOLLIBEE\n-PHP 199.00\nDec 29, 2026\nSALARY CREDIT\nPHP 25,000.00'),
    [['2026-12-30', 'POS PURCHASE JOLLIBEE', 19900, 'expense'], ['2026-12-29', 'SALARY CREDIT', 2500000, 'income']]);
});
test('alerts give the shop, amount and date; balances are not mistaken for amounts', () => {
  assert.deepEqual(brief('BDO: You made a purchase of PHP 1,234.00 at STARBUCKS BGC on 12/30/2026 using your card ending in 1234.\nYou have received PHP 5,000.00 from JUAN CRUZ on Dec 29, 2026.'),
    [['2026-12-30', 'STARBUCKS BGC', 123400, 'expense'], ['2026-12-29', 'JUAN CRUZ', 500000, 'income']]);
  assert.deepEqual(brief('Available balance is PHP 9,000.00 after you withdrew PHP 2,000.00 at BDO SM NORTH on 12/28/2026'), [['2026-12-28', 'ATM withdrawal BDO SM NORTH', 200000, 'expense']]);
});
test('one-time PINs and declined purchases are never imported', () => {
  const result = parse('Your OTP is 123456 for PHP 500.00 at LAZADA.\n\nYour transaction of PHP 900.00 at STEAM was declined.');
  assert.equal(result.lines.length, 0);
  assert.equal(result.ignored.length, 2);
});
test('an uncertain direction is marked instead of guessed silently', () => {
  assert.equal(parse('12/28/2026 LAZADA PH 1,499.00').lines[0].sure, false);
  assert.equal(parse('You paid PHP 20.00 to SHOP').lines[0].dateGuessed, true);
});
test('card, account, phone and reference numbers never survive', () => {
  for (const text of ['GCASH 09171234567 X', 'SHOP card ending in 1234 X', 'SHOP xxxx1234 X', 'SHOP Ref No. BDO-998877 X', 'SHOP 4111 1111 1111 1111 X', 'SHOP 001234567890 X']) assert.doesNotMatch(cleanBankText(text), /\d{4}/, text);
});
test('junk, empty and very large input stay harmless', () => {
  for (const text of ['', 'hello there', '12/30/2026', '31/31/2026 X 5.00']) assert.deepEqual(parse(text).lines, []);
  const started = Date.now();
  parse('12/30/2026 POS SHOP NAME HERE 250.00 9,565.00\n'.repeat(8000));
  parse('a at '.repeat(80000));
  assert.ok(Date.now() - started < 5000);
});

const memory = buildMemory([]);
const line = (raw, amount, date = '2026-12-30', kind = 'expense') => ({ raw, amount, date, kind, sure: true, balance: null });
const saved = (id, extra) => ({ id, kind: 'expense', transaction_date: '2026-12-30', description: 'Coffee', merchant: 'Coffee', amount: '185.00', category: 'Food & Dining', source: 'manual', payment_method: 'BDO', notes: null, ...extra });
const note = (id, label, category, date = '2026-12-30') => ({ id, label, text: label.toLowerCase(), category, date, kind: 'expense' });
const review = (lines, { items = [], notes = [] } = {}) => reviewLines(lines, { items, notes, memory: buildMemory(items) });

test('a waiting note gets its amount from the bank line that fits', () => {
  const rows = review([line('POS SHELL EDSA', 100000), line('POS STARBUCKS BGC', 18500)], { notes: [note('n1', 'Coffee', 'Food & Dining')] });
  assert.deepEqual(rows.map(r => r.noteId), [undefined, 'n1']);
  assert.deepEqual(toImport(rows[1]), { transaction_date: '2026-12-30', description: 'Coffee', merchant: 'POS STARBUCKS BGC', amount: '185.00', kind: 'expense', category: 'Food & Dining', notes: 'Coffee', payment_method: 'BDO', source: 'import' });
});
test('a note is not forced onto a line that clearly means something else or is too old', () => {
  assert.equal(review([line('POS SHELL EDSA', 100000)], { notes: [note('n1', 'Coffee', 'Food & Dining')] })[0].status, 'new');
  assert.equal(review([line('POS STARBUCKS', 100000, '2026-12-01')], { notes: [note('n1', 'Coffee', 'Food & Dining')] })[0].status, 'new');
});
test('pasting the same text twice adds nothing, but a second identical purchase still counts', () => {
  const lines = [line('POS STARBUCKS BGC', 18500), line('POS STARBUCKS BGC', 18500)];
  const items = [saved('1', { source: 'import', merchant: 'POS STARBUCKS BGC' })];
  assert.deepEqual(review(lines, { items }).map(r => [r.status, r.include]), [['duplicate', false], ['new', true]]);
  assert.equal(review(lines, { items: [...items, { ...items[0], id: '2' }] }).filter(r => r.include).length, 0);
});
test('an amount already typed by hand is linked, unless it was paid another way', () => {
  const [linked] = review([line('POS STARBUCKS BGC', 18500)], { items: [saved('1')] });
  assert.equal(linked.status, 'linked');
  assert.equal(linked.item.id, '1');
  assert.equal(review([line('POS STARBUCKS BGC', 18500)], { items: [saved('1', { payment_method: 'Cash' })] })[0].status, 'new');
});
test('own transfers and card payments start unticked', () => {
  for (const raw of ['GCASH CASH IN', 'TRANSFER TO SAVINGS', 'BDO CREDIT CARD PAYMENT']) assert.deepEqual(review([line(raw, 50000)]).map(r => [r.status, r.include]), [['own', false]], raw);
});
test('a shop explained once fills itself in next time', () => {
  const items = [saved('1', { source: 'import', merchant: 'POS XYZ TRADING 001', description: 'Lunch at work', notes: 'lunch at work', transaction_date: '2026-11-02' })];
  const [row] = review([line('POS XYZ TRADING 002', 9900)], { items });
  assert.deepEqual([row.note, row.category], ['Lunch at work', 'Food & Dining']);
});
test('only lines the rules could not place ask for a note', () => {
  const imported = raw => ({ ...toImport(review([line(raw, 1000)])[0]), id: raw });
  assert.equal(needsNote(imported('POS XYZ TRADING')), true);
  assert.equal(needsNote(imported('POS JOLLIBEE')), false);
  assert.equal(needsNote({ ...imported('POS XYZ TRADING'), ...explainLine(imported('POS XYZ TRADING'), { label: 'Something', category: 'Other' }, 'something') }), false);
});
test('a typed note finds the saved line it describes', () => {
  const items = [saved('a', { source: 'import', merchant: 'POS SHELL EDSA', category: 'Transportation' }), saved('b', { source: 'import', merchant: 'POS XYZ TRADING', category: 'Other' })];
  assert.equal(findLineForNote(note('n', 'Coffee', 'Food & Dining'), items, memory).id, 'b');
  assert.equal(findLineForNote(note('n', 'Coffee', 'Food & Dining'), items, memory, new Set(['b'])), null);
  // Typing an amount BDO already brought in links to it; any other amount is a new purchase.
  assert.equal(findLineForNote({ ...note('n', 'Load', 'Bills & Utilities'), amount: 18500 }, items, memory).id, 'a');
  assert.equal(findLineForNote({ ...note('n', 'Load', 'Bills & Utilities'), amount: 18600 }, items, memory), null);
});
test('imported values pass the same checks as the manual form', () => {
  const values = toImport(review([line('POS XYZ TRADING', 18500)])[0]);
  assert.doesNotThrow(() => payload({ date: values.transaction_date, merchant: values.description, amount: values.amount, category: values.category, type: 'Expense', note: '', payment: 'BDO' }));
  assert.equal(prettyShop('POS PURCHASE STARBUCKS BGC'), 'Starbucks BGC');
  assert.equal(prettyShop('POS XYZ TRADING 001'), 'XYZ Trading');
  assert.equal(prettyShop('POS'), 'Pos');
});
