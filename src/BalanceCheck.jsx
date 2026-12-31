import React, { useState } from 'react';
import { today } from './transactions.js';
import { ANY_ACCOUNT, accounts } from './accounts.js';
import { expectedBalance, readBalance, spreadGap } from './balance.js';
import { parseNote } from './note-parser.js';
import { shortDate } from './dates.js';
import { peso } from './format.js';

/** Drafts for the difference. Direction and account are already known, so the note only gives names. */
function draftsForGap(text, gap, account, memory) {
  const kind = gap > 0 ? 'expense' : 'income';
  const drafts = parseNote(text, { today: today(), memory }).filter(d => d.label)
    .map(d => ({ ...d, kind, payment: account, category: memory.category(d.label, kind).category }));
  // Money lent is never guessed: it needs its own amount when other things are named too.
  const unclear = drafts.filter(d => d.amount === null).length > 1 && drafts.find(d => d.debt && d.amount === null);
  if (unclear) return { drafts: [], left: Math.abs(gap), unclear: unclear.debt.person };
  return drafts.length ? spreadGap(drafts, Math.abs(gap), gap > 0 ? memory.usual : () => null) : { drafts: [], left: Math.abs(gap) };
}

export default function BalanceCheck({ items, moves, memory, main, anchors, busy, onSave }) {
  const checked = accounts.filter(a => anchors[a]);
  const [picked, setPicked] = useState('');
  const account = picked || checked[0] || (main === ANY_ACCOUNT ? '' : main);
  const [typed, setTyped] = useState(''), [note, setNote] = useState('');
  const actual = readBalance(typed);
  const anchor = anchors[account], expect = name => expectedBalance(anchors[name], [...items, ...moves], name, main);
  const expected = anchor ? expect(account) : null;
  const gap = anchor && actual !== null ? expected - actual : null;
  const { drafts, left, unclear } = gap ? draftsForGap(note, gap, account, memory) : { drafts: [], left: 0 };
  const usable = drafts.length > 0 && drafts.every(d => d.amount) && left >= 0;

  async function save(entries) {
    if (await onSave({ account, balance: actual, entries: entries.filter(d => !d.ownMoney) })) { setTyped(''); setNote(''); }
  }

  return <section className="panel balance">
    <h2>Check against your balance</h2>
    {checked.length > 1 && <ul className="balance-list">{checked.map(a => <li key={a}><span>{a}</span><b>{peso(expect(a))}</b></li>)}<li><span>All together</span><b>{peso(checked.reduce((sum, a) => sum + expect(a), 0))}</b></li></ul>}
    <p className="muted">{anchor
      ? <>mejFlow expects <b>{peso(expected)}</b> in {account}, going by your last check ({shortDate(anchor.date, today())}).</>
      : `Nothing to paste? ${account ? `Type your ${account} balance` : 'Choose an account and type its balance'} now, then again in a few days. mejFlow works out how much you spent in between.`}</p>
    <form onSubmit={e => { e.preventDefault(); if (busy || actual === null) return; if (!gap) save([]); else if (usable) save(drafts); }}>
      <label>Account<select disabled={busy} value={account} onChange={e => { setPicked(e.target.value); setTyped(''); setNote(''); }}>{!account && <option value="">Choose an account</option>}{accounts.map(a => <option key={a}>{a}</option>)}</select></label>
      <label>Your {account} balance now<input className="balance-now" disabled={!account} inputMode="decimal" autoComplete="off" placeholder="0.00" value={typed} readOnly={busy} onChange={e => setTyped(e.target.value)}/></label>
      {typed && actual === null && <p className="notice">Enter a number like 12,345.60.</p>}
      {gap === 0 && <p className="balance-gap"><b>It matches.</b> Everything is accounted for.</p>}
      {Boolean(gap) && <>
        <p className="balance-gap" role="status"><b>{peso(Math.abs(gap))}</b> {gap > 0 ? `left ${account} and isn’t recorded yet.` : `more than expected is in ${account}.`}</p>
        <label>{gap > 0 ? 'What was it for?' : 'Where was it from?'}<input maxLength={500} placeholder={gap > 0 ? 'coffee, grab, groceries 500' : 'allowance'} value={note} readOnly={busy} onChange={e => setNote(e.target.value)}/></label>
        {drafts.length > 0 && <ul className="gap-drafts">{drafts.map((d, i) => <li key={i}><div><b>{d.label}</b><small>{d.ownMoney ? 'Own money, not counted as spending' : d.debt ? 'Utang, not counted as spending' : d.category}{d.estimated && ' · estimated'}</small></div><strong>{d.amount ? peso(d.amount) : 'No amount left'}</strong></li>)}</ul>}
        {unclear && <p className="notice">Add the amount for {unclear}, so the rest can be worked out.</p>}
        {drafts.length > 0 && left > 0 && <p className="muted">{peso(left)} will stay unexplained.</p>}
        {drafts.length > 0 && left < 0 && <p className="notice">That adds up to more than the difference. Lower an amount or remove an item.</p>}
      </>}
      {actual !== null && <div className="actions">
        <button className="primary" disabled={busy || (Boolean(gap) && !usable)}>{gap ? 'Save and match balance' : 'Save this balance'}</button>
        {Boolean(gap) && <button type="button" className="textbutton" disabled={busy} onClick={() => save([])}>Skip, just use this balance</button>}
      </div>}
    </form>
  </section>;
}
