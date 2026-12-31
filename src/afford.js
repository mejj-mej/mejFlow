// "Can I afford this?" Plain subtraction from things you already recorded; every number used is shown.
// Amounts are integer cents.
import { expectedBalance } from './balance.js';
import { addDays, daysBetween } from './dates.js';
import { everydaySpending, nextPayday, repeatingPayments } from './insights.js';
import { cents } from './transactions.js';

const DAYS_WITHOUT_PAYDAY = 30;
const opening = /^\s*(?:(?:hey|so|oh)\s+)?(?:can i (?:still )?(?:afford|buy|get)|should i (?:buy|get)|(?:kaya|afford) (?:ko )?(?:pa )?(?:ba|bang)(?: (?:ang|yung|bumili ng|bilhin ang|bilhin|bumili))?|(?:pwede|puwede) (?:ko )?(?:pa )?(?:ba|bang)(?: ako(?:ng)?)? (?:bumili ng|bumili|bilhin(?: ang| yung)?))(?=$|[\s:?])/i;
const closing = /[\s,]*\b(?:(?:kaya|afford) (?:ko )?(?:pa )?ba|can i afford (?:it|this|that))\s*\?*\s*$/i;

/** What is being asked about ("shoes 1500"), '' when nothing follows yet, or null when it isn't a question. */
export function readQuestion(text) {
  const value = String(text ?? '');
  const pattern = opening.test(value) ? opening : closing.test(value) ? closing : null;
  return pattern && value.replace(pattern, ' ').replace(/\?/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * verdict: fits · tight · no · unknown (no balance check and no budget to go by).
 * `left` is what remains until `until`, after the purchase, bills due by then and what you owe people.
 */
export function affordPlan({ amount, category, items, moves, anchors, people, budgets, today, main }) {
  const checked = Object.keys(anchors);
  const balance = checked.length ? checked.reduce((sum, account) => sum + expectedBalance(anchors[account], [...items, ...moves], account, main), 0) : null;
  const checkedOn = checked.map(account => anchors[account].date).sort()[0] ?? null;
  const payday = nextPayday(items, today);
  const until = payday ?? addDays(today, DAYS_WITHOUT_PAYDAY);
  const days = Math.max(1, daysBetween(today, until));
  const bills = repeatingPayments(items, today).filter(bill => bill.next <= until);
  const billsTotal = bills.reduce((sum, bill) => sum + bill.amount, 0);
  const owed = people.reduce((sum, person) => sum + Math.max(0, -person.net), 0);
  const left = balance === null ? null : balance - billsTotal - owed - amount;
  const perDay = left === null ? null : Math.floor(Math.max(0, left) / days);
  const usual = everydaySpending(items, today);

  const month = today.slice(0, 7);
  const limit = budgets.filter(b => b.month?.startsWith(month) && b.category === category).reduce((sum, b) => sum + Math.round(Number(b.amount) * 100), 0);
  const spent = items.filter(x => x.kind === 'expense' && x.category === category && x.transaction_date.startsWith(month)).reduce((sum, x) => sum + cents(x.amount), 0);
  const budgetLeft = limit ? limit - spent - amount : null;

  let verdict = 'fits';
  if (left === null && budgetLeft === null) verdict = 'unknown';
  else if (left !== null && left < 0) verdict = 'no';
  else if ((budgetLeft !== null && budgetLeft < 0) || (perDay !== null && usual !== null && perDay < usual)) verdict = 'tight';
  return { verdict, amount, balance, checkedOn, payday, until, days, bills, billsTotal, owed, left, perDay, usual, category, budgetLeft };
}
