// Notes waiting for an amount, the last balance check of each account, utang, and transfers between your
// own accounts (utang and transfers are neither spending nor income). The database has no table for these yet,
// so they stay in this browser, separate for each user. Saved transactions always go to Supabase.
import { DEFAULT_ACCOUNT, accounts } from './accounts.js';

const MAX_NOTES = 200, MAX_MOVES = 2000;
const isNote = n => n && typeof n.id === 'string' && typeof n.label === 'string' && typeof n.text === 'string'
  && typeof n.category === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.date) && ['income', 'expense'].includes(n.kind);
const isMove = m => m && /^\d{4}-\d{2}-\d{2}$/.test(m.transaction_date) && /^\d{1,10}\.\d{2}$/.test(m.amount) && Number(m.amount) > 0
  && typeof m.merchant === 'string' && typeof m.payment_method === 'string' && ['income', 'expense'].includes(m.kind);
const isAnchor = a => a && Number.isSafeInteger(a.balance) && Number.isSafeInteger(a.counted) && /^\d{4}-\d{2}-\d{2}$/.test(a.date);
const isDebt = d => d && typeof d.id === 'string' && typeof d.person === 'string' && d.person !== '' && ['in', 'out'].includes(d.direction)
  && Number.isSafeInteger(d.amount) && d.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && (d.payment === null || typeof d.payment === 'string');

export const emptyStore = () => ({ notes: [], anchors: {}, moves: [], debts: [] });

/** Looked up on each call, because just touching localStorage throws in some private modes. */
export const browserStorage = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

export function createNoteStore(userId, storage) {
  const key = `mejflow:notes:v1:${userId}`;
  return {
    load() {
      try {
        const saved = JSON.parse(storage.getItem(key)) ?? {};
        // The first version checked BDO only and kept a single `anchor`.
        const found = saved.anchors ?? { [DEFAULT_ACCOUNT]: saved.anchor };
        return {
          notes: Array.isArray(saved.notes) ? saved.notes.filter(isNote) : [],
          anchors: Object.fromEntries(accounts.filter(account => isAnchor(found[account])).map(account => [account, found[account]])),
          moves: Array.isArray(saved.moves) ? saved.moves.filter(isMove) : [],
          debts: Array.isArray(saved.debts) ? saved.debts.filter(isDebt) : [],
        };
      } catch { return emptyStore(); }
    },
    /** Returns false when the browser refuses to store it (private mode, full disk). */
    save({ notes, anchors, moves, debts }) {
      try { storage.setItem(key, JSON.stringify({ notes: notes.slice(0, MAX_NOTES), anchors, moves: moves.slice(0, MAX_MOVES), debts })); return true; } catch { return false; }
    },
  };
}
