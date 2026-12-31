import React from 'react';
import { ANY_ACCOUNT, accounts } from './accounts.js';

/** The account a note belongs to when it names none. Asked once in the note box, changed on the Accounts page. */
export default function MainAccount({ main, busy, onChange, label }) {
  return <label className="main-account"><span>{label}</span><select disabled={busy} value={main} onChange={e => onChange(e.target.value)}>
    <option value={ANY_ACCOUNT}>Not set</option>{accounts.map(a => <option key={a}>{a}</option>)}
  </select></label>;
}
