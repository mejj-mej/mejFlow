import React, { useEffect, useMemo, useState } from 'react';
import { expenseCategories, incomeCategories, today } from './transactions.js';
import { ANY_ACCOUNT, OTHER_BANK, accounts } from './accounts.js';
import { MAX_BANK_TEXT, parseBank } from './bank-parser.js';
import { placeLines, reviewLines, withKind } from './matching.js';
import { readExplanation } from './NoteQueue.jsx';
import { shortDate } from './dates.js';
import { peso } from './format.js';

const labels = { noted: 'Your note', linked: 'Already typed', duplicate: 'Already saved', own: 'Own money' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ReviewRow({ row, busy, memory, update }) {
  const { line } = row;
  const name = `${row.description}, ${peso(line.amount)}`;
  const editable = row.include && row.status !== 'linked';
  return <li className={`review-row${row.include ? '' : ' review-off'}`}>
    <label className="review-pick"><input type="checkbox" checked={row.include} disabled={busy} onChange={e => update({ include: e.target.checked })}/><span className="sr-only">Save {name}</span></label>
    <div className="review-what"><b>{row.description}</b><small>{row.account === ANY_ACCOUNT ? 'Which account?' : row.account} · {shortDate(line.date, today())}{line.dateGuessed && ' (no date found)'}</small></div>
    <strong className={row.kind === 'income' ? 'positive' : ''}>{row.kind === 'income' ? '+' : '−'}{peso(line.amount)}</strong>
    {editable && <div className="review-edit">
      <input aria-label={`Note for ${name}`} placeholder="Add a note (optional)" maxLength={300} value={row.note} readOnly={busy}
        onChange={e => { const note = e.target.value; const { label, category, debt } = readExplanation(note, row.kind, memory); update({ note, debt, ...(label && !category.startsWith('Other') && !row.picked ? { category } : {}) }); }}/>
      {!row.debt && <select aria-label={`Category for ${name}`} disabled={busy} value={row.category} onChange={e => update({ category: e.target.value, picked: true })}>{(row.kind === 'income' ? incomeCategories : expenseCategories).map(c => <option key={c}>{c}</option>)}</select>}
      {!line.sure && <select aria-label={`Money in or out for ${name}`} disabled={busy} value={row.kind} onChange={e => update(withKind(row, e.target.value, memory))}><option value="expense">Money out</option><option value="income">Money in</option></select>}
    </div>}
    {row.debt && row.include && <p className="review-reason"><span className="review-tag">Utang</span>Goes to your list for {row.debt.person}, not counted as {row.kind === 'income' ? 'income' : 'spending'}.</p>}
    {(row.reason || !line.sure) && <p className="review-reason">{labels[row.status] && <span className="review-tag">{labels[row.status]}</span>}{row.reason || 'Not sure if this is money in or out. Please check.'}</p>}
  </li>;
}

export default function BankImport({ initialText, items, notes, moves, memory, main, busy, onImport }) {
  const [text, setText] = useState(initialText), [problem, setProblem] = useState('');
  const [result, setResult] = useState(() => (initialText ? read(initialText) : null));

  function review(lines, chosen) { return reviewLines(placeLines(lines, chosen, main), { items, notes, moves, memory }); }
  function read(value) {
    const parsed = parseBank(value, { today: today() });
    return { ...parsed, chosen: '', unnamed: parsed.lines.some(line => !line.account), rows: review(parsed.lines, '') };
  }
  /** Another account can change what is a duplicate, so every line is looked at again. Your own edits stay. */
  function choose(chosen) {
    setResult(old => ({ ...old, chosen, rows: review(old.lines, chosen).map((row, i) => (old.rows[i].touched ? { ...row, note: old.rows[i].note, debt: old.rows[i].debt, kind: old.rows[i].kind, category: old.rows[i].category, picked: old.rows[i].picked, touched: true } : row)) }));
  }
  useEffect(() => { if (result?.unnamed && !result.chosen) choose(''); }, [main]);
  function show(value) { setText(value); setProblem(''); setResult(value.trim() ? read(value) : null); }
  async function paste() {
    try { show(await navigator.clipboard.readText()); } catch { setProblem('Your browser didn’t allow that. Tap the box and paste there instead.'); }
  }
  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (/\.(pdf|xlsx?)$/i.test(file.name)) { setProblem('Open that file, select everything, copy it, then paste it here. Only CSV and text files can be read directly.'); return; }
    if (file.size > MAX_BANK_TEXT) { setProblem('That file is too big. Try a shorter date range.'); return; }
    show(await file.text());
  }

  const rows = result?.rows ?? [];
  const chosen = useMemo(() => rows.filter(r => r.include), [rows]);
  const needsAccount = Boolean(result?.unnamed) && !result.chosen && main === ANY_ACCOUNT;
  const mixed = Boolean(result?.unnamed) && result.lines.some(line => line.account);
  const sum = kind => chosen.filter(r => r.kind === kind).reduce((total, r) => total + r.line.amount, 0);
  const update = id => patch => setResult(old => ({ ...old, rows: old.rows.map(r => (r.id === id ? { ...r, ...patch, touched: true } : r)) }));
  // Own transfers are noted for the balances even though they aren't ticked.
  const transfers = useMemo(() => rows.filter(r => r.status === 'own' && !r.include && !r.recorded), [rows]);
  async function save() { if (await onImport({ chosen, transfers })) { setText(''); setResult(null); } }

  return <section className="panel bank-import">
    <h2>Bring in your activity</h2>
    <p className="muted">Paste alerts or transaction history from any of your banks or e-wallets. The amounts, dates and shops are read for you.</p>
    <div className="bank-paste">
      <label><span className="sr-only">Bank or e-wallet alerts, or transaction history</span><textarea rows={result ? 3 : 6} maxLength={MAX_BANK_TEXT} value={text} readOnly={busy} placeholder={'Paste here, for example:\nYou made a purchase of PHP 185.00 at STARBUCKS on 12/30/2026'} onChange={e => show(e.target.value)}/></label>
      <div className="actions">
        <button type="button" disabled={busy} onClick={paste}>Paste</button>
        <label className="filebutton">Choose a CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" disabled={busy} onChange={pickFile}/></label>
        {text && <button type="button" className="textbutton" disabled={busy} onClick={() => show('')}>Clear</button>}
      </div>
    </div>
    {problem && <p className="notice" role="alert">{problem}</p>}
    <div role="status">
      {result && !rows.length && !result.ignored.length && <p className="notice">No transactions found in that text. Include the date, the shop and the amount for each one.</p>}
      {result?.unread > 0 && <p className="notice">{plural(result.unread, 'line')} had an amount but couldn’t be read. Add {result.unread === 1 ? 'it' : 'them'} by hand if needed.</p>}
      {result?.ignored.length > 0 && <p className="notice">Left out: {[...new Set(result.ignored)].join(' ')}</p>}
    </div>
    {rows.length > 0 && <>
      <div className="bank-account">
        <label>{mixed ? 'Lines that don’t name an account are from' : 'From'}<select disabled={busy} value={result.chosen} onChange={e => choose(e.target.value)}><option value="">{needsAccount ? 'Choose an account' : result.unnamed ? `${main} (your main account)` : `${[...new Set(rows.map(r => r.account))].join(', ')} (detected)`}</option>{accounts.map(a => <option key={a}>{a}</option>)}</select></label>
        {result.unnamed && !result.chosen && <p className="notice">{needsAccount ? 'Some lines don’t say which account they’re from. Choose it before saving.' : `Some lines don’t say which account they’re from, so ${main} was used. Change it here if that’s wrong.`}</p>}
      </div>
      <ul className="review">{rows.map(row => <ReviewRow key={row.id} row={row} busy={busy} memory={memory} update={update(row.id)}/>)}</ul>
      <div className="review-save">
        <p><b>{chosen.length} of {rows.length}</b> selected{sum('expense') > 0 && <> · {peso(sum('expense'))} out</>}{sum('income') > 0 && <> · {peso(sum('income'))} in</>}{transfers.length > 0 && <> · {plural(transfers.length, 'transfer')} noted, not counted</>}</p>
        <button className="primary" disabled={busy || needsAccount || !(chosen.length + transfers.length)} onClick={save}>{busy ? 'Saving…' : chosen.length || !transfers.length ? `Save ${plural(chosen.length, 'transaction')}` : `Note ${plural(transfers.length, 'transfer')}`}</button>
      </div>
    </>}
    <details>
      <summary>Where do I copy this from?</summary>
      <ul>
        <li><b>Alerts:</b> copy one or more text messages or emails from your bank or e-wallet. You can mix accounts.</li>
        <li><b>Online banking or app:</b> open your account’s transactions, select the rows and copy.</li>
        <li><b>Statement PDF:</b> open it, select all, copy.</li>
      </ul>
      <p>Recognised by name: {accounts.filter(a => a !== OTHER_BANK).join(', ')}. For any other bank, paste it the same way and choose “{OTHER_BANK}”.</p>
      <p>It’s read in your browser. Card, account and reference numbers are removed, and one-time PINs are skipped. Never paste your password or MPIN.</p>
    </details>
  </section>;
}
