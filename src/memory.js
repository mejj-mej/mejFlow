// What mejFlow remembers from your own history: which category you use for a word, what a bank
// line turned out to be, and what something usually costs. Built in the browser from saved
// transactions, so there is nothing extra to store.
import { categoryFromWords, normalize } from './category-words.js';
import { expenseCategories, incomeCategories, cents } from './transactions.js';

const known = { expense: new Set(expenseCategories), income: new Set(incomeCategories) };
const fallback = { expense: 'Other', income: 'Other Income' };
const smallWords = new Set('a an and at for from in my of on the to with w ng sa ang mga si ni na ko and po kay para'.split(' '));
// Words banks add around the shop name. They say nothing about what was bought.
const bankWords = new Set('pos purchase purch debit credit card payment pay paid bdo unibank bpi metrobank unionbank landbank chinabank cimb eastwest gotyme pnb psbank rcbc seabank maribank tonik instapay pesonet bank online mobile app inc corp corporation co ltd ph phl php phils philippines manila makati quezon city branch ref reference no trace atm transaction trans txn via mastercard visa eps bills transfer sent received'.split(' '));

export const noteWords = text => normalize(text).split(' ').filter(w => w && !smallWords.has(w) && !/^\d+$/.test(w));

export const isBankWord = word => bankWords.has(normalize(word));

/** A stable key for a shop, so "POS STARBUCKS 0123 BGC" and "STARBUCKS BGC PH" match. */
export function shopKey(raw) {
  const all = noteWords(raw).filter(w => !/\d/.test(w));
  const useful = all.filter(w => !bankWords.has(w));
  return (useful.length ? useful : all).slice(0, 2).join(' ');
}

function tally(map, key, category) {
  if (!key) return;
  const counts = map.get(key) ?? new Map();
  counts.set(category, (counts.get(category) ?? 0) + 1);
  map.set(key, counts);
}

function leader(counts) {
  if (!counts) return null;
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const [category, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return { category, count, share: count / total };
}

const median = list => {
  const sorted = [...list].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

/** items must be newest first, which is how the app keeps them. */
export function buildMemory(items) {
  const exact = new Map(), votes = new Map(), shops = new Map(), prices = new Map();
  for (const x of items) {
    const name = normalize(x.description);
    const label = `${x.kind}:${name}`;
    const fromBank = x.merchant && x.merchant !== x.description;
    // Bank lines nobody has explained yet are guesses, so they must not teach anything.
    const trusted = x.source !== 'import' || Boolean(x.notes);
    if (!trusted) continue;
    if (known[x.kind]?.has(x.category) && x.category !== fallback[x.kind]) {
      if (!exact.has(label)) exact.set(label, x.category);
      for (const word of new Set(noteWords(x.description))) tally(votes, `${x.kind}:${word}`, x.category);
    }
    if (fromBank) {
      const key = `${x.kind}:${shopKey(x.merchant)}`;
      if (!shops.has(key)) shops.set(key, { description: x.description, category: x.category });
    }
    if (x.kind === 'expense') {
      const list = prices.get(name) ?? [];
      if (list.length < 5) prices.set(name, [...list, cents(x.amount)]);
    }
  }

  /** Your own habits win over the built-in words, but one odd entry doesn't. */
  function category(text, kind = 'expense') {
    const name = exact.get(`${kind}:${normalize(text)}`);
    if (name) return { category: name, from: 'history' };
    const habits = noteWords(text).map(w => leader(votes.get(`${kind}:${w}`))).filter(Boolean).sort((a, b) => b.count - a.count);
    const strong = habits.find(h => h.count >= 2 && h.share >= .7);
    if (strong) return { category: strong.category, from: 'history' };
    const word = categoryFromWords(text, kind);
    if (word) return { category: word.category, from: 'words', word: word.word };
    if (habits.length) return { category: habits[0].category, from: 'history' };
    return { category: fallback[kind], from: 'none' };
  }

  return {
    category,
    shop: (raw, kind = 'expense') => shops.get(`${kind}:${shopKey(raw)}`) ?? null,
    /** Middle of the last five prices for the same label, in cents, or null. */
    usual: text => { const list = prices.get(normalize(text)); return list ? median(list) : null; },
  };
}

/** Things you log often, for one-tap repeats. */
export function frequentNotes(items, { since, limit = 4 } = {}) {
  const groups = new Map();
  for (const x of items) {
    if (x.kind !== 'expense' || x.transaction_date < since || (x.source === 'import' && !x.notes)) continue;
    const key = normalize(x.description);
    const group = groups.get(key) ?? { label: x.description, amounts: [] };
    group.amounts.push(cents(x.amount));
    groups.set(key, group);
  }
  return [...groups.values()].filter(g => g.amounts.length >= 2 && g.label.length <= 28)
    .sort((a, b) => b.amounts.length - a.amounts.length).slice(0, limit)
    .map(g => ({ label: g.label, amount: median(g.amounts.slice(0, 5)) }));
}
