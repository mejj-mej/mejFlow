// The banks and e-wallets mejFlow can read, and how to tell which one a message or transaction belongs to.
export const DEFAULT_ACCOUNT = 'BDO';
const names = {
  BDO: 'bdo(?: unibank)?', GCash: 'g-?cash', Maya: '(?:pay ?)?maya', BPI: 'bpi|bank of the philippine islands',
  Metrobank: 'metro ?bank', UnionBank: 'union ?bank(?: of the philippines)?',
};
export const accounts = Object.keys(names);
/** Every account name as one regex fragment, for patterns that need "any bank". */
export const anyAccount = Object.values(names).join('|');

/** 'BDO', 'GCash'…, 'Credit card', 'Not an account' (cash, other wallets), or '' when it wasn't said. */
function placeOf(payment) {
  const text = payment ?? '';
  if (/credit/i.test(text)) return 'Credit card';
  const name = accounts.find(account => new RegExp(names[account], 'i').test(text));
  return name ?? (/cash|grab ?pay|shopee ?pay|wallet/i.test(text) ? 'Not an account' : '');
}

/** The account a transaction changes, or null. Unspecified ones count as BDO, the main account. */
export function accountOf(x) {
  const place = placeOf(x.payment_method);
  return place === '' ? DEFAULT_ACCOUNT : accounts.includes(place) ? place : null;
}

/** True when a saved transaction could be this account's line. One with no account named fits any of them. */
export const couldBeFrom = (x, account) => ['', account].includes(placeOf(x.payment_method));

export const mentionsAccount = (text, account) => new RegExp(`\\b(?:${names[account]})\\b`, 'i').test(text);

/** Words that mean money was moved rather than spent at a shop. */
export const isTransfer = text => /\b(?:transfer(?:red)?|insta ?pay|pesonet|cash[ -]?in|top[ -]?up)\b/i.test(text);

/**
 * Which account wrote this message. "BPI: …" or "your Maya Wallet" is the owner; "sent to GCash" is only
 * the other side. Returns null when that isn't clear, so the user is told instead of misled.
 */
export function detectAccount(text, kind = null) {
  const scores = accounts.map(account => {
    const name = `\\b(?:${names[account]})\\b`;
    const has = pattern => new RegExp(pattern, 'i').test(text);
    if (!has(name)) return 0;
    if (has(`^\\W*(?:from:?\\s*)?${name}\\s*(?:[:|\\]–—-]|$)`) || has(`[-–—]\\s*${name}\\W*$`)) return 4;
    // "from your BDO to your GCash" is yours twice: money out belongs to the first, money in to the second.
    if (has(`(?<!${kind === 'income' ? 'from' : 'to'} )\\byour ${name}`) || has(`\\bof ${name}`)) return 3;
    if (has(`(?<!\\b(?:to|from|at|for|into) (?:an? |the |your )?)${name}\\s+(?:wallet|app|account|acct|card|online|mobile|advisory|alert|credit|debit)`)) return 2;
    return has(`(?<!\\b(?:to|from|at|for|into) (?:an? |the |your )?)${name}`) ? 1 : 0;
  });
  const best = Math.max(...scores);
  return best && scores.filter(score => score === best).length === 1 ? accounts[scores.indexOf(best)] : null;
}
