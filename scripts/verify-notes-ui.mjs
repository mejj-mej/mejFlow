// Browser check for quick notes, bank import, balance check and budgets.
// Same isolation as the other verifiers: headless Edge, a fake Supabase, and no outside requests.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const output = resolve('../.ui-verification');
const profile = `${output}/edge-profile-${Date.now()}-notes`;
await mkdir(output, { recursive: true });
const browserPath = process.env.FINFLOW_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const proc = spawn(browserPath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const pause = ms => new Promise(done => setTimeout(done, ms));
const js = JSON.stringify;
let ws, closing = false;

try {
  let port;
  for (let i = 0; i < 60 && !port; i++) {
    try { port = Number((await readFile(`${profile}/DevToolsActivePort`, 'utf8')).split('\n')[0]); } catch { await pause(100); }
  }
  if (!port) throw new Error('Headless browser did not provide a DevTools port.');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  let id = 0;
  const pending = new Map(), listeners = new Map(), errors = [], checks = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) { listeners.get(m.method)?.(m.params); return; }
    const p = pending.get(m.id);
    pending.delete(m.id);
    clearTimeout(p?.timer);
    if (m.error) p?.fail(new Error(m.error.message)); else p?.done(m.result);
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    const request = ++id;
    pending.set(request, { done, fail, timer: setTimeout(() => fail(new Error(`Timed out: ${method}`)), 15000) });
    ws.send(js({ id: request, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  listeners.set('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  listeners.set('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')); });
  const fixture = await readFile(new URL('./fixtures/supabase-ui.js', import.meta.url), 'utf8');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*src/supabase.js*' }, { urlPattern: 'https://*' }] });
  listeners.set('Fetch.requestPaused', async p => {
    try {
      if (p.request.url.includes('/src/supabase.js')) await send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/javascript' }], body: Buffer.from(fixture).toString('base64') });
      else { errors.push(`Unexpected external request: ${new URL(p.request.url).hostname}`); await send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }); }
    } catch (e) { if (!closing) errors.push(e.message); }
  });

  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async function until(expression) {
    for (let i = 0; i < 80; i++) { if (await evaluate(`!!(${expression})`)) return; await pause(60); }
    throw new Error(`UI wait failed: ${expression}\n${await evaluate('document.querySelector("main")?.innerText.slice(0,1500)')}`);
  }
  const settled = () => until(`!document.querySelector('.syncing')`);
  async function click(text, scope = 'body') {
    await evaluate(`(()=>{const b=[...document.querySelectorAll(${js(`${scope} button`)})].find(b=>b.textContent.trim()===${js(text)});if(!b)throw Error('No button: '+${js(text)});if(b.disabled)throw Error('Disabled: '+${js(text)});b.click()})()`);
    await pause(90);
  }
  async function fill(selector, value) {
    await until(`document.querySelector(${js(selector)})`); // some pages download when first opened
    await evaluate(`(()=>{const e=document.querySelector(${js(selector)});if(!e)throw Error('No field: '+${js(selector)});const p={TEXTAREA:HTMLTextAreaElement,SELECT:HTMLSelectElement}[e.tagName]||HTMLInputElement;Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,${js(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`);
    await pause(70);
  }
  const nav = async name => { await evaluate(`document.querySelector('nav button[aria-label="${name}"]').click()`); await pause(120); };
  const text = selector => evaluate(`document.querySelector(${js(selector)})?.innerText||''`);
  const rows = () => evaluate('__finflowTest.tables.transactions');
  const latest = async n => (await rows()).slice(-n);
  const viewport = width => send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  async function shot(name) {
    const height = await evaluate('Math.min(4000,document.documentElement.scrollHeight)');
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: await evaluate('innerWidth'), height, scale: 1 } });
    await writeFile(`${output}/${name}.png`, Buffer.from(data, 'base64'));
  }
  async function fits(name) {
    for (const width of [320, 375, 430, 768, 1024, 1440]) {
      await viewport(width);
      const r = await evaluate(`({scroll:document.documentElement.scrollWidth,over:[...document.querySelectorAll('main *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.sr-only')).slice(0,5).map(e=>e.tagName+'.'+e.className)})`);
      assert.ok(r.scroll <= width + 1 && !r.over.length, `${name}@${width}: ${js(r)}`);
    }
    await viewport(1440);
  }
  async function check(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`); }
  const box = '.quicknote textarea';
  const usDate = () => evaluate(`(()=>{const d=new Date();return [d.getMonth()+1,d.getDate(),d.getFullYear()].map(n=>String(n).padStart(2,'0')).join('/')})()`);

  await viewport(1440);
  await send('Page.navigate', { url: 'http://127.0.0.1:5178/' });
  await until(`document.querySelector('.metrics') && !document.querySelector('.pagecontent').hidden`);

  await check('a two-item note previews, saves in one request and can be undone', async () => {
    const before = await rows();
    await fill(box, 'oh i spent 150 on coffee, grab home 89 cash');
    assert.equal(await evaluate(`document.querySelectorAll('.draft').length`), 2);
    await fits('Note preview');
    await shot('note-preview-1440');
    await click('Save all 2');
    await until(`document.querySelector('.notice')?.textContent.includes('2 transactions saved')`);
    await settled();
    assert.deepEqual((await latest(2)).map(x => [x.description, x.amount, x.category, x.payment_method]), [['Coffee', '150.00', 'Food & Dining', null], ['Grab home', '89.00', 'Transportation', 'Cash']]);
    assert.equal(await evaluate(`document.querySelector(${js(box)}).value`), '');
    assert.equal(await evaluate(`__finflowTest.calls.filter(c=>c.table==='transactions'&&c.operation==='insert').length`), 1);
    await click('Undo');
    await settled();
    assert.equal((await rows()).length, before.length);
  });
  await check('no bank is assumed until a main account is picked', async () => {
    await nav('Accounts');
    await until(`document.querySelector('.main-account select')`); // this page downloads when first opened
    assert.equal(await evaluate(`document.querySelector('.main-account select').value`), 'Any account');
    assert.equal(await evaluate(`document.querySelector('.balance-now').disabled`), true);
    await fill('.bank-paste textarea', `${await usDate()} POS JOLLIBEE 150.00 9,850.00`);
    assert.ok((await text('.bank-account')).includes('Choose it before saving'));
    assert.equal(await evaluate(`document.querySelector('.review-save .primary').disabled`), true);
    await fits('Accounts without a main account');
    await shot('accounts-new-1440');
    await viewport(375); await shot('accounts-new-375'); await viewport(1440);
    await fill('.bank-account select', 'RCBC');
    assert.equal(await evaluate(`document.querySelector('.review-save .primary').disabled`), false);
    assert.ok((await text('.review')).includes('RCBC'));
    await nav('Dashboard');
    await fill(box, 'taho 35, milk tea');
    assert.ok((await text('.draft-wait')).includes('your bank or e-wallet activity'));
    await fits('Main account question');
    await shot('main-account-1440');
    await viewport(375); await shot('main-account-375'); await viewport(1440);
    await fill('.main-account select', 'Landbank');
    await until(`document.querySelector('.notice')?.textContent.includes('Landbank is now your main account')`);
    await settled();
    assert.equal(await evaluate(`!!document.querySelector('.main-account')`), false);
    assert.equal(await evaluate(`document.querySelector(${js(box)}).value`), 'taho 35, milk tea');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.draft-chips select[aria-label^="Paid with"]')].map(e=>e.value)`), ['Landbank', 'Landbank']);
    await fill(box, '');
  });
  await check('Enter saves once and a failed save keeps the note', async () => {
    const before = (await rows()).length;
    await fill(box, 'taho 35');
    await evaluate(`__finflowTest.failNext('transactions','insert')`);
    const enter = () => evaluate(`(()=>{const e=document.querySelector(${js(box)});for(let i=0;i<3;i++)e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))})()`);
    await enter();
    await until(`document.querySelector('.notice')?.textContent.includes('Could not save')`);
    await settled();
    assert.equal(await evaluate(`document.querySelector(${js(box)}).value`), 'taho 35');
    assert.equal((await rows()).length, before);
    await enter();
    await until(`document.querySelector('.notice')?.textContent.includes('1 transaction saved')`);
    await settled();
    assert.equal((await rows()).length, before + 1);
  });
  await check('a correction in the preview is what gets saved', async () => {
    await fill(box, 'thingamajig 60');
    await fill('.draft-chips select', 'Shopping');
    await click('Save', '.quicknote');
    await settled();
    assert.equal((await latest(1))[0].category, 'Shopping');
  });
  await check('a cash note with no price asks, and own transfers are left out', async () => {
    await fill(box, 'fishpond cash');
    assert.equal(await evaluate(`document.querySelector('.quicknote-bar .primary').disabled`), true);
    await fill('.draft-amount input', '45');
    assert.equal(await evaluate(`document.querySelector('.quicknote-bar .primary').disabled`), false);
    await fill(box, 'gcash cash in 500');
    assert.equal(await evaluate(`!!document.querySelector('.draft-own')`), true);
    assert.equal(await evaluate(`document.querySelector('.quicknote-bar .primary').disabled`), true);
  });
  await check('a note without an amount waits, survives a reload and takes its amount from Landbank', async () => {
    await fill(box, 'milk tea');
    await click('Keep note');
    await until(`document.querySelector('.waiting')?.textContent.includes('Milk tea')`);
    await settled();
    // The fake database lives in the page, so only the browser-stored note is expected back.
    await send('Page.reload');
    await until(`document.querySelector('.waiting')?.textContent.includes('Milk tea')`);
    await click('Bring in activity →');
    const now = await evaluate(`(()=>{const d=new Date();return [d.getMonth()+1,d.getDate(),d.getFullYear()].map(n=>String(n).padStart(2,'0')).join('/')})()`);
    await fill('.bank-paste textarea', `${now} POS GONG CHA BGC 185.00 9,815.00\n${now} POS XYZ TRADING 001 640.00 9,175.00\n${now} POS XYZ TRADING 002 120.00 9,055.00\n${now} GCASH CASH IN 500.00 8,555.00\n${now} PAYROLL ACME CORP 25,000.00 33,555.00`);
    assert.equal(await evaluate(`document.querySelectorAll('.review-row').length`), 5);
    assert.ok((await text('.review')).includes('From your note “Milk tea”'));
    assert.equal(await evaluate(`document.querySelectorAll('.review-off').length`), 1);
    await fits('Bank review');
    await shot('bank-review-1440');
    await viewport(375); await shot('bank-review-375'); await viewport(1440);
    await click('Save 4 transactions');
    await until(`document.querySelector('.notice')?.textContent.includes('4 transactions added')`);
    await settled();
    const saved = await latest(4);
    assert.deepEqual(saved.map(x => [x.description, x.amount, x.kind, x.category, x.source]), [['Milk tea', '185.00', 'expense', 'Food & Dining', 'import'], ['XYZ Trading', '640.00', 'expense', 'Other', 'import'], ['XYZ Trading', '120.00', 'expense', 'Other', 'import'], ['Payroll Acme Corp', '25000.00', 'income', 'Salary', 'import']]);
    assert.equal(await evaluate(`!!document.querySelector('.waiting')`), false);
    await fill('.bank-paste textarea', `${now} POS GONG CHA BGC 185.00 9,815.00\n${now} POS XYZ TRADING 001 640.00 9,175.00`);
    assert.equal(await evaluate(`document.querySelectorAll('.review-off').length`), 2);
  });
  await check('typing something Landbank already brought in links to it instead of adding it again', async () => {
    await nav('Dashboard');
    await fill(box, 'gift 640');
    assert.ok((await text('.draft-link')).includes('Fits XYZ Trading'));
    await click('It’s something else');
    assert.equal(await evaluate(`!!document.querySelector('.draft-save')`), true);
    await fill(box, '');
  });
  await check('one answer explains every line from the same shop', async () => {
    await nav('Dashboard');
    assert.ok((await text('.queue')).includes('also fills 1 more'));
    await fits('Dashboard with questions');
    await shot('dashboard-notes-1440');
    await viewport(375); await shot('dashboard-notes-375'); await viewport(1440);
    await fill('.queue-row input', 'lunch at work');
    await click('Save', '.queue-row');
    await until(`!document.querySelector('.queue')`);
    await settled();
    assert.deepEqual((await rows()).filter(x => x.merchant.includes('XYZ')).map(x => [x.description, x.category]), [['Lunch at work', 'Food & Dining'], ['Lunch at work', 'Food & Dining']]);
  });
  await check('text copied from Landbank is recognised in the note box', async () => {
    await fill(box, 'Landbank: You made a purchase of PHP 185.00 at STARBUCKS BGC on 01/05/2026 using your card ending in 1234.');
    await click('Read it as account activity');
    await until(`document.querySelectorAll('.review-row').length===1`);
    assert.ok(!(await text('.review')).includes('1234'));
  });
  await check('the balance check finds the gap and a note fills it', async () => {
    const count = (await rows()).length;
    await fill('.balance input', '10,000');
    await click('Save this balance');
    await until(`document.querySelector('.balance')?.textContent.includes('mejFlow expects ₱10,000.00 in Landbank')`);
    await settled();
    await fill('.balance input', '9,360');
    assert.ok((await text('.balance-gap')).includes('₱640.00'));
    await fill('.balance label:nth-of-type(3) input', 'haircut 200, pasalubong');
    await fits('Balance check');
    await shot('balance-1440');
    await click('Save and match balance');
    await until(`document.querySelector('.balance')?.textContent.includes('mejFlow expects ₱9,360.00')`);
    await settled();
    assert.deepEqual((await latest(2)).map(x => [x.description, x.amount]), [['Haircut', '200.00'], ['Pasalubong', '440.00']]);
    assert.equal((await rows()).length, count + 2);
  });
  await check('GCash and BPI lines keep their own account, and a transfer is not spending', async () => {
    await nav('Accounts');
    const now = await evaluate(`(()=>{const d=new Date();return [d.getMonth()+1,d.getDate(),d.getFullYear()].map(n=>String(n).padStart(2,'0')).join('/')})()`);
    await fill('.balance select', 'GCash');
    await fill('.balance .balance-now', '100');
    await click('Save this balance');
    await until(`document.querySelector('.balance')?.textContent.includes('mejFlow expects ₱100.00 in GCash')`);
    await settled();
    const count = (await rows()).length;
    await fill('.bank-paste textarea', `BPI: You made a purchase of PHP 450.00 at JOLLIBEE on ${now} using your card ending in 1234.\nLandbank: You transferred PHP 500.00 to GCash account 09171234567 via InstaPay on ${now}.\nYou have received PHP 500.00 of GCash from PEDRO R. on ${now}.\nYou have sent PHP 120.00 of GCash to MARIA S. on ${now}.`);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.review-row')].map(r=>[r.querySelector('small').textContent.split(' · ')[0],r.classList.contains('review-off')])`), [['BPI', false], ['Landbank', true], ['GCash', true], ['GCash', false]]);
    await fits('Accounts');
    await shot('accounts-1440');
    await viewport(375); await shot('accounts-375'); await viewport(1440);
    await click('Save 2 transactions');
    await until(`document.querySelector('.notice')?.textContent.includes('2 transfers between your accounts noted')`);
    await settled();
    assert.deepEqual((await latest(2)).map(x => [x.amount, x.payment_method]), [['450.00', 'BPI'], ['120.00', 'GCash']]);
    assert.equal((await rows()).length, count + 2);
    // GCash: 100 + 500 in - 120 out. Landbank: 9,360 - 500.
    const list = await text('.balance-list');
    assert.ok(list.includes('₱480.00') && list.includes('₱8,860.00') && list.includes('₱9,340.00'), list);
    await click('Undo');
    await settled();
    assert.equal((await rows()).length, count);
    assert.ok((await text('.balance-list')).includes('₱9,360.00'));
  });
  await check('a transfer first saved as spending is corrected when its other end arrives', async () => {
    const now = await evaluate(`(()=>{const d=new Date();return [d.getMonth()+1,d.getDate(),d.getFullYear()].map(n=>String(n).padStart(2,'0')).join('/')})()`);
    await fill('.bank-paste textarea', `${now} INSTAPAY TRANSFER 700.00 8,660.00`);
    assert.ok((await text('.bank-account')).includes('Landbank was used'));
    await fill('.bank-account select', 'BPI');
    await click('Save 1 transaction');
    await settled();
    const [spent] = await latest(1);
    assert.deepEqual([spent.amount, spent.payment_method], ['700.00', 'BPI']);
    await fill('.bank-paste textarea', `You have received PHP 700.00 of GCash from PEDRO R. on ${now}.`);
    assert.ok((await text('.review')).includes('will no longer count as spending'));
    await click('Note 1 transfer');
    await settled();
    assert.equal((await rows()).some(x => x.id === spent.id), false);
    await click('Undo');
    await settled();
    assert.deepEqual((await rows()).find(x => x.id === spent.id), spent);
  });
  await check('"lunch gcash" waits for a GCash line', async () => {
    await nav('Dashboard');
    await fill(box, 'lunch gcash');
    assert.ok((await text('.draft-wait')).includes('GCash activity'));
    await click('Keep note');
    await until(`document.querySelector('.waiting')?.textContent.includes('GCash')`);
    await settled();
    await click('×', '.waiting');
    await settled();
  });
  await check('budgets can be added, changed and removed', async () => {
    await nav('Dashboard');
    await click('Edit budget');
    await fits('Budgets');
    await shot('budgets-1440');
    const field = name => `.budgets li:nth-child(${name}) input`;
    await fill(field(1), '1000');
    await fill(field(2), '2,500.50');
    await click('Save budget');
    await until(`document.querySelector('.metrics')`);
    await settled();
    assert.deepEqual(await evaluate(`__finflowTest.tables.monthly_budgets.map(b=>[b.category,b.amount])`), [['Groceries', '1000.00'], ['Food & Dining', '2500.50']]);
    await click('Edit budget');
    await fill(field(1), '');
    await click('Save budget');
    await until(`document.querySelector('.metrics')`);
    await settled();
    assert.deepEqual(await evaluate(`__finflowTest.tables.monthly_budgets.map(b=>b.category)`), ['Food & Dining']);
  });
  await check('the daily chart can be read with the keyboard', async () => {
    await evaluate(`document.querySelector('.daily-bars').focus()`);
    const before = await text('.daily-readout');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    await pause(80);
    assert.notEqual(await text('.daily-readout'), before);
  });
  const mainExpected = async () => { await nav('Accounts'); await until(`document.querySelector('.balance-list')`); const list = await text('.balance-list'); return Number(/Landbank\s*₱([\d,.]+)/.exec(list)[1].replaceAll(',', '')); };
  await check('lending changes the balance and the utang list, never spending', async () => {
    const before = await mainExpected(), count = (await rows()).length;
    await nav('Dashboard');
    await fill(box, 'lent ana 500 for lunch, ben owes me 80');
    assert.ok((await text('.draft-debt')).includes('Ana will owe you ₱500.00'));
    await fits('Utang preview');
    await shot('utang-preview-1440');
    await click('Save all 2');
    await until(`document.querySelector('.debts')?.textContent.includes('₱580.00 to collect')`);
    await settled();
    assert.equal((await rows()).length, count);
    await fits('Utang list');
    assert.equal(await mainExpected(), before - 500);
    await nav('Dashboard');
    await fill(box, 'ana paid me back 200');
    assert.ok((await text('.draft-debt')).includes('Ana will owe you ₱300.00'));
    await click('Save', '.quicknote');
    await until(`document.querySelector('.debts')?.textContent.includes('₱380.00 to collect')`);
    await settled();
    await click('Paid me', '.debts');
    await fill('.debt-settle input', '301');
    assert.equal(await evaluate(`document.querySelector('.debt-settle .primary').disabled`), true);
    await fill('.debt-settle input', '300');
    await fits('Utang payment');
    await shot('utang-1440');
    await viewport(375); await shot('utang-375'); await viewport(1440);
    await click('Save', '.debt-settle');
    await until(`document.querySelector('.debts')?.textContent.includes('Settled (1)')`);
    await settled();
    assert.equal(await mainExpected(), before);
    assert.equal((await rows()).length, count);
  });
  await check('utang and its bank line meet, whichever comes first', async () => {
    const now = await usDate(), count = (await rows()).length;
    await nav('Dashboard');
    await fill(box, 'lent carlo 640 gcash');
    await click('Save', '.quicknote');
    await until(`document.querySelector('.debts')?.textContent.includes('Carlo')`);
    await settled();
    await nav('Accounts');
    await fill('.bank-paste textarea', `You have sent PHP 640.00 of GCash to CARLO S. on ${now}.\nYou have sent PHP 75.00 of GCash to DINA T. on ${now}.`);
    assert.ok((await text('.review')).includes('Already in your utang list (Carlo)'));
    await click('Save 1 transaction');
    await settled();
    await nav('Dashboard');
    assert.ok((await text('.queue')).includes('₱75.00'));
    await fill('.queue-row input', 'lent dina');
    assert.ok((await text('.queue-row')).includes('Goes to utang'));
    await click('Save', '.queue-row');
    await until(`document.querySelector('.debts')?.textContent.includes('Dina')`);
    await settled();
    assert.equal((await rows()).length, count);
    await click('Undo');
    await settled();
    assert.equal((await rows()).length, count + 1);
    assert.equal(await evaluate(`document.querySelector('.debts').textContent.includes('Dina')`), false);
    await nav('Accounts');
    await fill('.bank-paste textarea', `You have sent PHP 55.00 of GCash to EDGAR T. on ${now}.`);
    await fill('.review-edit input', 'lent edgar');
    assert.ok((await text('.review')).includes('Goes to your list for Edgar'));
    await click('Save 1 transaction');
    await until(`document.querySelector('.notice')?.textContent.includes('1 moved to your utang list')`);
    await settled();
    assert.equal((await rows()).length, count + 1);
  });
  await check('"can I afford" answers from the balance and saves nothing until it is bought', async () => {
    const count = (await rows()).length;
    await nav('Dashboard');
    await click('Can I afford…?');
    assert.ok((await text('.afford-ask')).includes('What do you want to buy?'));
    await fill(box, 'can i afford shoes');
    assert.ok((await text('.afford-ask')).includes('How much is it?'));
    await fill(box, 'can i afford shoes 1500?');
    assert.ok(/fits|tight/.test(await text('.afford-answer')), await text('.afford'));
    assert.equal(await evaluate(`!!document.querySelector('.quicknote-bar .primary')`), false);
    await fits('Can I afford');
    await shot('afford-1440');
    await viewport(375); await shot('afford-375'); await viewport(1440);
    await fill(box, 'can i afford a car 900000');
    assert.ok((await text('.afford')).includes('Not right now.') && (await text('.afford')).includes('short by'));
    await fill(box, 'can i afford shoes 1500?');
    await click('I bought it');
    assert.equal(await evaluate(`document.querySelector(${js(box)}).value`), 'Shoes 1500');
    assert.equal((await rows()).length, count);
    await fill(box, '');
  });
  await check('the last 7 days are summed up in words', async () => {
    assert.ok(/Your last 7 days[\s\S]*₱[\s\S]*biggest/i.test(await text('.recap')), await text('.recap'));
    await fits('Dashboard with recap');
    await shot('dashboard-full-1440');
    await viewport(375); await shot('dashboard-full-375'); await viewport(1440);
  });
  await check('another account never sees these notes', async () => {
    await fill(box, 'milk tea');
    await click('Keep note');
    await until(`document.querySelector('.waiting')`);
    await settled();
    await evaluate(`__finflowTest.switchUser('second-user')`);
    await until(`document.querySelector('.metrics') && !document.querySelector('.pagecontent').hidden`);
    assert.equal(await evaluate(`!!document.querySelector('.waiting,.debts')`), false);
    await fits('Empty account');
    await shot('dashboard-empty-1440');
  });

  assert.deepEqual(errors, []);
  console.log(`${checks.length} note and bank browser scenarios passed; no external data writes.`);
  closing = true;
  await send('Browser.close').catch(() => {});
} finally {
  closing = true;
  await pause(100);
  ws?.close();
  proc.kill();
}
