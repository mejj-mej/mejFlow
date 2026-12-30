// Joins the two halves of a purchase: BDO knows the amount, your note knows what it was for.
import { daysBetween } from './dates.js';
import { cents } from './transactions.js';
import { shopKey, noteWords, isBankWord } from './memory.js';
import { ownMoneyReason } from './bdo-parser.js';
import { affectsBank } from './balance.js';

export const isOther = category => category === 'Other' || category === 'Other Income';
/** A bank line that nobody has explained and the word list could not place. */
export const needsNote = x => x.source === 'import' && !x.notes && isOther(x.category);
const isUnexplained = x => x.source === 'import' && !x.notes;

/** "POS PURCHASE STARBUCKS BGC" → "Starbucks BGC" */
export function prettyShop(raw) {
  if (/withdr/i.test(raw)) return 'Cash withdrawal';
  const parts = String(raw).split(/\s+/).filter(Boolean);
  let start = 0;
  while (start < parts.length - 1 && (isBankWord(parts[start]) || /^\W+$/.test(parts[start]))) start++;
  const text = parts.slice(start).join(' ').replace(/[\s,;:-]+$/, '').replace(/\s+\d+$/, '');
  if (text !== text.toUpperCase()) return text;
  // Initials such as BGC, SM or KFC stay in capitals.
  return text.replace(/[A-Z][A-Z']{2,}/g, word => (/[AEIOU]/.test(word) ? word[0] + word.slice(1).toLowerCase() : word));
}

/** How well a note fits a bank line. Below MATCH_SCORE they are left apart. */
export const MATCH_SCORE = 2;
export function matchScore(note, line, memory) {
  const wait = daysBetween(note.date, line.date);
  if (note.kind !== line.kind || wait < -1 || wait > 5) return -Infinity;
  let score = 2 - Math.abs(wait) * .5;
  const shopWords = new Set(noteWords(line.raw));
  if (noteWords(note.label).some(word => shopWords.has(word))) score += 5;
  const place = memory.shop(line.raw, line.kind)?.category ?? memory.category(line.raw, line.kind).category;
  if (!isOther(place) && !isOther(note.category)) score += place === note.category ? 3 : -4;
  const usual = memory.usual(note.label);
  if (usual && Math.abs(usual - line.amount) <= usual * .25) score += 2;
  return score;
}

/** Pairs each note with at most one line and each line with at most one note, best fit first. */
export function pairNotes(notes, lines, memory) {
  const options = notes.flatMap(note => lines.map(line => ({ note, line, score: matchScore(note, line, memory) })))
    .filter(option => option.score >= MATCH_SCORE).sort((a, b) => b.score - a.score);
  const pairs = new Map(), used = new Set();
  for (const { note, line } of options) {
    if (used.has(note) || pairs.has(line)) continue;
    used.add(note);
    pairs.set(line, note);
  }
  return pairs;
}

/** A saved bank transaction in the shape matchScore expects. */
const asLine = x => ({ raw: x.merchant || x.description, amount: cents(x.amount), date: x.transaction_date, kind: x.kind, item: x });

/**
 * The saved bank line a typed note most likely describes, if any. With an amount, only the same amount
 * counts, so typing something BDO already brought in doesn't add it twice.
 */
export function findLineForNote(draft, items, memory, taken = new Set()) {
  const open = items.filter(x => isUnexplained(x) && !taken.has(x.id));
  if (draft.amount) return open.find(x => x.kind === draft.kind && cents(x.amount) === draft.amount && Math.abs(daysBetween(draft.date, x.transaction_date)) <= 3) ?? null;
  const lines = open.map(asLine);
  const [line] = pairNotes([draft], lines, memory).keys();
  return line?.item ?? null;
}

/**
 * Decides what each bank line is before anything is saved.
 * status: new · noted (a waiting note fits) · linked (you already typed it) · duplicate · own (your own money moving)
 */
export function reviewLines(lines, { items, notes, memory }) {
  const taken = new Set();
  const claim = test => { const found = items.find(x => !taken.has(x.id) && test(x)); if (found) taken.add(found.id); return found; };
  const same = (x, line) => x.kind === line.kind && cents(x.amount) === line.amount;
  const near = (x, line, days) => Math.abs(daysBetween(x.transaction_date, line.date)) <= days;
  const results = new Map();

  // Exact repeats first, so a second identical coffee is not mistaken for the first one.
  for (const line of lines) if (claim(x => same(x, line) && x.merchant === line.raw && near(x, line, 0))) results.set(line, { status: 'duplicate', reason: 'Already saved.' });
  for (const line of lines) {
    if (results.has(line)) continue;
    if (claim(x => same(x, line) && x.merchant === line.raw && near(x, line, 3) && x.source !== 'import')) { results.set(line, { status: 'duplicate', reason: 'Already saved.' }); continue; }
    const typed = claim(x => same(x, line) && x.source !== 'import' && affectsBank(x) && near(x, line, 3));
    if (typed) { results.set(line, { status: 'linked', item: typed, reason: `Matches “${typed.description}”, so it won’t be added twice.` }); continue; }
    if (claim(x => same(x, line) && x.source === 'import' && near(x, line, 3))) results.set(line, { status: 'duplicate', reason: 'Same amount as a line you saved within 3 days. Tick it if it is a separate one.' });
  }
  for (const line of lines) {
    const reason = !results.has(line) && ownMoneyReason(line.raw);
    if (reason) results.set(line, { status: 'own', reason });
  }

  const pairs = pairNotes(notes, lines.filter(line => !results.has(line)), memory);
  return lines.map((line, index) => {
    const found = results.get(line) ?? { status: 'new', reason: '' };
    const note = pairs.get(line);
    const known = memory.shop(line.raw, line.kind);
    const guess = known ?? memory.category(line.raw, line.kind);
    return {
      id: index, line, ...found, include: found.status === 'new' || found.status === 'linked',
      ...(note ? { status: 'noted', noteId: note.id, reason: `From your note “${note.text}”.` } : {}),
      kind: line.kind, note: note ? note.label : known ? known.description : '',
      description: prettyShop(line.raw),
      category: note && !isOther(note.category) ? note.category : guess.category,
    };
  });
}

/** Swapping money in and out also swaps the category list. */
export function withKind(row, kind, memory) {
  return { ...row, kind, category: memory.category(row.note || row.line.raw, kind).category };
}

/** Database values for a reviewed line. */
export function toImport(row) {
  const note = row.note.trim();
  return {
    transaction_date: row.line.date, description: (note || row.description).slice(0, 300), merchant: row.line.raw,
    amount: (row.line.amount / 100).toFixed(2), kind: row.kind, category: row.category, notes: note || null, payment_method: 'BDO', source: 'import',
  };
}

/** Changes to a saved bank line once a note says what it was. */
export function explainLine(item, draft, text) {
  return {
    description: (draft.label || item.description).slice(0, 300),
    category: isOther(draft.category) ? item.category : draft.category,
    notes: text.trim().slice(0, 5000),
  };
}

export const sameShop = (a, b) => a.kind === b.kind && shopKey(a.merchant) !== '' && shopKey(a.merchant) === shopKey(b.merchant);
