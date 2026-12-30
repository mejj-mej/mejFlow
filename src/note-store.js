// Notes waiting for a BDO amount, and the last balance check. The database has no table for these yet,
// so they stay in this browser, separate for each account. Saved transactions always go to Supabase.
const MAX_NOTES = 200;
const isNote = n => n && typeof n.id === 'string' && typeof n.label === 'string' && typeof n.text === 'string'
  && typeof n.category === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.date) && ['income', 'expense'].includes(n.kind);
const isAnchor = a => a && Number.isSafeInteger(a.balance) && Number.isSafeInteger(a.counted) && /^\d{4}-\d{2}-\d{2}$/.test(a.date);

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
        return { notes: Array.isArray(saved.notes) ? saved.notes.filter(isNote) : [], anchor: isAnchor(saved.anchor) ? saved.anchor : null };
      } catch { return { notes: [], anchor: null }; }
    },
    /** Returns false when the browser refuses to store it (private mode, full disk). */
    save({ notes, anchor }) {
      try { storage.setItem(key, JSON.stringify({ notes: notes.slice(0, MAX_NOTES), anchor })); return true; } catch { return false; }
    },
  };
}
