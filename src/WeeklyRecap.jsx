import React, { useMemo } from 'react';
import { today } from './transactions.js';
import { weeklyRecap } from './insights.js';
import { shortDate } from './dates.js';
import { peso } from './format.js';

const times = n => (n === 2 ? 'twice' : `${n} times`);
const on = date => shortDate(date, today()).replace(/^(?:Today|Yesterday)$/, word => word.toLowerCase());

/** Facts worth reading, most useful first. Each one is left out when there is nothing to say. */
function sentences({ total, count, top, often, biggest, riser, quietDays }) {
  return [
    top && (top.category === 'Other' ? <><b>{peso(top.total)}</b> of it has no category yet.</> : top.total === total ? <>All of it was <b>{top.category}</b>.</> : <>{top.total * 2 > total ? 'Most of it' : 'The biggest part'} was <b>{top.category}</b>, {peso(top.total)}.</>),
    often && <>You paid for <b>{often.name}</b> {times(often.count)}, {peso(often.total)} in total.</>,
    biggest && count > 1 && <>Your biggest one was <b>{biggest.name}</b>, {peso(biggest.amount)} ({on(biggest.date)}).</>,
    riser && <><b>{riser.category}</b> went up the most, by {peso(riser.by)}.</>,
    quietDays > 0 && <>You spent nothing on <b>{quietDays} {quietDays === 1 ? 'day' : 'days'}</b>.</>,
  ].filter(Boolean);
}

export default function WeeklyRecap({ items }) {
  const recap = useMemo(() => weeklyRecap(items, today()), [items]);
  if (!recap) return null;
  const { total, change, from } = recap;
  return <section className="panel recap">
    <div className="panelhead"><h2>Your last 7 days</h2><span>Since {shortDate(from, today())}</span></div>
    <p className="recap-total"><strong>{peso(total)}</strong>{change !== null && <span>{change === total ? 'Nothing recorded the week before' : change === 0 ? 'Same as the week before' : `${peso(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than the week before`}</span>}</p>
    <ul>{sentences(recap).map((sentence, i) => <li key={i}>{sentence}</li>)}</ul>
  </section>;
}
