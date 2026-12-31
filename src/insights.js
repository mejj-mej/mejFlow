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

/** The next regular pay or allowance, worked out from the last two, or null when there is no pattern. */
export function nextPayday(items, today) {
  const found = ['Salary', 'Allowance'].map(category => {
    const [last, before] = [...new Set(items.filter(x => x.kind === 'income' && x.category === category && x.transaction_date <= today).map(x => x.transaction_date))].sort().reverse();
    if (!before) return null;
    const gap = daysBetween(before, last);
    if (gap < 5 || gap > 35 || daysBetween(last, today) > gap * 2) return null;
    let next = last;
    while (next <= today) next = gap >= 26 ? monthLater(next) : addDays(next, gap);
    return next;
  }).filter(Boolean).sort();
  return found[0] ?? null;
}

/** Average spending a day over the last 30 days, without bills, or null with less than a week of records. */
export function everydaySpending(items, today) {
  const spending = items.filter(x => x.kind === 'expense' && x.transaction_date <= today);
  if (!spending.length) return null;
  const first = spending.reduce((min, x) => (x.transaction_date < min ? x.transaction_date : min), today);
  const days = Math.min(30, daysBetween(first, today) + 1);
  if (days < 7) return null;
  const bills = new Set(repeatingPayments(items, today).map(x => normalize(x.label)));
  const from = addDays(today, 1 - days);
  const total = spending.filter(x => x.transaction_date >= from && !fixedCosts.has(x.category) && !bills.has(normalize(x.description))).reduce((sum, x) => sum + cents(x.amount), 0);
  return Math.round(total / days);
}

/** The last 7 days next to the 7 before them, or null when both are empty. */
export function weeklyRecap(items, today) {
  const from = addDays(today, -6), before = addDays(from, -7);
  const spending = items.filter(x => x.kind === 'expense' && x.transaction_date <= today);
  const now = spending.filter(x => x.transaction_date >= from);
  const earlier = spending.filter(x => x.transaction_date >= before && x.transaction_date < from);
  if (!now.length && !earlier.length) return null;
  const sum = list => list.reduce((total, x) => total + cents(x.amount), 0);
  const group = (list, key) => {
    const groups = new Map();
    for (const x of list) {
      const row = groups.get(key(x)) ?? { name: x.description, category: x.category, total: 0, count: 0 };
      groups.set(key(x), { ...row, total: row.total + cents(x.amount), count: row.count + 1 });
    }
    return [...groups.values()];
  };
  const categories = group(now, x => x.category).sort((a, b) => b.total - a.total);
  const old = new Map(group(earlier, x => x.category).map(x => [x.category, x.total]));
  // Comparing with a week from before you started using the app would only mislead.
  const comparable = spending.some(x => x.transaction_date <= before);
  // "Other" only means it isn't sorted yet, so it says nothing about a habit.
  const [riser] = comparable && earlier.length ? categories.filter(x => x.category !== 'Other').map(x => ({ category: x.category, by: x.total - (old.get(x.category) ?? 0) })).sort((a, b) => b.by - a.by) : [];
  const [often] = group(now, x => normalize(x.description)).filter(x => x.count >= 2).sort((a, b) => b.count - a.count || b.total - a.total);
  const biggest = [...now].sort((a, b) => cents(b.amount) - cents(a.amount))[0];
  const spentOn = new Set(now.map(x => x.transaction_date));
  return {
    from, total: sum(now), count: now.length, change: comparable ? sum(now) - sum(earlier) : null,
    top: categories[0] ?? null, riser: riser?.by > 0 ? riser : null, often: often ?? null,
    biggest: biggest ? { name: biggest.description, amount: cents(biggest.amount), date: biggest.transaction_date } : null,
    quietDays: comparable ? 7 - spentOn.size : 0,
  };
}
