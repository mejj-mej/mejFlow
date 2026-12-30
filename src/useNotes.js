import { useMemo, useRef, useState } from 'react';
import { addTransactions, removeTransactions, saveTransaction } from './data.js';
import { makeAnchor } from './balance.js';
import { explainLine, needsNote, toImport } from './matching.js';
import { buildMemory } from './memory.js';
import { browserStorage, createNoteStore } from './note-store.js';
import { payload, today } from './transactions.js';

const MAX_IMPORT = 500;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const toRow = d => ({
  ...payload({ date: d.date, merchant: d.label, amount: (d.amount / 100).toFixed(2), category: d.category, type: d.kind === 'income' ? 'Income' : 'Expense', note: '', payment: d.payment }),
  source: 'manual',
});

/** Everything the note box, BDO import and balance check can save. `mutate` handles the lock, messages and reload. */
export default function useNotes({ userId, scope, items, mutate }) {
  const store = useMemo(() => createNoteStore(userId, browserStorage), [userId]);
  const [local, setLocal] = useState(() => store.load());
  const latest = useRef(local);
  const memory = useMemo(() => buildMemory(items), [items]);
  const queue = useMemo(() => items.filter(needsNote), [items]);

  function keep(next) {
    if (!store.save(next)) throw new Error('this browser is blocking storage, so notes without an amount can’t be kept.');
    latest.current = next;
    if (scope.current()) setLocal(next);
  }
  const putBack = done => Promise.allSettled(done.map(({ item, values }) => saveTransaction(userId, Object.fromEntries(Object.keys(values).map(key => [key, item[key]])), item.id)));

  /**
   * Changes first, new rows last and in one request. If anything fails, the earlier steps are put back,
   * so trying again never adds a transaction twice. Returns the function that undoes all of it.
   */
  async function apply({ changes = [], rows = [], next }) {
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
    } catch (error) {
      if (scope.current()) await putBack(done);
      if (next) keep(before);
      throw error;
    }
    return async () => {
      scope.assert();
      if (created.length) await removeTransactions(userId, created.map(x => x.id));
      await putBack(done);
      if (next) keep(before);
    };
  }

  function saveNote({ entries, links, waiting }) {
    return mutate(() => apply({
      rows: entries.map(toRow),
      changes: links.map(({ item, draft }) => ({ item, values: explainLine(item, draft, draft.label) })),
      next: waiting.length ? { notes: [...waiting.map(d => ({ id: crypto.randomUUID(), text: d.label, label: d.label, category: d.category, kind: d.kind, date: d.date })), ...latest.current.notes] } : undefined,
    }), [entries.length && `${plural(entries.length, 'transaction')} saved.`, links.length && `${plural(links.length, 'note')} added to BDO activity.`, waiting.length && `${plural(waiting.length, 'note')} waiting for an amount.`].filter(Boolean).join(' '));
  }

  const explain = (lines, draft, text) => mutate(
    () => apply({ changes: lines.map(item => ({ item, values: explainLine(item, draft, text) })) }),
    `“${draft.label}” added${lines.length > 1 ? ` to ${lines.length} transactions` : ''}. mejFlow will remember this shop.`,
  );

  function importLines(chosen) {
    const fresh = chosen.filter(r => r.status !== 'linked'), linked = chosen.filter(r => r.status === 'linked');
    const used = new Set(chosen.map(r => r.noteId).filter(Boolean));
    return mutate(() => {
      if (fresh.length > MAX_IMPORT) throw new Error(`choose ${MAX_IMPORT} transactions or fewer at a time.`);
      return apply({
        rows: fresh.map(toImport), changes: linked.map(r => ({ item: r.item, values: { merchant: r.line.raw } })),
        next: used.size ? { notes: latest.current.notes.filter(n => !used.has(n.id)) } : undefined,
      });
    }, [fresh.length && `${plural(fresh.length, 'transaction')} added from BDO.`, linked.length && `${linked.length} matched to what you already typed.`].filter(Boolean).join(' '));
  }

  function saveBalance({ balance, entries }) {
    return mutate(() => {
      const rows = entries.map(toRow);
      return apply({ rows, next: { anchor: makeAnchor(balance, [...items, ...rows], today()) } });
    }, entries.length ? `${plural(entries.length, 'transaction')} saved. Your balance matches.` : 'Balance saved.');
  }

  const removeNote = id => mutate(() => apply({ next: { notes: latest.current.notes.filter(n => n.id !== id) } }), 'Note removed.');
  const clearDevice = () => mutate(() => apply({ next: { notes: [], anchor: null } }), 'Waiting notes and balance check removed from this browser.');

  return { ...local, memory, queue, saveNote, explain, importLines, saveBalance, removeNote, clearDevice };
}
