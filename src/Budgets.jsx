import React, { useMemo, useState } from 'react';
import { cents, expenseCategories, summarize } from './transactions.js';
import { shiftMonth } from './dates.js';
import { averageSpending } from './insights.js';
import { money, peso } from './format.js';

/** Give it a `key` with the month, so changing the month starts from that month's saved amounts. */
export default function Budgets({ items, budgets, month, busy, onSave, onClose }) {
  const forMonth = m => budgets.filter(b => b.month?.startsWith(m));
  const saved = forMonth(month), previous = forMonth(shiftMonth(month, -1));
  const categories = [...new Set([...expenseCategories, ...saved.map(b => b.category)])];
  const [amounts, setAmounts] = useState(() => Object.fromEntries(saved.map(b => [b.category, String(Number(b.amount))])));
  const [problem, setProblem] = useState('');
  const spent = useMemo(() => new Map(summarize(items.filter(x => x.transaction_date.startsWith(month))).totals.map(t => [t.name, t.total])), [items, month]);
  const average = useMemo(() => averageSpending(items, month), [items, month]);
  const total = categories.reduce((sum, c) => { try { return sum + cents(amounts[c]); } catch { return sum; } }, 0);

  /** Fills only the empty boxes, so nothing already typed is lost. */
  const fill = values => setAmounts(old => ({ ...values, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v)) }));

  function submit(e) {
    e.preventDefault();
    try {
      const changes = categories.flatMap(category => {
        const row = saved.find(b => b.category === category), typed = (amounts[category] ?? '').replaceAll(',', '').trim();
        if (!typed) return row ? [{ id: row.id, month, category, amount: null }] : [];
        const amount = (cents(typed) / 100).toFixed(2);
        return row && cents(row.amount) === cents(typed) ? [] : [{ id: row?.id, month, category, amount }];
      });
      setProblem('');
      if (changes.length) onSave(changes); else onClose();
    } catch (error) { setProblem(error.message); }
  }

  return <section className="panel budgets">
    <div className="panelhead"><h2>Monthly budget</h2><div className="actions">
      {previous.length > 0 && <button type="button" disabled={busy} onClick={() => fill(Object.fromEntries(previous.map(b => [b.category, String(Number(b.amount))])))}>Copy last month</button>}
      {average.size > 0 && <button type="button" disabled={busy} onClick={() => fill(Object.fromEntries([...average].map(([c, n]) => [c, String(Math.ceil(n / 10000) * 100)])))}>Fill with my average</button>}
    </div></div>
    <p className="muted">Set a limit for the categories you want to watch and leave the rest empty.</p>
    <form className="entry" onSubmit={submit}>
      <ul>{categories.map(c => <li key={c}><label><span><b>{c}</b><small>{spent.has(c) ? `${money(spent.get(c))} spent this month` : average.has(c) ? `Usually ${peso(average.get(c))} a month` : 'Nothing spent yet'}</small></span>
        <input inputMode="decimal" placeholder="No limit" value={amounts[c] ?? ''} readOnly={busy} onChange={e => setAmounts(old => ({ ...old, [c]: e.target.value }))}/></label></li>)}</ul>
      {problem && <p className="notice" role="alert">{problem}</p>}
      <div className="budget-save"><p>Total <b>{peso(total)}</b></p><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save budget'}</button></div>
    </form>
  </section>;
}
