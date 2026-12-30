// Balance check: compares your real BDO balance with what mejFlow has recorded, then lets a note
// explain the difference. All amounts here are integer cents.
import { cents } from './transactions.js';

/** Cash, e-wallet and credit card entries don't change the BDO balance. Unspecified ones are assumed to. */
export const affectsBank = x => !/cash|maya|credit|grab ?pay|shopee ?pay|wallet/i.test(x.payment_method ?? '');

const netSince = (items, date) => items.filter(x => x.transaction_date >= date && affectsBank(x))
  .reduce((sum, x) => sum + (x.kind === 'income' ? 1 : -1) * cents(x.amount), 0);

/** Accepts "12,345.60", "₱500" or "0". Returns cents, or null when it isn't an amount. */
export function readBalance(text) {
  const plain = String(text).replace(/[₱,\s]|php/gi, '');
  return /^\d{1,10}(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null;
}

/** `counted` remembers what was already recorded that day, so only later changes count. */
export const makeAnchor = (balance, items, date) => ({ balance, date, counted: netSince(items, date) });
export const expectedBalance = (anchor, items) => anchor.balance + netSince(items, anchor.date) - anchor.counted;

/**
 * Spreads an unexplained amount over the things named in a note.
 * Amounts you typed stay. Usual prices fill the rest, and one item takes what is left.
 * Returns { drafts, left }: `left` is still unexplained (negative when the note adds up to too much).
 */
export function spreadGap(drafts, gap, usual) {
  const total = list => list.reduce((sum, d) => sum + (d.amount ?? 0), 0);
  const open = drafts.filter(d => d.amount === null);
  if (!open.length) return { drafts, left: gap - total(drafts) };
  const priced = open.map(draft => ({ draft, price: usual(draft.label) }));
  const unpriced = priced.filter(p => !p.price);
  // With a price for everything, the costliest one absorbs the difference.
  const takers = unpriced.length ? unpriced : [[...priced].sort((a, b) => b.price - a.price)[0]];
  const takerDrafts = takers.map(p => p.draft);
  const filled = drafts.filter(d => !takerDrafts.includes(d))
    .map(d => (d.amount === null ? { ...d, amount: priced.find(p => p.draft === d).price, estimated: true } : d));
  const rest = gap - total(filled);
  // Two unknown prices can't be told apart, so they are kept together as one entry.
  const taker = { ...takerDrafts[0], label: takerDrafts.map(d => d.label).join(', '), amount: rest > 0 ? rest : null, estimated: true };
  return { drafts: [...filled, taker], left: rest > 0 ? 0 : rest };
}
