// The banks and e-wallets mejFlow can read, and how to tell which one a message or transaction belongs to.
// No bank is special: a note or line that names none belongs to the main account the user picks, if any.
export const ANY_ACCOUNT = 'Any account';
/** For a bank that isn't listed. It can be chosen, but never detected in a message. */
export const OTHER_BANK = 'Other bank';
const names = {
  BDO: 'bdo(?: unibank)?', BPI: 'bpi|bank of the philippine islands', 'China Bank': 'china ?bank', CIMB: 'cimb(?: bank)?',
  EastWest: 'east ?west ?bank|eastwest', GCash: 'g-?cash', GoTyme: 'go ?tyme(?: bank)?', Landbank: 'land ?bank(?: of the philippines)?',
  Maya: '(?:pay ?)?maya', Metrobank: 'metro ?bank', PNB: 'pnb|philippine national bank', PSBank: 'ps ?bank', RCBC: 'rcbc',
  SeaBank: 'sea ?bank|mari ?bank', 'Security Bank': 'security ?bank', Tonik: 'tonik(?: bank)?',
  UnionBank: 'union ?bank(?: of the philippines)?', [OTHER_BANK]: 'other bank',
};
export const accounts = Object.keys(names);
export const accountWords = account => names[account];
/** Every account name as one regex fragment, for patterns that need "any bank". */
export const anyAccount = Object.values(names).join('|');

/** An account name, 'Credit card', 'Not an account' (cash, other wallets), or '' when it wasn't said. */
export function placeOf(payment) {
  const text = payment ?? '';
  if (/credit/i.test(text)) return 'Credit card';
  const name = accounts.find(account => new RegExp(names[account], 'i').test(text));
  return name ?? (/cash|grab ?pay|shopee ?pay|wallet/i.test(text) ? 'Not an account' : '');
}

/** The account a transaction changes, or null. One that names no account changes `main`, once the user has picked it. */
export function accountOf(x, main = ANY_ACCOUNT) {
  const place = placeOf(x.payment_method) || main;
  return accounts.includes(place) ? place : null;
}

/** True when two payments could be the same account. One that names no account fits any of them, but never cash. */
export function sameAccount(a, b) {
  const one = placeOf(a), two = placeOf(b);
  return one === two || (one === '' && two !== 'Not an account') || (two === '' && one !== 'Not an account');
}

export const mentionsAccount = (text, account) => new RegExp(`\\b(?:${names[account]})\\b`, 'i').test(text);

/** Words that mean money was moved rather than spent at a shop. */
export const isTransfer = text => /\b(?:transfer(?:red)?|insta ?pay|pesonet|cash[ -]?in|top[ -]?up)\b/i.test(text);

/**
 * Which account wrote this message. "BPI: …" or "your Maya Wallet" is the owner; "sent to GCash" is only
 * the other side. Returns null when that isn't clear, so the user is told instead of misled.
 */
export function detectAccount(text, kind = null) {
  const scores = accounts.map(account => {
    if (account === OTHER_BANK) return 0;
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
