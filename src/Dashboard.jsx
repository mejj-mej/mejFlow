import React, { useMemo } from 'react';
import { cents, summarize, today } from './transactions.js';
import { comparedToLastMonth, dailyAllowance, repeatingPayments } from './insights.js';
import { shortDate } from './dates.js';
import { money, peso } from './format.js';
import DailyChart from './DailyChart.jsx';
import WeeklyRecap from './WeeklyRecap.jsx';

function Metrics({ items, income, expense, budget, month, onBudgets }) {
  const spent = Math.round(expense * 100);
  const compared = comparedToLastMonth(items, month, today());
  const allowance = budget ? dailyAllowance({ budget, spent, month, today: today() }) : null;
  const trend = !compared ? 'All expense categories'
    : compared.change === 0 ? 'Same as last month'
      : `${peso(Math.abs(compared.change))} ${compared.change > 0 ? 'more' : 'less'} than ${compared.partial ? 'this time last month' : 'the month before'}`;
  const budgetText = !budget ? 'No budget recorded for this month'
    : spent > budget ? 'Over your budget for this month'
      : !allowance ? 'Budget minus spending'
        : allowance.daysLeft === 1 ? 'Last day of the month' : `About ${peso(allowance.perDay)} a day for ${allowance.daysLeft} days`;
  return <div className="metrics">
    <div className="metric metric-income"><span>Monthly income</span><strong>{money(income)}</strong><small>Recorded earnings</small></div>
    <div className="metric metric-spending"><span>Monthly spending</span><strong>{money(expense)}</strong><small>{trend}</small></div>
    <div className="metric metric-cashflow"><span>Net cash flow</span><strong>{money(income - expense)}</strong><small>Income minus expenses</small></div>
    <div className="metric metric-budget"><span>Remaining monthly budget</span><strong>{budget ? peso(budget - spent) : 'Not set'}</strong><small>{budgetText}</small><button className="textbutton" onClick={onBudgets}>{budget ? 'Edit budget' : 'Set a budget'}</button></div>
  </div>;
}

/** Bars always show the share of all spending, so their lengths can be compared. Budgets are in words. */
function CategoryRow({ name, total, expense, limit }) {
  const over = limit ? total - limit : 0;
  return <div className="cat">
    <div><span>{name}</span><b>{peso(total)}</b></div>
    <div className="track"><div className={over > 0 ? 'over' : ''} style={{ width: `${total / expense * 100}%` }}/></div>
    {limit > 0 && <small className={over > 0 ? 'cat-over' : ''}>{over > 0 ? `${peso(over)} over your ${peso(limit)} budget` : `${peso(limit - total)} left of ${peso(limit)}`}</small>}
  </div>;
}

export default function Dashboard({ items, visible, budgets, month, children, debts, onBudgets, onViewAll }) {
  const { income, expense, totals } = useMemo(() => summarize(visible), [visible]);
  const upcoming = useMemo(() => repeatingPayments(items, today()).slice(0, 5), [items]);
  const toCents = value => Math.round(Number(value) * 100);
  const limits = new Map(budgets.map(b => [b.category, toCents(b.amount)]));
  const budget = [...limits.values()].reduce((sum, n) => sum + n, 0);
  return <>
    {children}
    <Metrics items={items} income={income} expense={expense} budget={budget} month={month} onBudgets={onBudgets}/>
    <div className="panels">
      <section className="panel"><div className="panelhead"><h2>Daily spending</h2><span>{month}</span></div><DailyChart key={month} items={visible} month={month}/></section>
      <section className="panel"><div className="panelhead"><h2>Where it went</h2><span>{month}</span></div>
        {totals.map(x => <CategoryRow key={x.name} name={x.name} total={toCents(x.total)} expense={toCents(expense)} limit={limits.get(x.name)}/>)}
        {!totals.length && <div className="empty">No expenses recorded for this month.</div>}
      </section>
      {today().startsWith(month) && <WeeklyRecap items={items}/>}
      <section className="panel"><div className="panelhead"><h2>Recent activity</h2><button className="textbutton" onClick={onViewAll}>View all →</button></div>
        {visible.slice(0, 5).map(x => <div className="activity" key={x.id}><span className="activityicon">{x.kind === 'income' ? '↗' : '↘'}</span><div><b>{x.description}</b><small>{x.category} · {shortDate(x.transaction_date, today())}</small></div><strong className={x.kind === 'income' ? 'positive' : ''}>{x.kind === 'income' ? '+' : '−'}{peso(cents(x.amount))}</strong></div>)}
        {!visible.length && <div className="empty">Your transactions will appear here.</div>}
      </section>
      {upcoming.length > 0 && <section className="panel"><div className="panelhead"><h2>Coming up</h2><span>Payments that repeat monthly</span></div>
        {upcoming.map(x => <div className="activity" key={x.label}><div><b>{x.label}</b><small>{x.category} · around {shortDate(x.next, today())}</small></div><strong>{peso(x.amount)}</strong></div>)}
      </section>}
      {debts}
    </div>
  </>;
}
