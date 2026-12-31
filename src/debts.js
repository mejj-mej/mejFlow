// Utang: money you lent or borrowed. It is never spending or income, but it can change an account's balance.
// An entry is { id, person, direction, amount (cents), date, payment, note, raw }.
//   direction 'out' = you gave money or they owe you more; 'in' = you received money or you owe them more.
//   payment null = no money moved ("Ana owes me 200" for a lunch you already recorded).
//   raw = the bank line it came from, if any.
import { normalize } from './category-words.js';
import { accountOf, isTransfer } from './accounts.js';
import { daysBetween } from './dates.js';
import { cents } from './transactions.js';

export const NOT_MOVED = 'No money moved';
export const personKey = name => normalize(name);

const join = '(?:to|kay|si|sa|ni|from|with)';
const na = '(?: na| po)*';
// [pattern, direction, did money move, is it a repayment]. The name is whatever the group catches.
// Repayments come first, and only count for someone already on the list: "office paid me back" is a refund.
const patterns = [
  [`^(?:i )?(?:paid|pay|gave) back (?:to )?(.*)$`, 'out', true, true],
  [`^(?:i )?(?:repaid|repay) (.*)$`, 'out', true, true],
  [`^i (?:paid|pay) (.+?) back\\b(.*)$`, 'out', true, true],
  [`^(?:nag)?bayad(?: ako)?(?: sa| ng)? utang(?: ko)? (?:kay|sa) (.+)$`, 'out', true, true],
  [`^(.+?) (?:paid|gave|pays) (?:me |it )?back(?: to me)?\\b(.*)$`, 'in', true, true],
  [`^paid (.+?) back\\b(.*)$`, 'out', true, true],
  [`^nagbayad${na} (?:ng|sa) utang${na} si (.+)$`, 'in', true, true],
  [`^nagbayad${na} si (.+)$`, 'in', true, true],
  [`^binayaran${na} ako${na} ni (.+)$`, 'in', true, true],
  [`^(.+?) paid me\\b(.*)$`, 'in', true, true],
  [`^binayaran ko${na} si (.+)$`, 'out', true, true],
  [`^nagbayad ako${na} kay (.+)$`, 'out', true, true],
  [`^(?:i )?paid (.+)$`, 'out', true, true],
  [`^(?:i )?(?:just )?(?:lent|loaned)(?: money)?(?: ${join})?\\b(.*)$`, 'out', true],
  [`^(?:pinautang|pinahiram|nagpautang|nagpahiram)(?: ko| ako)?${na}(?: ${join})?\\b(.*)$`, 'out', true],
  [`^(?:umutang|nangutang|nanghiram|humiram) ako${na}(?: ${join})?\\b(.*)$`, 'in', true],
  [`^(?:umutang|nangutang|nanghiram|humiram)${na} si (.+?)(?: sa akin)?$`, 'out', true],
  [`^(?:i )?(?:just )?borrowed(?: money)?(?: from)?\\b(.*)$`, 'in', true],
  [`^(.+?) borrowed(?: money)?(?: from me)?\\b(.*)$`, 'out', true],
  [`^(.+?) (?:still )?owes me\\b(.*)$`, 'out', false],
  [`^(?:i |i still )owe\\b(.*)$`, 'in', false],
  [`^(?:may )?utang${na} ni (.+?)(?: sa akin)?$`, 'out', false],
  [`^(?:may )?utang ko${na}(?: ${join})?\\b(.*)$`, 'in', false],
].map(([source, direction, moved, settles = false]) => ({ pattern: new RegExp(source, 'i'), direction, moved, settles }));

const titleCase = text => text.replace(/(^|[\s-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());

function cleanName(text) {
  let name = text.replace(/[^\p{L}\p{N}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  for (let before = null; before !== name;) {
    before = name;
    name = name.replace(/^(?:to|kay|si|sa|ni|from|my|ang|the|oh|ah|so|hey)(?:\s+|$)/i, '').replace(/(?:^|\s+)(?:to|from|via|using|with|in|on|by|na|ng|sa|po|my|of|me|today|worth)$/i, '').replace(/^[\s.'-]+|[\s.'-]+$/g, '');
  }
  return name;
}

/**
 * Reads "lent Ana for lunch" once the amount, date and account are taken out. Returns null when it isn't about utang.
 * `people` comes from debtTotals().
 */
export function readDebt(text, people = []) {
  const plain = String(text).replace(/[,!?]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:oh|ah|um|so|hey|ok|okay|today)\s+/i, '');
  for (const { pattern, direction, moved, settles } of patterns) {
    const match = pattern.exec(plain);
    if (!match) continue;
    const [name, ...reason] = `${match[1]} ${match[2] ?? ''}`.split(/\s*\b(?:for|para sa|para|dahil sa)\b\s*/i);
    const typed = cleanName(name);
    const person = people.find(p => p.key === personKey(typed));
    // "paid Ana" repays Ana only if you owe her; "Ana paid me" only if she owes you.
    if (settles && !(person && (direction === 'out' ? person.net < 0 : person.net > 0))) continue;
    if (typed.split(' ').length > 4) return null;
    return { person: person?.person ?? titleCase(typed).slice(0, 60), direction, moved, settles, note: reason.join(' ').trim().slice(0, 200) };
  }
  return null;
}

/** One row per person, biggest first. A positive `net` means they owe you. */
export function debtTotals(debts) {
  const people = new Map();
  for (const entry of debts) {
    const key = personKey(entry.person);
    const row = people.get(key) ?? { key, person: entry.person, net: 0, entries: [] };
    row.net += entry.direction === 'out' ? entry.amount : -entry.amount;
    row.entries.push(entry);
    people.set(key, row);
  }
  for (const row of people.values()) row.entries.sort((a, b) => b.date.localeCompare(a.date));
  return [...people.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
}

export const kindOf = direction => (direction === 'out' ? 'expense' : 'income');

/** The entries that moved money, in the shape of a transaction, so account balances stay right. */
export const debtMoves = debts => debts.filter(d => d.payment).map(d => ({
  transaction_date: d.date, amount: (d.amount / 100).toFixed(2), kind: kindOf(d.direction), payment_method: d.payment, merchant: d.raw ?? `Utang ${d.person}`, person: d.person,
}));

/** A bank line can only be this person's utang if it is a transfer or shows their name. */
export function couldBePerson(raw, person) {
  const words = new Set(normalize(raw).split(' '));
  return isTransfer(raw) || normalize(person).split(' ').some(word => word.length > 2 && words.has(word));
}

/** A saved bank line that turns out to be this utang, so it stops counting as spending or income. */
export function findLineForDebt({ amount, kind, date, payment, debt }, items, taken = new Set()) {
  if (!amount || payment === NOT_MOVED) return null;
  return items.find(x => x.source === 'import' && !x.notes && !taken.has(x.id) && x.kind === kind && cents(x.amount) === amount
    && accountOf(x) === accountOf({ payment_method: payment }) && Math.abs(daysBetween(date, x.transaction_date)) <= 3 && couldBePerson(x.merchant || x.description, debt.person)) ?? null;
}

export function debtTitle({ person, direction, payment, settles }) {
  if (settles) return direction === 'out' ? `Paid back ${person}` : `${person} paid you back`;
  if (!payment || payment === NOT_MOVED) return direction === 'out' ? `${person} owes you` : `You owe ${person}`;
  return direction === 'out' ? `Lent to ${person}` : `Borrowed from ${person}`;
}
