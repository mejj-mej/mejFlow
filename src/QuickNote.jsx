import React, { useMemo, useRef, useState } from 'react';
import { expenseCategories, incomeCategories, paymentMethods, today } from './transactions.js';
import { accounts } from './accounts.js';
import { looksLikeBankText, parseNote } from './note-parser.js';
import { findLineForNote } from './matching.js';
import { frequentNotes } from './memory.js';
import { readBalance } from './balance.js';
import { addDays, shortDate } from './dates.js';
import { normalize } from './category-words.js';
import { peso } from './format.js';
import Icon from './Icon.jsx';

/** Decides what happens to each part of the note: save, link, wait, ask or leave out. */
function resolveDrafts(text, changes, { items, memory }) {
  const taken = new Set();
  return parseNote(text, { today: today(), memory }).map((parsed, index) => {
    const key = `${normalize(parsed.label)}:${index}`;
    const { typed = '', ...changed } = changes[key] ?? {};
    const draft = { ...parsed, ...changed, key, typed };
    if (draft.amount === null && typed) draft.amount = readBalance(typed) || null;
    if (!draft.label) return { ...draft, plan: 'unnamed' };
    if (draft.ownMoney) return { ...draft, plan: 'own' };
    const usual = memory.usual(draft.label);
    const readable = accounts.includes(draft.payment);
    const line = readable && !draft.apart ? findLineForNote(draft, items, memory, taken) : null;
    if (!line) {
      if (draft.amount !== null) return { ...draft, plan: 'save' };
      if (readable) return { ...draft, plan: 'wait', usual };
      return usual ? { ...draft, amount: usual, plan: 'save', estimated: true } : { ...draft, plan: 'ask' };
    }
    taken.add(line.id);
    return { ...draft, plan: 'link', line, category: changed.category ?? (parsed.from === 'none' ? line.category : draft.category) };
  });
}

function DraftRow({ draft, change, busy }) {
  const categories = draft.kind === 'income' ? incomeCategories : expenseCategories;
  const name = draft.label || 'this item';
  const needsAmount = draft.plan === 'ask' || draft.plan === 'wait';
  return <li className={`draft draft-${draft.plan}`}>
    <div className="draft-main">
      <b>{draft.label || 'What was it for?'}</b>
      {needsAmount
        ? <label className="draft-amount"><span aria-hidden="true">₱</span><input inputMode="decimal" aria-label={`Amount for ${name}`} placeholder={draft.plan === 'wait' ? `from ${draft.payment}` : 'amount'} value={draft.typed} readOnly={busy} onChange={e => change({ typed: e.target.value })}/></label>
        : <strong className={draft.kind === 'income' ? 'positive' : ''}>{draft.kind === 'income' ? '+' : '−'}{peso(draft.plan === 'link' ? Number(draft.line.amount) * 100 : draft.amount)}</strong>}
    </div>
    {draft.plan !== 'own' && draft.plan !== 'unnamed' && <div className="draft-chips">
      <select aria-label={`Category for ${name}`} disabled={busy} value={draft.category} onChange={e => change({ category: e.target.value })}>
        {!categories.includes(draft.category) && <option>{draft.category}</option>}{categories.map(c => <option key={c}>{c}</option>)}
      </select>
      {draft.plan !== 'link' && <>
        <select aria-label={`Paid with, for ${name}`} disabled={busy} value={draft.payment} onChange={e => change({ payment: e.target.value })}>{paymentMethods.map(p => <option key={p}>{p}</option>)}</select>
        <input type="date" aria-label={`Date for ${name}`} disabled={busy} value={draft.date} onChange={e => e.target.value && change({ date: e.target.value })}/>
      </>}
    </div>}
    <p className="draft-note">
      {draft.plan === 'link' && <>Fits {draft.line.description}, {shortDate(draft.line.transaction_date, today())}. Your note will be added to it. <button type="button" className="textbutton" disabled={busy} onClick={() => change({ apart: true })}>It’s something else</button></>}
      {draft.plan === 'wait' && <>No amount needed. It waits here until you bring in your {draft.payment} activity. {draft.usual && <button type="button" className="textbutton" disabled={busy} onClick={() => change({ amount: draft.usual })}>Use the usual {peso(draft.usual)}</button>}</>}
      {draft.plan === 'ask' && <>There are no messages to read for {draft.payment}, so this one needs an amount.</>}
      {draft.plan === 'own' && <>This looks like your own money moving, so it won’t count as spending. <button type="button" className="textbutton" disabled={busy} onClick={() => change({ ownMoney: false })}>Count it anyway</button></>}
      {draft.plan === 'unnamed' && <>Add a word or two, like “coffee”.</>}
      {draft.estimated && <>Usual price from your history. Type an amount in the note to change it.</>}
    </p>
  </li>;
}

export default function QuickNote({ items, memory, busy, onSave, onBankText }) {
  const [text, setText] = useState(''), [changes, setChanges] = useState({});
  const box = useRef(null);
  const drafts = useMemo(() => resolveDrafts(text, changes, { items, memory }), [text, changes, items, memory]);
  const often = useMemo(() => frequentNotes(items, { since: addDays(today(), -60) }), [items]);
  const fromBank = looksLikeBankText(text);
  const count = plan => drafts.filter(d => d.plan === plan).length;
  const saving = count('save') + count('link'), waiting = count('wait');
  const blocked = count('ask') + count('unnamed') > 0;
  const ready = !fromBank && !blocked && saving + waiting > 0;
  const action = saving ? (saving + waiting > 1 ? `Save all ${saving + waiting}` : 'Save') : waiting ? (waiting > 1 ? `Keep ${waiting} notes` : 'Keep note') : 'Save';

  async function submit(e) {
    e?.preventDefault();
    if (!ready || busy) return;
    const saved = await onSave({
      entries: drafts.filter(d => d.plan === 'save'),
      links: drafts.filter(d => d.plan === 'link').map(d => ({ item: d.line, draft: d })),
      waiting: drafts.filter(d => d.plan === 'wait'),
    });
    if (saved) { setText(''); setChanges({}); box.current?.focus(); }
  }
  const change = key => patch => setChanges(old => ({ ...old, [key]: { ...old[key], ...patch } }));

  return <section className="panel quicknote" aria-labelledby="quicknote-title">
    <h2 id="quicknote-title">What did you spend on?</h2>
    <form onSubmit={submit}>
      <div className="quicknote-bar">
        <textarea ref={box} rows={1} maxLength={2000} value={text} readOnly={busy} aria-labelledby="quicknote-title" aria-describedby="quicknote-help" placeholder="coffee, grab home 89 kahapon"
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}/>
        <button className="primary" disabled={busy || !ready}>{action}</button>
      </div>
      <p className="muted" id="quicknote-help">Write it how you’d say it. Leave out the amount if you paid from a bank or e-wallet, like “lunch gcash”.</p>
      {fromBank
        ? <div className="quicknote-bank"><p>This looks like a message from your bank or e-wallet.</p><button type="button" onClick={() => onBankText(text)}><Icon name="Accounts"/> Read it as account activity</button></div>
        : drafts.length > 0 && <ul className="drafts" aria-live="polite">{drafts.map(d => <DraftRow key={d.key} draft={d} busy={busy} change={change(d.key)}/>)}</ul>}
    </form>
    {!text && often.length > 0 && <div className="often" role="group" aria-label="Things you log often">
      {often.map(x => <button type="button" key={x.label} disabled={busy} onClick={() => { setText(`${x.label} ${x.amount / 100}`); box.current?.focus(); }}>{x.label} <span>{peso(x.amount)}</span></button>)}
    </div>}
  </section>;
}
