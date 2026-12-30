// Calendar-date helpers on YYYY-MM-DD strings. UTC math only, so time zones never move a day.
const DAY = 86400000;
export const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const addDays = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const daysInMonth = month => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
export const weekday = iso => new Date(iso).getUTCDay();

export function shiftMonth(month, step) {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + step, 1));
  return d.toISOString().slice(0, 7);
}

/** Builds a real calendar date, or null for things like Feb 30. */
export function makeDate(year, month, day) {
  const y = Number(year) < 100 ? 2000 + Number(year) : Number(year);
  const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const time = Date.parse(iso);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? iso : null;
}

/** A date with no year means the most recent one: "Dec 30" typed in January is last year. */
export function recentDate(month, day, today) {
  const year = Number(today.slice(0, 4));
  const thisYear = makeDate(year, month, day);
  return thisYear && thisYear <= today ? thisYear : makeDate(year - 1, month, day);
}

/** "Dec 30" style label; adds the year only when it isn't the current one. */
export function shortDate(iso, today) {
  if (!iso) return '';
  if (iso === today) return 'Today';
  if (today && iso === addDays(today, -1)) return 'Yesterday';
  const name = monthNames[Number(iso.slice(5, 7)) - 1];
  const label = `${name[0].toUpperCase()}${name.slice(1)} ${Number(iso.slice(8, 10))}`;
  return today && iso.slice(0, 4) !== today.slice(0, 4) ? `${label}, ${iso.slice(0, 4)}` : label;
}
