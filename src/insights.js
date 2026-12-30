// Read-only sums for the dashboard. Amounts are integer cents.
import { normalize } from './category-words.js';
import { addDays, daysBetween, daysInMonth, makeDate, shiftMonth } from './dates.js';
import { cents } from './transactions.js';

const spendingIn = (items, month) => items.filter(x => x.kind === 'expense' && x.transaction_date?.startsWith(month));

/** One entry per day of the month: { date, day, total, count }. */
export function dailySpending(items, month) {
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => ({ date: `${month}-${String(i + 1).padStart(2, '0')}`, day: i + 1, total: 0, count: 0 }));
  for (const x of spendingIn(items, month)) {
    const day = days[Number(x.transaction_date.slice(8, 10)) - 1];
    day.total += cents(x.amount);
    day.count++;
  }
  return days;
}

/** What can still be spent per day without passing the budget. Only for the current month. */
export function dailyAllowance({ budget, spent, month, today }) {
  if (!today.startsWith(month)) return null;
  const daysLeft = daysInMonth(month) - Number(today.slice(8, 10)) + 1;
  return { daysLeft, perDay: Math.max(0, Math.floor((budget - spent) / daysLeft)), over: Math.max(0, spent - budget) };
}

/** Spending so far against the same number of days last month, or null with nothing to compare. */
export function comparedToLastMonth(items, month, today) {
  const lastDay = today.startsWith(month) ? Number(today.slice(8, 10)) : 31;
  const upTo = list => list.filter(x => Number(x.transaction_date.slice(8, 10)) <= lastDay).reduce((sum, x) => sum + cents(x.amount), 0);
  const before = upTo(spendingIn(items, shiftMonth(month, -1)));
  return before ? { before, change: upTo(spendingIn(items, month)) - before, partial: today.startsWith(month) } : null;
}

/** Typical monthly spending per category over up to three earlier months that have records. */
export function averageSpending(items, month) {
  const months = [-1, -2, -3].map(step => spendingIn(items, shiftMonth(month, step))).filter(list => list.length);
  const totals = new Map();
  for (const x of months.flat()) totals.set(x.category, (totals.get(x.category) ?? 0) + cents(x.amount));
  return new Map([...totals].map(([category, total]) => [category, Math.round(total / months.length)]));
}

const fixedCosts = new Set(['Subscriptions', 'Bills & Utilities', 'Rent & Housing']);

function monthLater(date) {
  const month = shiftMonth(date.slice(0, 7), 1);
  return makeDate(month.slice(0, 4), month.slice(5, 7), Math.min(Number(date.slice(8, 10)), daysInMonth(month)));
}

/** Payments that come back about once a month. Two are enough for bills; anything else needs three. */
export function repeatingPayments(items, today) {
  const groups = new Map();
  for (const x of items) {
    if (x.kind !== 'expense') continue;
    const key = normalize(x.description);
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const found = [];
  for (const list of groups.values()) {
    const rows = [...list].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
    const needed = fixedCosts.has(rows[0].category) ? 2 : 3;
    const recent = rows.slice(0, needed);
    if (recent.length < needed) continue;
    const monthly = recent.every((x, i) => !i || Math.abs(daysBetween(x.transaction_date, recent[i - 1].transaction_date) - 30) <= 5);
    const amounts = recent.map(x => cents(x.amount));
    // Bills change from month to month; other repeats should cost about the same.
    const steady = rows[0].category === 'Bills & Utilities' || Math.max(...amounts) <= Math.min(...amounts) * 1.15;
    const next = monthLater(rows[0].transaction_date);
    if (monthly && steady && next >= addDays(today, -5)) found.push({ label: rows[0].description, category: rows[0].category, amount: amounts[0], next });
  }
  return found.sort((a, b) => a.next.localeCompare(b.next));
}
