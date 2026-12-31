import React, { useState } from 'react';
import { paymentChoices, today } from './transactions.js';
import { ANY_ACCOUNT } from './accounts.js';
import { NOT_MOVED, debtTitle } from './debts.js';
import { readBalance } from './balance.js';
import { shortDate } from './dates.js';
import { peso } from './format.js';

function SettleForm({ person, net, main, busy, onSave, onClose }) {
  const [typed, setTyped] = useState((Math.abs(net) / 100).toFixed(2)), [payment, setPayment] = useState(main);
  const amount = readBalance(typed), valid = amount > 0 && amount <= Math.abs(net);
  return <form className="debt-settle" onSubmit={async e => {
    e.preventDefault();
    if (valid && !busy && await onSave({ debt: { person }, kind: net > 0 ? 'income' : 'expense', amount, date: today(), payment })) onClose();
  }}>
    <label>{net > 0 ? `${person} paid` : 'You paid'}<input inputMode="decimal" autoFocus value={typed} readOnly={busy} onChange={e => setTyped(e.target.value)}/></label>
    <label>{net > 0 ? 'Into' : 'From'}<select value={payment} disabled={busy} onChange={e => setPayment(e.target.value)}>{[...paymentChoices(main), NOT_MOVED].map(p => <option key={p}>{p}</option>)}</select></label>
    <div className="actions"><button className="primary" disabled={busy || !valid}>Save</button><button type="button" className="textbutton" disabled={busy} onClick={onClose}>Cancel</button></div>
    {typed && !valid && <p className="notice">Enter an amount up to {peso(Math.abs(net))}.</p>}
  </form>;
}

function Entries({ row, busy, onRemove }) {
  return <ul className="debt-entries">{row.entries.map(d => <li key={d.id}>
    <div><span>{debtTitle(d)}</span><small>{shortDate(d.date, today())}{d.payment && d.payment !== ANY_ACCOUNT && ` · ${d.payment}`}{d.note && ` · ${d.note}`}</small></div>
    <strong>{peso(d.amount)}</strong>
    <button type="button" className="delete" disabled={busy} aria-label={`Remove ${debtTitle(d)}, ${peso(d.amount)}`} onClick={() => onRemove(d.id)}>×</button>
  </li>)}</ul>;
}

/** Who owes whom. Entries come from the note box ("lent Ana 500"); this is where they are paid back or fixed. */
export default function DebtPanel({ people, main, busy, onSettle, onRemove }) {
  const [settling, setSettling] = useState(null);
  if (!people.length) return null;
  const open = people.filter(p => p.net !== 0), done = people.filter(p => p.net === 0);
  const sum = sign => open.filter(p => Math.sign(p.net) === sign).reduce((total, p) => total + Math.abs(p.net), 0);
  const summary = [sum(1) && `${peso(sum(1))} to collect`, sum(-1) && `${peso(sum(-1))} to pay`].filter(Boolean).join(' · ');
  return <section className="panel debts">
    <div className="panelhead"><h2>Utang</h2><span>{summary || 'All settled'}</span></div>
    <ul>{open.map(row => <li key={row.key}>
      <div className="debt-row">
        <div><b>{row.person}</b><small>{row.net > 0 ? 'owes you' : 'you owe'}</small></div>
        <strong className={row.net > 0 ? 'positive' : ''}>{peso(Math.abs(row.net))}</strong>
        {settling !== row.key && <button type="button" disabled={busy} aria-label={`Record a payment, ${row.person}`} onClick={() => setSettling(row.key)}>{row.net > 0 ? 'Paid me' : 'I paid'}</button>}
      </div>
      {settling === row.key && <SettleForm person={row.person} net={row.net} main={main} busy={busy} onSave={onSettle} onClose={() => setSettling(null)}/>}
      <details><summary>{row.entries.length === 1 ? '1 entry' : `${row.entries.length} entries`}</summary><Entries row={row} busy={busy} onRemove={onRemove}/></details>
    </li>)}</ul>
    {done.length > 0 && <details><summary>Settled ({done.length})</summary>{done.map(row => <Entries key={row.key} row={row} busy={busy} onRemove={onRemove}/>)}</details>}
    <p className="muted">Not counted as spending or income. Kept in this browser only.</p>
  </section>;
}
