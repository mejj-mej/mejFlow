// Turns a loose note ("oh i spent 150 on coffee, grab home 89 kahapon") into transaction drafts.
// Pure rules, no AI and no network. Every draft is shown to the user before anything is saved.
import { normalize } from './category-words.js';
import { ANY_ACCOUNT, accountWords, accounts, anyAccount, mentionsAccount } from './accounts.js';
import { NOT_MOVED, debtTitle, kindOf, readDebt } from './debts.js';
import { addDays, makeDate, monthNames, recentDate, weekday } from './dates.js';

const MAX_ENTRIES = 12;

// "debit card" alone doesn't say which bank, so it is taken out without naming one.
const payments = [
  ['Credit card', 'credit card|\\bcc\\b'], ...accounts.map(account => [account, `(?:${accountWords(account)})(?: debit(?: card)?)?`]),
  [null, 'debit card|debit'], ['Bank transfer', 'bank transfer|insta ?pay|pesonet'], ['Cash', 'cash|barya'],
];
const dayWords = [
  [/\b(?:the day before yesterday|kamakalawa|noong isang araw|the other day)\b/, 2],
  [/\b(?:yesterday|kahapon|kagabi|last night)\b/, 1],
  [/\b(?:today|kanina(?:ng (?:umaga|tanghali|hapon))?|ngayon|tonight|this (?:morning|afternoon|evening)|just now)\b/, 0],
];
const weekdays = [/sunday|linggo/, /monday|mon|lunes/, /tuesday|tues?|martes/, /wednesday|wed|miyerkules/, /thursday|thurs?|huwebes/, /friday|fri|biyernes/, /saturday|sat|sabado/];
const months = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

// Shop names with digits, hidden so the digits aren't read as money.
const numberNames = [[/\b7[\s-]?(?:eleven|11)\b|\b711\b/gi, 'seven-eleven'], [/\b(?:office|microsoft)\s?365\b/gi, 'microsoft-365x'], [/\b13th month\b/gi, 'thirteenth month']];

const incomeCue = /\b(?:got paid|paid me|received|natanggap|sweldo|sahod|salary|payday|payroll|kumita|kinita|earned|refund(?:ed)?|cashback|reimburse(?:d|ment)?|aguinaldo|ampao|bonus|thirteenth month|dividends?|benta|raket|allowance from|gift from|commission|interest)\b|^\s*\+/i;
const expenseCue = /\b(?:i paid|spent|spend|bought|gave|bumili|binili|nagbayad|binayaran|binigay|gastos|gumastos|ginastos|for (?:my )?client)\b/i;
const ownMoney = new RegExp(`\\b(?:cash[ -]?in|top[ -]?up to|transfer(?:red)? to (?:my|own|savings)|moved? to (?:my )?savings|lipat|to my (?:savings|${anyAccount})|(?:${anyAccount}) to (?:my )?(?:${anyAccount}))\\b`, 'i');

const edgeWords = 'oh|ah|um|uh|hey|so|ok|okay|also|then|i|im|ive|just|have|had|was|my|the|a|an|this|that|it|some|spent|spend|spending|paid|pay|bought|buy|got|gave|used|for|on|of|to|at|in|is|by|via|using|with|from|and|worth|cost|costs|around|about|like|nag|nag-?|bumili|binili|bili|nagbayad|bayad|binayaran|gumastos|gastos|ginastos|ako|ko|ng|sa|ang|yung|para|lang|po|na|received|natanggap|pesos?|php|pero|tapos|noong|nung|last|each';
const leading = new RegExp(`^(?:(?:${edgeWords})(?=$|[\\s,.!:-])|[\\s,.!:;+\\-–—=]+)`, 'i');
const trailing = new RegExp(`(?:(?:^|\\s)(?:${edgeWords})|[\\s,.!:;+\\-–—=]+)$`, 'i');

const amountPattern = () => /(?<![\w.,/-])(?:₱|php|p(?=\d))?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(k(?![a-z]))?(?![\w%/:]|[.,]\d)(?:\s*(?:pesos?|php|piso)\b)?/gi;

function toCents(digits, thousands) {
  const plain = digits.replaceAll(',', '');
  const fraction = plain.split('.')[1] ?? '';
  if (!thousands && fraction.length > 2) return null;
  const value = Math.round(Number(plain) * (thousands ? 100000 : 100));
  return Number.isSafeInteger(value) && value > 0 && value <= 999999999999 ? value : null;
}

function findAmounts(text) {
  const found = [...text.matchAll(amountPattern())]
    .map(m => ({ start: m.index, end: m.index + m[0].length, cents: toCents(m[1], m[2]), marked: /[₱k.,]|php|peso|piso|p\d/i.test(m[0]) }))
    .filter(a => a.cents);
  if (found.length < 2) return found;
  // "2 coffee 300" and "2027 planner 450": a small number is a quantity and a year is part of the name.
  const real = found.filter(a => a.marked || !(a.cents < 1000 || (a.cents >= 201500 && a.cents <= 203900)));
  return real.length ? real : found;
}

/** Pulls one date out of the text. Returns { date, text } with the date words removed. */
export function takeDate(text, today) {
  const cut = match => `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
  let match = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (match && makeDate(match[1], match[2], match[3])) return { date: makeDate(match[1], match[2], match[3]), text: cut(match) };
  match = /(?<![\d.,])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/.exec(text);
  if (match) {
    const date = match[3] ? makeDate(match[3], match[1], match[2]) : recentDate(match[1], match[2], today);
    if (date) return { date, text: cut(match) };
  }
  const day = '(0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?';
  const year = '(?:,?\\s+(20\\d{2})\\b)?';
  // Month first ("Dec 30") is tried before day first ("30 Dec"), so "grab 20 dec 30" keeps its price.
  match = new RegExp(`\\b(?:on\\s+)?(${months})\\.?\\s+${day}(?![\\w.])${year}`, 'i').exec(text);
  const dayFirst = match ? null : new RegExp(`(?<![\\d.,])${day}\\s+(${months})\\b${year}`, 'i').exec(text);
  if (match || dayFirst) {
    const [name, number, givenYear] = match ? [match[1], match[2], match[3]] : [dayFirst[2], dayFirst[1], dayFirst[3]];
    const month = monthNames.indexOf(name.slice(0, 3).toLowerCase()) + 1;
    const date = givenYear ? makeDate(givenYear, month, number) : recentDate(month, number, today);
    if (date) return { date, text: cut(match ?? dayFirst) };
  }
  match = /\b(\d{1,2}) (?:days?|araw) (?:ago|na)\b/i.exec(text);
  if (match) return { date: addDays(today, -Number(match[1])), text: cut(match) };
  for (const [pattern, back] of dayWords) {
    match = new RegExp(pattern.source, 'i').exec(text);
    if (match) return { date: addDays(today, -back), text: cut(match) };
  }
  for (const [index, names] of weekdays.entries()) {
    match = new RegExp(`\\b(last |this |on |noong |nung )?(?:${names.source})\\b`, 'i').exec(text);
    if (!match) continue;
    const back = (weekday(today) - index + 7) % 7;
    return { date: addDays(today, -(back || (/last/i.test(match[1] ?? '') ? 7 : 0))), text: cut(match) };
  }
  return { date: null, text };
}

function takePayment(text) {
  for (const [name, pattern] of payments) {
    const match = new RegExp(`(?:\\b(?:via|using|thru|through|with|paid (?:in|by|with)|sa|in|by|on)\\s+)?(?:my\\s+)?\\b(?:${pattern})\\b`, 'i').exec(text);
    if (match) return { payment: name, text: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}` };
  }
  return { payment: null, text };
}

function sentence(text) {
  const label = text.replace(/\s+/g, ' ').trim();
  return label && label[0].toUpperCase() + label.slice(1);
}

function tidy(text) {
  let label = text.replace(/\bseven-eleven\b/gi, '7-Eleven').replace(/microsoft-365x/gi, 'Microsoft 365').replace(/thirteenth month/gi, '13th month')
    .replace(/[()"]/g, ' ').replace(/\s+/g, ' ');
  for (let before = null; before !== label;) { before = label; label = label.replace(leading, '').replace(trailing, ''); }
  label = label.replace(/\s+([,.!])/g, '$1').trim().slice(0, 300);
  return sentence(label);
}

/** One piece can still hold several items: "coffee 150 grab 80" or "150 coffee 80 grab". */
function splitByAmounts(piece) {
  const amounts = findAmounts(piece);
  if (amounts.length < 2) return [{ text: piece, amount: amounts[0] ?? null }];
  const amountFirst = !tidy(piece.slice(0, amounts[0].start));
  return amounts.map((amount, i) => {
    const from = amountFirst ? (i ? amount.start : 0) : (i ? amounts[i - 1].end : 0);
    const to = amountFirst ? amounts[i + 1]?.start ?? piece.length : (i === amounts.length - 1 ? piece.length : amount.end);
    return { text: piece.slice(from, to), amount: { ...amount, start: amount.start - from, end: amount.end - from } };
  });
}

function splitNote(text) {
  const hard = text.split(/[\n;]+|,(?!\d{3}(?!\d))/);
  return hard.flatMap(part => {
    // "coffee and lunch 385" is one purchase; "coffee 150 and lunch 200" is two.
    const soft = part.split(/\s+(?:and|then|tapos|saka|plus|at|\+|&)\s+/i);
    return soft.length > 1 && soft.every(s => findAmounts(s).length) ? soft : [part];
  }).filter(part => part.trim());
}

/**
 * Returns drafts: { label, amount (cents or null), kind, category, from, date, payment, ownMoney, debt }.
 * `debt` is set for utang ({ person, direction, settles, note }), which is neither spending nor income.
 * `people` comes from debtTotals(), so "Ana paid me" is understood when Ana owes you.
 * `main` is the account to use when the note names none.
 * `memory` comes from buildMemory(); `today` is a YYYY-MM-DD string.
 */
export function parseNote(input, { today, memory, people = [], main = ANY_ACCOUNT }) {
  let text = String(input ?? '').slice(0, 2000);
  for (const [pattern, name] of numberNames) text = text.replace(pattern, name);
  const pieces = splitNote(text).map(piece => ({ piece, ...takeDate(piece, today) }));
  const dates = [...new Set(pieces.map(p => p.date).filter(Boolean))];
  // One date in the whole note covers every item in it.
  const shared = dates.length === 1 ? dates[0] : null;
  return pieces.flatMap(({ text: rest, date }) => splitByAmounts(rest).map(({ text: part, amount }) => {
    const moving = ownMoney.test(part);
    const withoutAmount = amount ? `${part.slice(0, amount.start)} ${part.slice(amount.end)}` : part;
    const { payment, text: remaining } = takePayment(withoutAmount);
    const found = readDebt(remaining, people);
    // With nothing left once the account is taken out, the word was a name: "lent maya 500".
    const debt = found && !found.person && payment ? readDebt(withoutAmount, people) : found;
    if (debt) {
      const { moved, ...rest } = debt;
      const paid = moved ? (found.person && payment) || main : NOT_MOVED;
      return {
        label: debt.person && debtTitle({ ...debt, payment: paid }), amount: amount?.cents ?? null, kind: kindOf(debt.direction), category: '', from: 'none',
        date: date ?? shared ?? today, payment: paid, ownMoney: false, debt: rest,
      };
    }
    const kind = incomeCue.test(part) && !expenseCue.test(part) ? 'income' : 'expense';
    const repaid = /\bpaid back\b.*/i.exec(remaining);
    const label = moving ? sentence(withoutAmount) : repaid ? sentence(repaid[0]) : tidy(remaining);
    const guess = memory.category(label || part, kind);
    return {
      label, amount: amount?.cents ?? null, kind, category: guess.category, from: guess.from,
      date: date ?? shared ?? today, payment: payment ?? main, ownMoney: moving,
    };
  })).filter(draft => draft.label || draft.amount || draft.debt).slice(0, MAX_ENTRIES);
}

/** True for text that was clearly copied from the bank rather than typed as a note. */
export function looksLikeBankText(text) {
  const value = String(text ?? '');
  const rows = value.split('\n').filter(line => /^\s*(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|[a-z]{3,9}\.? \d{1,2},? \d{4})\b.*\d\.\d{2}/i.test(line));
  if (rows.length >= 2) return true;
  // Banks write to "you"; people writing a note say "I" or nothing.
  return value.length > 45 && /(?:php|₱|\bp)\s?[\d,]+\.\d{2}/i.test(value) && accounts.some(account => mentionsAccount(value, account))
    && /\b(?:you(?:'ve|’ve| have)? (?:successfully )?(?:made|paid|sent|received|withdrew|transferred)|(?:was|were|has been|have been) (?:\w+ )?(?:charged|credited|debited|received|sent)|your (?:card|account|acct)|sent you|ref(?:erence)?\.? no)/i.test(value);
}

export const sameLabel = (a, b) => normalize(a) === normalize(b);
