import React, { useMemo, useRef, useState } from 'react';
import { expenseCategories, incomeCategories, paymentChoices, today } from './transactions.js';
import { ANY_ACCOUNT, accounts } from './accounts.js';
import { looksLikeBankText, parseNote } from './note-parser.js';
import { findLineForNote } from './matching.js';
import { frequentNotes } from './memory.js';
import { readBalance } from './balance.js';
import { addDays, shortDate } from './dates.js';
import { normalize } from './category-words.js';
import { peso } from './format.js';
import { NOT_MOVED, debtTitle, findLineForDebt, personKey } from './debts.js';
import { readQuestion } from './afford.js';
import AffordAnswer from './AffordAnswer.jsx';
import MainAccount from './MainAccount.jsx';
import Icon from './Icon.jsx';

const activityOf = payment => (payment === ANY_ACCOUNT ? 'bank or e-wallet' : payment);

/** Decides what happens to each part of the note: save, link, wait, ask, utang or leave out. */
function resolveDrafts(text, changes, { items, memory, people, main }) {
  const taken = new Set();
  return parseNote(text, { today: today(), memory, people, main }).map((parsed, index) => {
    const key = `${normalize(parsed.label)}:${index}`;
    const { typed = '', ...changed } = changes[key] ?? {};
    const draft = { ...parsed, ...changed, key, typed };
    if (draft.amount === null && typed) draft.amount = readBalance(typed) || null;
    if (!draft.label) return { ...draft, plan: 'unnamed' };
    if (draft.debt) {
      const net = people.find(p => p.key === personKey(draft.debt.person))?.net ?? 0;
      // "Ana paid me back" with no amount means all of it.
      const amount = draft.amount ?? (draft.debt.settles ? Math.abs(net) : null);
      const named = { ...draft, amount, label: debtTitle({ ...draft.debt, payment: draft.payment }) };
      if (!amount) return { ...named, plan: 'ask' };
      const line = findLineForDebt(named, items, taken);
      if (line) taken.add(line.id);
      return { ...named, plan: 'debt', line, after: net + (draft.kind === 'expense' ? amount : -amount) };
    }
    if (draft.ownMoney) return { ...draft, plan: 'own' };
    const usual = memory.usual(draft.label);
    const readable = draft.payment === ANY_ACCOUNT || accounts.includes(draft.payment);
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

function debtAfter(person, net) {
  return net === 0 ? `You and ${person} are settled after this.` : net > 0 ? `${person} will owe you ${peso(net)}.` : `You will owe ${person} ${peso(-net)}.`;
}

function DraftRow({ draft, main, change, busy }) {
  const categories = draft.kind === 'income' ? incomeCategories : expenseCategories;
  const name = draft.label || 'this item';
  const sign = draft.payment === NOT_MOVED ? '' : draft.kind === 'income' ? '+' : '−';
  const needsAmount = draft.plan === 'ask' || draft.plan === 'wait';
  return <li className={`draft draft-${draft.plan}`}>
    <div className="draft-main">
      <b>{draft.label || (draft.debt ? 'Who was it?' : 'What was it for?')}</b>
      {needsAmount
        ? <label className="draft-amount"><span aria-hidden="true">₱</span><input inputMode="decimal" aria-label={`Amount for ${name}`} placeholder={draft.plan === 'wait' ? draft.payment === ANY_ACCOUNT ? 'from bank' : `from ${draft.payment}` : 'amount'} value={draft.typed} readOnly={busy} onChange={e => change({ typed: e.target.value })}/></label>
        : <strong className={sign === '+' ? 'positive' : ''}>{sign}{peso(draft.plan === 'link' ? Number(draft.line.amount) * 100 : draft.amount)}</strong>}
    </div>
    {draft.plan !== 'own' && draft.plan !== 'unnamed' && <div className="draft-chips">
      {!draft.debt && <select aria-label={`Category for ${name}`} disabled={busy} value={draft.category} onChange={e => change({ category: e.target.value })}>
        {!categories.includes(draft.category) && <option>{draft.category}</option>}{categories.map(c => <option key={c}>{c}</option>)}
      </select>}
      {draft.plan !== 'link' && !draft.line && <>
        <select aria-label={`Paid with, for ${name}`} disabled={busy} value={draft.payment} onChange={e => change({ payment: e.target.value })}>{[...new Set([draft.payment, ...paymentChoices(main), ...(draft.debt ? [NOT_MOVED] : [])])].map(p => <option key={p}>{p}</option>)}</select>
        <input type="date" aria-label={`Date for ${name}`} disabled={busy} value={draft.date} onChange={e => e.target.value && change({ date: e.target.value })}/>
      </>}
    </div>}
    <p className="draft-note">
      {draft.plan === 'link' && <>Fits {draft.line.description}, {shortDate(draft.line.transaction_date, today())}. Your note will be added to it. <button type="button" className="textbutton" disabled={busy} onClick={() => change({ apart: true })}>It’s something else</button></>}
      {draft.plan === 'wait' && <>No amount needed. It waits here until you bring in your {activityOf(draft.payment)} activity. {draft.usual && <button type="button" className="textbutton" disabled={busy} onClick={() => change({ amount: draft.usual })}>Use the usual {peso(draft.usual)}</button>}</>}
      {draft.plan === 'debt' && <>Goes to your utang list, not your spending. {debtAfter(draft.debt.person, draft.after)}{draft.line && ` Found in your ${activityOf(draft.payment)} activity (${shortDate(draft.line.transaction_date, today())}), which will stop counting as ${draft.kind === 'income' ? 'income' : 'spending'}.`}</>}
      {draft.plan === 'ask' && draft.debt && <>How much was it?</>}
      {draft.plan === 'ask' && !draft.debt && <>There are no messages to read for {draft.payment}, so this one needs an amount.</>}
      {draft.plan === 'own' && <>This looks like your own money moving, so it won’t count as spending. <button type="button" className="textbutton" disabled={busy} onClick={() => change({ ownMoney: false })}>Count it anyway</button></>}
      {draft.plan === 'unnamed' && <>{draft.debt ? 'Add a name, like “lent Ana 500”.' : 'Add a word or two, like “coffee”.'}</>}
      {draft.estimated && <>Usual price from your history. Type an amount in the note to change it.</>}
    </p>
  </li>;
}

export default function QuickNote({ items, memory, moves, main, anchors, people, budgets, busy, onSave, onMain, onBankText }) {
  const [text, setText] = useState(''), [changes, setChanges] = useState({});
  const box = useRef(null);
  const question = readQuestion(text);
  const drafts = useMemo(() => (question === null ? resolveDrafts(text, changes, { items, memory, people, main }) : []), [text, question, changes, items, memory, people, main]);
  const often = useMemo(() => frequentNotes(items, { since: addDays(today(), -60) }), [items]);
  const fromBank = looksLikeBankText(text);
  const askMain = main === ANY_ACCOUNT && drafts.some(d => d.payment === ANY_ACCOUNT && ['save', 'wait', 'debt'].includes(d.plan));
  const count = plan => drafts.filter(d => d.plan === plan).length;
  const saving = count('save') + count('link') + count('debt'), waiting = count('wait');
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
      debts: drafts.filter(d => d.plan === 'debt'),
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
        {question === null && <button className="primary" disabled={busy || !ready}>{action}</button>}
      </div>
      <p className="muted" id="quicknote-help">Write it how you’d say it. Leave out the amount if you paid from a bank or e-wallet, like “lunch gcash”. Lent or borrowed? Try “lent Ana 500”.</p>
      {fromBank
        ? <div className="quicknote-bank"><p>This looks like a message from your bank or e-wallet.</p><button type="button" onClick={() => onBankText(text)}><Icon name="Accounts"/> Read it as account activity</button></div>
        : question !== null ? <AffordAnswer question={question} items={items} memory={memory} moves={moves} main={main} anchors={anchors} people={people} budgets={budgets} busy={busy} onOpenAccounts={() => onBankText('')} onBought={note => { setText(note); setChanges({}); box.current?.focus(); }}/>
        : drafts.length > 0 && <ul className="drafts" aria-live="polite">{drafts.map(d => <DraftRow key={d.key} draft={d} main={main} busy={busy} change={change(d.key)}/>)}</ul>}
      {askMain && <MainAccount main={main} busy={busy} onChange={onMain} label="Which account do you usually pay from? Pick once and notes will use it."/>}
    </form>
    {!text && <div className="often" role="group" aria-label="Shortcuts">
      <button type="button" disabled={busy} onClick={() => { setText('Can I afford '); box.current?.focus(); }}>Can I afford…?</button>
      {often.map(x => <button type="button" key={x.label} disabled={busy} onClick={() => { setText(`${x.label} ${x.amount / 100}`); box.current?.focus(); }}>{x.label} <span>{peso(x.amount)}</span></button>)}
    </div>}
  </section>;
}
