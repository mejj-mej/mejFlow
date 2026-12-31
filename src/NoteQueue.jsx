import React, { useState } from 'react';
import { expenseCategories, incomeCategories, today } from './transactions.js';
import { parseNote } from './note-parser.js';
import { ANY_ACCOUNT } from './accounts.js';
import { isOther, sameShop } from './matching.js';
import { shortDate } from './dates.js';
import { money } from './format.js';

const SHOWN = 4;

/** A whole note describes one bank line here, even when it names several things. */
export function readExplanation(text, kind, memory) {
  const drafts = parseNote(text, { today: today(), memory });
  const label = drafts.map(d => d.label).filter(Boolean).join(', ');
  // "lent ana" on a bank line: the amount and direction come from the bank.
  const debt = drafts.length === 1 && drafts[0].debt?.person ? drafts[0].debt : null;
  return { label, category: memory.category(label, kind).category, debt };
}

function QueueRow({ item, twins, memory, busy, onExplain }) {
  const [text, setText] = useState(''), [picked, setPicked] = useState('');
  const { label, category: guess, debt } = readExplanation(text, item.kind, memory);
  const category = picked || (isOther(guess) ? item.category : guess);
  const name = `${item.description}, ${money(item.amount)}`;
  return <li><form className="queue-row" onSubmit={e => { e.preventDefault(); if (label && !busy) onExplain([item, ...twins], { label, category, debt }, text); }}>
    <div className="queue-what"><b>{item.description}</b><small>{shortDate(item.transaction_date, today())}{twins.length > 0 && ` · also fills ${twins.length} more from here`}</small></div>
    <strong className={item.kind === 'income' ? 'positive' : ''}>{item.kind === 'income' ? '+' : '−'}{money(item.amount)}</strong>
    <input aria-label={`What was ${name}?`} placeholder={item.kind === 'income' ? 'Where was this from?' : 'What was this?'} maxLength={300} value={text} readOnly={busy} onChange={e => setText(e.target.value)}/>
    {debt ? <span className="queue-utang">Goes to utang</span> : <select aria-label={`Category for ${name}`} disabled={busy} value={category} onChange={e => setPicked(e.target.value)}>{(item.kind === 'income' ? incomeCategories : expenseCategories).map(c => <option key={c}>{c}</option>)}</select>}
    <button disabled={busy || !label}>Save</button>
  </form></li>;
}

/** Bank lines the rules could not place. One answer covers every line from the same shop. */
export function NoteQueue({ queue, memory, busy, onExplain }) {
  const [all, setAll] = useState(false);
  if (!queue.length) return null;
  const firsts = queue.filter((x, i) => queue.findIndex(y => y === x || sameShop(x, y)) === i);
  const shown = all ? firsts : firsts.slice(0, SHOWN);
  return <section className="panel queue">
    <div className="panelhead"><h2>What were these?</h2><span>{queue.length} without a note</span></div>
    <ul>{shown.map(x => <QueueRow key={x.id} item={x} twins={queue.filter(y => y !== x && sameShop(x, y))} memory={memory} busy={busy} onExplain={onExplain}/>)}</ul>
    {firsts.length > shown.length && <button className="textbutton" onClick={() => setAll(true)}>Show {firsts.length - shown.length} more</button>}
  </section>;
}

/** Notes written before the bank told us the amount. */
export function WaitingNotes({ notes, busy, onRemove, onOpenBank }) {
  if (!notes.length) return null;
  return <section className="panel waiting">
    <div className="panelhead"><h2>Waiting for an amount</h2>{onOpenBank && <button className="textbutton" disabled={busy} onClick={onOpenBank}>Bring in activity →</button>}</div>
    <ul>{notes.map(n => <li key={n.id}><div><b>{n.label}</b><small>{n.payment ?? ANY_ACCOUNT} · {n.category} · {shortDate(n.date, today())}</small></div><button className="delete" disabled={busy} aria-label={`Remove note ${n.label}`} onClick={() => onRemove(n.id)}>×</button></li>)}</ul>
    <p className="muted">Kept in this browser until a line from your bank or e-wallet fits.</p>
  </section>;
}
