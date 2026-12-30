// Reads text copied from a bank or e-wallet: SMS or email alerts, rows from online banking, statement text or a CSV.
// Everything happens in the browser. Card and account numbers are removed before a line is shown or saved.
// No official samples of these formats were found, so this looks for shapes (date, words, amount), not one layout.
import { detectAccount, isTransfer } from './accounts.js';
import { makeDate, monthNames } from './dates.js';

export const MAX_BANK_TEXT = 400000;
const money = String.raw`\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}`;
const monthWord = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const datePatterns = [
  [/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/, m => makeDate(m[1], m[2], m[3])],
  // Month first, as Philippine banks write it; day first only when the month would be impossible.
  [/(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?!\d)/, m => makeDate(m[3], m[1], m[2]) ?? makeDate(m[3], m[2], m[1])],
  [new RegExp(String.raw`${monthWord}\.?[ -](\d{1,2}),?[ -](\d{4}|\d{2})(?![\d:])`, 'i'), m => makeDate(m[3], monthNames.indexOf(m[1].toLowerCase()) + 1, m[2])],
  [new RegExp(String.raw`(\d{1,2})[ -]${monthWord}\.?,?[ -](\d{4}|\d{2})(?![\d:])`, 'i'), m => makeDate(m[3], monthNames.indexOf(m[2].toLowerCase()) + 1, m[1])],
];

const incomeWords = /\b(?:received|credited|deposit(?:ed)?|payroll|salary|interest(?: earned)?|refund(?:ed)?|reversal|reversed|cashback|credit memo|inward|incoming)\b/i;
const expenseWords = /\b(?:purchase|paid|payment|debited|withdraw(?:al|n)|withdrew|charged?|sent|bills?|fee|tax|debit memo|outward|pos)\b/i;

function findDate(text) {
  let best = null;
  for (const [pattern, build] of datePatterns) {
    const match = pattern.exec(text);
    const date = match && build(match);
    if (date && (!best || match.index < best.index)) best = { date, index: match.index, length: match[0].length };
  }
  return best;
}

/** Removes anything that could be a card, account, phone or reference number. */
export function cleanBankText(text) {
  return String(text ?? '')
    .replace(/\b(?:ref(?:erence)?|trace|trxn?|txn|transaction)\.?\s*(?:no|number|id|#)?\.?\s*[:#]?\s*[a-z]*-?\d[\w-]*/gi, ' ')
    .replace(/\b(?:card|account|acct|a\/c)?\s*(?:no\.?|number)?\s*(?:ending|ends)\s*(?:in|with)?\s*[x*•.\d-]+/gi, ' ')
    .replace(/[x*•]{2,}[\s-]*\d+|\d+[x*•]{2,}\d*/gi, ' ')
    .replace(/(?<![\d.,])\d(?:[ -]?\d){5,}(?![\d.,]\d)/g, ' ')
    .replace(/[|\t"]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:;–—-]+|[\s,.:;–—-]+$/g, '').trim();
}

const toCents = text => {
  const value = Math.round(Number(String(text).replace(/[^\d.]/g, '')) * 100);
  return Number.isSafeInteger(value) && value > 0 && value <= 999999999999 ? value : null;
};
const signedCents = text => {
  const value = toCents(text) ?? 0;
  return /^\s*(?:php|₱)?\s*[(-]|-\s*$/i.test(String(text)) ? -value : value;
};

/** Money that only moves between your own places is neither spending nor income. */
export function ownMoneyReason(raw) {
  if (/\b(?:cash[ -]?in|own account|between accounts|to (?:my )?savings|from your .{2,40} to your|to your .{2,40} from your)\b/i.test(raw)) return 'Looks like a move between your own accounts.';
  if (/\b(?:credit card payment|card payment|payment (?:(?!\b(?:using|with|via)\b).)*credit card|cc payment)\b/i.test(raw)) return 'Looks like a credit card payment. The purchases on that card are the spending.';
  return '';
}

function makeLine({ date, today, raw, amount, kind, balance = null, account = null }) {
  return {
    date: date ?? today, dateGuessed: !date, raw: cleanBankText(raw).slice(0, 200) || 'Bank transaction',
    amount, kind: kind ?? 'expense', sure: Boolean(kind), balance, account,
  };
}

function kindFromWords(text) {
  if (/\bsent (?:to )?you\b/i.test(text)) return 'income';
  const income = incomeWords.test(text), expense = expenseWords.test(text);
  return income === expense ? null : income ? 'income' : 'expense';
}

// ---- Tables with a header row (CSV or tab separated) ----

function splitCells(text, separator) {
  const rows = [[]];
  let cell = '', quoted = false;
  const endCell = () => { rows.at(-1).push(cell.trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === separator) endCell();
    else if (c === '\n') { endCell(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  endCell();
  return rows.filter(row => row.some(Boolean));
}

const columns = {
  date: /date/i, balance: /balance/i, debit: /debit|withdraw|charges|money out|paid out/i, credit: /credit|deposit|money in|paid in/i,
  amount: /amount/i, type: /^(?:type|dr ?\/ ?cr|cr ?\/ ?dr|d\/c)$/i, raw: /desc|particular|detail|remark|narrat|merchant|transaction$/i,
};

function readTable(text, today) {
  for (const separator of ['\t', ',', ';']) {
    const rows = splitCells(text, separator);
    const headerAt = rows.slice(0, 20).findIndex(row => row.length >= 3 && row.some(c => columns.date.test(c))
      && row.some(c => columns.debit.test(c) || columns.credit.test(c) || columns.amount.test(c)) && !row.some(c => findDate(c)));
    if (headerAt < 0) continue;
    const at = {};
    for (const [name, pattern] of Object.entries(columns)) {
      const taken = Object.values(at);
      at[name] = rows[headerAt].findIndex((cell, i) => pattern.test(cell) && !taken.includes(i));
    }
    const lines = [];
    let unread = 0;
    for (const row of rows.slice(headerAt + 1)) {
      const cell = name => (at[name] >= 0 ? row[at[name]] ?? '' : '');
      const date = findDate(cell('date'))?.date;
      const debit = toCents(cell('debit')), credit = toCents(cell('credit')), plain = signedCents(cell('amount'));
      const amount = debit ?? credit ?? (Math.abs(plain) || null);
      if (!date || !amount) {
        const whole = row.join(' ');
        if (/\d\.\d{2}/.test(whole) && !/balance|total/i.test(whole)) unread++;
        continue;
      }
      const type = `${cell('type')} ${cell('amount')}`;
      const kind = debit ? 'expense' : credit || /\b(?:cr|credit)\b/i.test(type) ? 'income' : /\b(?:dr|debit)\b/i.test(type) || plain < 0 ? 'expense' : null;
      const balance = cell('balance') ? signedCents(cell('balance')) : null;
      lines.push({ ...makeLine({ date, today, raw: cell('raw'), amount, kind, balance }), fromWords: kindFromWords(cell('raw')) });
    }
    if (lines.length) return { lines, unread };
  }
  return null;
}

// ---- Rows without a header: one per line, or each cell on its own line ----

const rowStart = text => { const found = findDate(text.slice(0, 40)); return found && found.index <= 2 ? found : null; };

function readRow(text, today) {
  const start = rowStart(text);
  let rest = text.slice(start.index + start.length).trimStart();
  // Statements often show a posting date right after the transaction date.
  const second = rowStart(rest);
  if (second) rest = rest.slice(second.index + second.length);
  const amounts = [...rest.matchAll(new RegExp(String.raw`(\(|-\s?)?(?:php|₱)?\s?(${money})(\)|-)?(?:\s*(cr|dr)\b)?`, 'gi'))];
  if (!amounts.length) return null;
  const first = amounts[0], last = amounts.at(-1);
  const raw = `${rest.slice(0, first.index)} ${rest.slice(last.index + last[0].length)}`;
  if (/\b(?:beginning|opening|ending|previous|forwarded|total) balance|balance (?:brought|carried)/i.test(raw)) return { ignore: true };
  const amount = toCents(first[2]);
  if (!amount) return null;
  const marker = first[4]?.toLowerCase();
  const kind = marker === 'cr' ? 'income' : marker === 'dr' || first[1] || first[3] ? 'expense' : null;
  return { ...makeLine({ date: start.date, today, raw, amount, kind, balance: amounts.length > 1 ? toCents(last[2]) : null }), fromWords: kindFromWords(raw) };
}

/** The running balance tells money in from money out, whichever way the rows are sorted. */
function settleKinds(lines) {
  const move = (i, step) => {
    const before = lines[i - step], now = lines[i];
    return before && before.balance !== null && now.balance !== null ? now.balance - before.balance : null;
  };
  const score = step => lines.filter((now, i) => Math.abs(move(i, step) ?? 0) === now.amount).length;
  const step = score(1) >= score(-1) ? 1 : -1;
  return lines.map(({ fromWords, ...now }, i) => {
    if (now.sure) return now;
    const change = move(i, step);
    if (Math.abs(change ?? 0) === now.amount) return { ...now, kind: change > 0 ? 'income' : 'expense', sure: true };
    return { ...now, kind: fromWords ?? 'expense', sure: Boolean(fromWords) };
  });
}

// ---- Alerts written as sentences ----

const alertStop = String.raw`(?=\s+(?:on|using|with|via|ref|reference|dated|amounting|was|has|is|thru|through|worth|for|from|to|at|and|your)\b|\s*[.,;:!](?:\s|$)|\s*\(|\s+(?:php|₱)|\s*$)`;

function readAlert(text, today) {
  if (/\b(?:otp|one[- ]?time (?:pin|password)|verification code)\b/i.test(text)) return { ignore: 'One-time PIN message. These are never kept.' };
  const amount = [...text.matchAll(new RegExp(String.raw`(?:php|₱|\bp)\s?(${money}|\d{1,3}(?:,\d{3})+|\d+)(?!\d)`, 'gi'))]
    .filter(m => !/(?:balance|bal|limit|due)[\s:.a-z]*$/i.test(text.slice(Math.max(0, m.index - 28), m.index)))
    .map(m => toCents(m[1]))[0];
  if (!amount) return null;
  if (/\b(?:declined|unsuccessful|failed|not successful|cancelled)\b/i.test(text)) return { ignore: 'Declined or failed, so no money moved.' };
  const kind = /\breceived\b(?! by)/i.test(text) ? 'income' : kindFromWords(text) ?? (expenseWords.test(text) ? 'expense' : null);
  let shop = '';
  for (const word of kind === 'income' ? ['from', 'by'] : ['at', 'to', 'from', 'for']) {
    const found = new RegExp(String.raw`\b${word}\s+(?!your\b|you\b|the\b|a\b|account\b|card\b|php\b|₱|\d(?!\d?-?[a-z]{3}))(.{2,60}?)${alertStop}`, 'i').exec(text);
    if (found) { shop = found[1]; break; }
  }
  if (!shop) shop = /^(?:[\w ]{2,20}:\s*)?(.{2,60}?) (?:has )?sent (?:to )?you\b/i.exec(text)?.[1] ?? '';
  // Kept in the text so both ends of a transfer can be recognised, today or in a later paste.
  const moved = isTransfer(text) || /\bsent\b|\breceived\b(?! by)/i.test(text);
  const raw = /\bwithdr(?:aw(?:al|n)?|ew)\b/i.test(text) ? `ATM withdrawal ${shop}` : ownMoneyReason(text) ? text.slice(0, 120)
    : shop ? (moved ? `Transfer ${shop}` : shop) : text.slice(0, 90);
  // A credit card purchase is spending, but it doesn't touch the bank account's balance.
  const onCredit = kind !== 'income' && /\bcredit card\b/i.test(text) && !ownMoneyReason(text);
  return makeLine({ date: findDate(text)?.date, today, raw, amount, kind, account: onCredit ? 'Credit card' : detectAccount(text, kind) });
}

/**
 * Returns { lines, ignored, unread }. Each line has the `account` it came from, or null when the text doesn't say.
 * `ignored` says what was left out on purpose,
 * `unread` counts rows that had an amount but could not be understood.
 */
export function parseBank(input, { today }) {
  const text = String(input ?? '').slice(0, MAX_BANK_TEXT).replace(/\u00a0/g, ' ').replace(/^\ufeff/, '').trim();
  if (!text) return { lines: [], ignored: [], unread: 0 };
  // Copied rows rarely name their own bank (and may name another), so only the text above them counts.
  const all = text.split('\n'), firstRow = all.findIndex(row => findDate(row) || /\d\.\d{2}\b/.test(row));
  const heading = all.slice(0, firstRow < 0 ? 20 : firstRow).map(row => detectAccount(row.trim())).find(Boolean) ?? null;
  const place = lines => lines.map(line => (line.account ? line : { ...line, account: heading }));
  const table = readTable(text, today);
  if (table) return { lines: place(settleKinds(table.lines)), ignored: [], unread: table.unread };

  const hasMoney = new RegExp(money), hasCurrency = /(?:php|₱)\s?\d/i;
  const rows = [], alerts = [], ignored = [];
  let block = [], message = [], unread = 0;
  const closeBlock = () => {
    const whole = block.join(' ');
    block = [];
    if (!whole) return;
    const row = readRow(whole, today);
    if (row && !row.ignore) rows.push(row); else if (!row && hasMoney.test(whole)) unread++;
  };
  const closeMessage = () => {
    const whole = message.join(' ');
    message = [];
    if (!whole) return;
    const alert = readAlert(whole, today);
    if (alert?.ignore) ignored.push(alert.ignore); else if (alert) alerts.push(alert); else if (hasMoney.test(whole)) unread++;
  };
  for (const part of text.split('\n')) {
    const now = part.trim();
    if (!now) { closeMessage(); if (hasMoney.test(block.join(' '))) closeBlock(); continue; }
    // A sentence that merely begins with a date is still an alert.
    const sentence = hasCurrency.test(now) && now.split(/\s+/).length > 9;
    if (rowStart(now) && !sentence) {
      closeMessage();
      // A second date on its own line is the posting date of the same row, not a new row.
      if (block.length === 1 && findDate(block[0])?.length === block[0].length && findDate(now)?.length === now.length) block.push(now);
      else { closeBlock(); block = [now]; }
    } else if (block.length && !sentence) block.push(now);
    else {
      closeBlock();
      // A message with its own amount stands alone, even with no blank line before the next one.
      if (hasCurrency.test(now) && hasCurrency.test(message.join(' '))) closeMessage();
      message.push(now);
    }
  }
  closeBlock();
  closeMessage();
  return { lines: place([...settleKinds(rows), ...alerts]), ignored, unread };
}
