import React, { useState } from 'react';
import { dailySpending } from './insights.js';
import { shortDate } from './dates.js';
import { today } from './transactions.js';
import { peso, roundPeso } from './format.js';

/** Rounds up to 1, 2, 2.5 or 5 times a power of ten, so the scale reads cleanly. */
function niceTop(value) {
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map(step => step * power).find(step => step >= value);
}

export default function DailyChart({ items, month }) {
  const [active, setActive] = useState(null);
  const days = dailySpending(items, month), now = today();
  const highest = days.reduce((a, b) => (b.total > a.total ? b : a));
  if (!highest.total) return <div className="empty">No spending recorded for this month.</div>;
  const top = niceTop(highest.total), shown = days[active] ?? highest;

  function move(e) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setActive(old => Math.min(days.length - 1, Math.max(0, (old ?? highest.day - 1) + step)));
  }

  return <div className="daily">
    <p className="daily-readout"><strong>{peso(shown.total)}</strong><span aria-live="polite">{shortDate(shown.date, now)}{active === null ? ', your highest day' : ` · ${shown.count} ${shown.count === 1 ? 'transaction' : 'transactions'}`}</span></p>
    <div className="daily-plot">
      <div className="daily-scale" aria-hidden="true">{[top, top / 2, 0].map(value => <span key={value}>{roundPeso(value)}</span>)}</div>
      <div className="daily-bars" tabIndex={0} role="group" aria-label="Spending by day. Use the left and right arrow keys to read each day." onKeyDown={move} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}>
        {days.map((d, i) => <div key={d.day} className={`daily-slot${active === i ? ' active' : ''}${d.date === now ? ' is-today' : ''}`} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}>
          {d.total > 0 && <div className="daily-bar" style={{ height: `${d.total / top * 100}%` }}/>}
        </div>)}
      </div>
      <div className="daily-days" aria-hidden="true">{days.map(d => <span key={d.day}>{d.day === 1 || d.day % 7 === 1 ? d.day : ''}</span>)}</div>
    </div>
    <table className="sr-only"><caption>Spending by day</caption><tbody>{days.filter(d => d.total).map(d => <tr key={d.day}><th scope="row">{d.date}</th><td>{peso(d.total)}</td></tr>)}</tbody></table>
  </div>;
}
