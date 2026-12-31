import { useMemo, useRef, useState } from 'react';
import { addTransactions, removeTransactions, saveTransaction } from './data.js';
import { makeAnchor } from './balance.js';
import { ANY_ACCOUNT, accountOf } from './accounts.js';
import { NOT_MOVED, debtMoves, debtTotals } from './debts.js';
import { explainLine, itemToMove, needsNote, toImport, toMove } from './matching.js';
import { buildMemory } from './memory.js';
import { browserStorage, createNoteStore, emptyStore } from './note-store.js';
import { cents, payload, today } from './transactions.js';

const MAX_IMPORT = 500;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// What an undo needs to put a removed transaction back as it was.
const withoutOwner = ({ user_id, updated_at, ...row }) => row;
const toRow = d => ({
  ...payload({ date: d.date, merchant: d.label, amount: (d.amount / 100).toFixed(2), category: d.category, type: d.kind === 'income' ? 'Income' : 'Expense', note: '', payment: d.payment === ANY_ACCOUNT ? '' : d.payment }),
  source: 'manual',
});

const toDebt = d => ({
  id: crypto.randomUUID(), person: d.debt.person, direction: d.kind === 'income' ? 'in' : 'out', amount: d.amount, date: d.date,
  payment: d.payment === NOT_MOVED ? null : d.payment, note: d.debt.note ?? '', ...(d.raw ? { raw: d.raw } : {}),
});
/** A bank line that a note says is utang. The bank's own date, amount and direction are used. */
const lineToDebt = (x, debt) => toDebt({ debt, kind: x.kind, amount: cents(x.amount), date: x.transaction_date, payment: accountOf(x) || x.payment_method || ANY_ACCOUNT, raw: x.merchant });

/** Everything the note box, bank import and balance check can save. `mutate` handles the lock, messages and reload. */
export default function useNotes({ userId, scope, items, mutate }) {
  const store = useMemo(() => createNoteStore(userId, browserStorage), [userId]);
  const [local, setLocal] = useState(() => store.load());
  const latest = useRef(local);
  const memory = useMemo(() => buildMemory(items), [items]);
  const queue = useMemo(() => items.filter(needsNote), [items]);
  const people = useMemo(() => debtTotals(local.debts), [local.debts]);
  // Everything that changed a balance without being spending or income.
  const moves = useMemo(() => [...local.moves, ...debtMoves(local.debts)], [local]);

  function keep(next) {
    if (!store.save(next)) throw new Error('this browser is blocking storage, so notes without an amount can’t be kept.');
    latest.current = next;
    if (scope.current()) setLocal(next);
  }
  const putBack = done => Promise.allSettled(done.map(({ item, values }) => saveTransaction(userId, Object.fromEntries(Object.keys(values).map(key => [key, item[key]])), item.id)));

  /**
   * Changes first, then new rows in one request, then removals. If anything fails, the earlier steps are put back,
   * so trying again never adds a transaction twice. Returns the function that undoes all of it.
   */
  async function apply({ changes = [], rows = [], removals = [], next }) {
    const before = latest.current, done = [];
    let created = [];
    try {
      if (next) keep({ ...before, ...next });
      for (const change of changes) {
        scope.assert();
        await saveTransaction(userId, change.values, change.item.id);
        done.push(change);
      }
      scope.assert();
      if (rows.length) created = await addTransactions(userId, rows);
      if (removals.length) {
        scope.assert();
        await removeTransactions(userId, removals.map(x => x.id));
      }
    } catch (error) {
      if (scope.current()) {
        if (created.length) await removeTransactions(userId, created.map(x => x.id)).catch(() => {});
        await putBack(done);
      }
      if (next) keep(before);
      throw error;
    }
    return async () => {
      scope.assert();
      if (removals.length) await addTransactions(userId, removals.map(withoutOwner));
      if (created.length) await removeTransactions(userId, created.map(x => x.id));
      await putBack(done);
      if (next) keep(before);
    };
  }

  /** `debts` go to the utang list. One found in the bank activity carries that `line`, which stops being a transaction. */
  function saveNote({ entries, links, waiting, debts = [] }) {
    const next = {
      ...(waiting.length ? { notes: [...waiting.map(d => ({ id: crypto.randomUUID(), text: d.label, label: d.label, category: d.category, kind: d.kind, date: d.date, payment: d.payment })), ...latest.current.notes] } : {}),
      ...(debts.length ? { debts: [...debts.map(d => (d.line ? lineToDebt(d.line, d.debt) : toDebt(d))), ...latest.current.debts] } : {}),
    };
    return mutate(() => apply({
      removals: debts.map(d => d.line).filter(Boolean),
      rows: entries.map(toRow),
      changes: links.map(({ item, draft }) => ({ item, values: explainLine(item, draft, draft.label) })),
      next: Object.keys(next).length ? next : undefined,
    }), [entries.length && `${plural(entries.length, 'transaction')} saved.`, links.length && `${plural(links.length, 'note')} added to bank activity.`, debts.length && 'Utang list updated.', waiting.length && `${plural(waiting.length, 'note')} waiting for an amount.`].filter(Boolean).join(' '));
  }

  const explain = (lines, draft, text) => (draft.debt ? mutate(
    () => apply({ removals: lines, next: { debts: [...lines.map(x => lineToDebt(x, draft.debt)), ...latest.current.debts] } }),
    `Moved to your utang list (${draft.debt.person}).`,
  ) : mutate(
    () => apply({ changes: lines.map(item => ({ item, values: explainLine(item, draft, text) })) }),
    `“${draft.label}” added${lines.length > 1 ? ` to ${lines.length} transactions` : ''}. mejFlow will remember this shop.`,
  ));

  /** `chosen` become transactions. `transfers` are own money: noted here for the balances, never as spending. */
  function importLines({ chosen, transfers }) {
    const owed = chosen.filter(r => r.debt), fresh = chosen.filter(r => r.status !== 'linked' && !r.debt), linked = chosen.filter(r => r.status === 'linked' && !r.debt);
    const used = new Set(chosen.map(r => r.noteId).filter(Boolean));
    const removals = transfers.map(r => r.other).filter(Boolean);
    const moves = [...transfers.map(r => toMove(r.line)), ...removals.map(itemToMove)];
    const next = {
      ...(used.size ? { notes: latest.current.notes.filter(n => !used.has(n.id)) } : {}),
      ...(moves.length ? { moves: [...moves, ...latest.current.moves] } : {}),
      ...(owed.length ? { debts: [...owed.map(r => lineToDebt(toImport(r), r.debt)), ...latest.current.debts] } : {}),
    };
    return mutate(() => {
      if (fresh.length > MAX_IMPORT) throw new Error(`choose ${MAX_IMPORT} transactions or fewer at a time.`);
      return apply({
        rows: fresh.map(toImport), removals,
        changes: linked.map(r => ({ item: r.item, values: { merchant: r.line.raw, ...(accountOf(r.item) !== r.account ? { payment_method: r.account } : {}) } })),
        next: Object.keys(next).length ? next : undefined,
      });
    }, [fresh.length && `${plural(fresh.length, 'transaction')} added.`, linked.length && `${linked.length} matched to what you already typed.`, moves.length && `${plural(transfers.length, 'transfer')} between your accounts noted.`, owed.length && `${owed.length} moved to your utang list.`].filter(Boolean).join(' '));
  }

  function saveBalance({ account, balance, entries }) {
    return mutate(() => {
      const rows = entries.filter(d => !d.debt).map(toRow), debts = [...entries.filter(d => d.debt).map(toDebt), ...latest.current.debts];
      return apply({ rows, next: { debts, anchors: { ...latest.current.anchors, [account]: makeAnchor(balance, [...items, ...latest.current.moves, ...debtMoves(debts), ...rows], today(), account) } } });
    }, entries.length ? `${plural(entries.length, 'item')} saved. Your ${account} balance matches.` : `${account} balance saved.`);
  }

  const removeNote = id => mutate(() => apply({ next: { notes: latest.current.notes.filter(n => n.id !== id) } }), 'Note removed.');
  const settleDebt = entry => mutate(() => apply({ next: { debts: [toDebt(entry), ...latest.current.debts] } }), 'Utang list updated.');
  const removeDebt = id => mutate(() => apply({ next: { debts: latest.current.debts.filter(d => d.id !== id) } }), 'Utang entry removed.');
  const setMain = main => mutate(() => apply({ next: { main } }), main === ANY_ACCOUNT ? 'Main account cleared.' : `${main} is now your main account.`);
  const clearDevice = () => mutate(() => apply({ next: emptyStore() }), 'Main account, waiting notes, balance checks, transfers and utang removed from this browser.');

  const hasLocal = local.notes.length + local.moves.length + local.debts.length + Object.keys(local.anchors).length > 0 || local.main !== ANY_ACCOUNT;
  return { ...local, moves, people, hasLocal, memory, queue, saveNote, explain, importLines, saveBalance, removeNote, settleDebt, removeDebt, setMain, clearDevice };
}
