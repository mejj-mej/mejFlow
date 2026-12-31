import React, { useMemo } from 'react';
import { today } from './transactions.js';
import { affordPlan } from './afford.js';
import { parseNote } from './note-parser.js';
import { daysBetween, shortDate } from './dates.js';
import { peso } from './format.js';

const answers = { fits: 'Yes, it fits.', tight: 'You can, but it’s tight.', no: 'Not right now.', unknown: 'I can’t tell yet.' };
const OLD_CHECK = 14;

/** One plain sentence with the reason that matters most. */
function reason(plan) {
  const { verdict, left, perDay, usual, budgetLeft, category, until, payday } = plan;
  const by = payday ? 'your next payday' : shortDate(until, today());
  if (verdict === 'unknown') return 'Check your balance on the Accounts page, or set a budget, so there is something to compare with.';
  if (verdict === 'no') return `You would be ${peso(-left)} short by ${by}.`;
  if (budgetLeft !== null && budgetLeft < 0) return `It puts you ${peso(-budgetLeft)} over your ${category} budget this month.`;
  if (left === null) return `You would still have ${peso(budgetLeft)} of your ${category} budget. Check a balance to compare it with your money too.`;
  if (usual !== null) return `It leaves ${peso(perDay)} a day until ${by}. You usually spend about ${peso(usual)}.`;
  return `It leaves ${peso(perDay)} a day until ${by}.`;
}

/** Answers "can I afford shoes 1500?" from recorded money only. Nothing here is saved. */
export default function AffordAnswer({ question, items, memory, moves, main, anchors, people, budgets, busy, onBought, onOpenAccounts }) {
  const drafts = useMemo(() => parseNote(question, { today: today(), memory }).filter(d => !d.debt), [question, memory]);
  const priced = drafts.map(d => ({ ...d, price: d.amount ?? memory.usual(d.label) }));
  const amount = priced.reduce((sum, d) => sum + (d.price ?? 0), 0);
  const ready = priced.length > 0 && priced.every(d => d.price);
  const category = priced[0]?.kind === 'expense' ? priced[0].category : 'Other';
  const plan = useMemo(() => (ready ? affordPlan({ amount, category, items, moves, anchors, people, budgets, main, today: today() }) : null), [ready, amount, category, items, moves, main, anchors, people, budgets]);
  if (!plan) return <p className="afford-ask" role="status">{priced.length ? 'How much is it? Add the price, like “shoes 1500”.' : 'What do you want to buy? Try “shoes 1500”.'}</p>;

  const old = plan.checkedOn && daysBetween(plan.checkedOn, today()) > OLD_CHECK;
  const lines = plan.balance === null ? [] : [
    ['In your accounts', plan.balance],
    ...plan.bills.map(bill => [`${bill.label}, around ${shortDate(bill.next, today())}`, -bill.amount]),
    ...(plan.owed ? [['What you owe people', -plan.owed]] : []),
    [priced.map(d => d.label || 'This').join(', '), -amount],
  ];
  return <div className={`afford afford-${plan.verdict}`}>
    <div role="status"><p className="afford-answer">{answers[plan.verdict]}</p><p>{reason(plan)}</p></div>
    {lines.length > 0 && <dl>
      {lines.map(([name, value], i) => <div key={i}><dt>{name}</dt><dd>{value < 0 ? '−' : ''}{peso(Math.abs(value))}</dd></div>)}
      <div className="afford-left"><dt>Left until {plan.payday ? `payday, ${shortDate(plan.payday, today())}` : shortDate(plan.until, today())}</dt><dd>{plan.left < 0 ? '−' : ''}{peso(Math.abs(plan.left))}</dd></div>
    </dl>}
    {old && <p className="afford-old">Your last balance check was {shortDate(plan.checkedOn, today())}. A newer one makes this more accurate.</p>}
    <div className="actions">
      <button type="button" disabled={busy} onClick={() => onBought(priced.map(d => `${d.label} ${d.price / 100}`).join(', '))}>I bought it</button>
      {(plan.balance === null || old) && <button type="button" className="textbutton" disabled={busy} onClick={onOpenAccounts}>Check my balance →</button>}
    </div>
  </div>;
}
