import { readPdf } from './pdf.js';
import { parseStatement, CURRENCIES } from './parser.js';
import { CATEGORIES, iconOf, namesFor, merchantKey, categorise } from './categories.js';
import { load, save, newId, findDuplicates, accountBalance, validBackup, EMPTY } from './store.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const thisMonth = () => localISO().slice(0, 7);

let S = structuredClone(EMPTY);
const ui = { tab: 'overview', month: thisMonth(), currency: null, q: '', account: '', category: '' };
let review = null; // the statement currently being checked
let queue = [];

/* ---------- formatting ---------- */
const fmtCache = {};
function money(n, cur = ui.currency) {
  // Some locales round rupees and similar to whole units; keep the decimals a statement shows.
  const opts = Math.abs(n - Math.round(n)) > 0.004 && !['JPY', 'KRW'].includes(cur) ? { minimumFractionDigits: 2 } : {};
  const k = cur + JSON.stringify(opts);
  fmtCache[k] ||= new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', currencyDisplay: 'narrowSymbol', ...opts });
  return fmtCache[k].format(Object.is(n, -0) || Math.abs(n) < 0.0005 ? 0 : n);
}
const compact = (n) => new Intl.NumberFormat(undefined, { notation: Math.abs(n) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
const day = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, o);
const monthName = (m, o = { month: 'long', year: 'numeric' }) => day(m + '-01', o);
const addMonth = (m, n) => localISO(new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).slice(0, 7);
const signed = (n, cur) => `<span class="amt ${n > 0 ? 'in' : ''}">${n > 0 ? '+' : ''}${esc(money(n, cur))}</span>`;

/* ---------- data helpers ---------- */
const accountOf = (id) => S.accounts.find((a) => a.id === id);
const currencies = () => [...new Set(S.accounts.map((a) => a.currency))];
const inCurrency = () => S.tx.filter((t) => accountOf(t.account)?.currency === ui.currency);
const totals = (list) => {
  const r = { in: 0, out: 0 };
  for (const t of list) if (t.category !== 'Transfer') t.amount > 0 ? (r.in += t.amount) : (r.out -= t.amount);
  return r;
};
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('money-manager') : null;
if (channel) channel.onmessage = async () => { S = await load(); if (!review) render(); };

async function commit(message) {
  try {
    await save(S);
    channel?.postMessage(1);
    if (message) toast(message);
  } catch (e) {
    toast('Could not save on this device: ' + (e?.message || 'storage error'));
  }
  render();
}
let toastTimer;
function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 4500);
}

/* ---------- shell ---------- */
const TABS = [['overview', 'Overview', '📊'], ['transactions', 'Transactions', '🧾'], ['budgets', 'Budgets', '🎯'], ['accounts', 'Accounts', '🏦'], ['more', 'Settings', '⚙️']];

function render() {
  const curs = currencies();
  if (!curs.includes(ui.currency)) ui.currency = curs[0] || null;
  $('#nav').innerHTML = TABS.map(([id, name, icon]) => `<button data-act="tab" data-id="${id}" ${ui.tab === id && !review ? 'aria-current="page"' : ''}><i aria-hidden="true">${icon}</i>${name}</button>`).join('');
  const main = $('#main');
  if (review) return void (main.innerHTML = reviewView());
  if (!S.accounts.length && ui.tab !== 'more') return void (main.innerHTML = welcome());
  main.innerHTML = { overview, transactions, budgets, accounts, more }[ui.tab]();
}

const uploadButton = (label = 'Upload statement') => `<label class="btn primary">${label}<input type="file" id="file" accept="application/pdf,.pdf" multiple hidden></label>`;

const welcome = () => `
  <section class="welcome">
    <h1>Upload a bank statement to see where your money goes</h1>
    <p>Choose the PDF you downloaded from your bank. The app reads the transactions, sorts them into categories and keeps them here.</p>
    <div class="row">${uploadButton('Choose PDF statement')}<button class="btn" data-act="add">Add a transaction by hand</button></div>
    <p class="muted">Your statements are read on this device and are never sent anywhere.</p>
  </section>`;

const header = (title, extra = '') => `
  <header class="top"><h1>${title}</h1><div class="row">${extra}${uploadButton()}</div></header>`;
const monthBar = () => `
  <div class="filters">
    <div class="month"><button data-act="month" data-n="-1" aria-label="Previous month">‹</button><strong>${esc(monthName(ui.month))}</strong><button data-act="month" data-n="1" aria-label="Next month">›</button></div>
    ${currencies().length > 1 ? `<select data-ch="currency" aria-label="Currency">${currencies().map((c) => `<option ${c === ui.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>` : ''}
  </div>`;

/* ---------- overview ---------- */
function overview() {
  const all = inCurrency();
  const list = all.filter((t) => t.date.startsWith(ui.month));
  const t = totals(list);
  const before = totals(all.filter((x) => x.date.startsWith(addMonth(ui.month, -1))));
  const cats = {};
  for (const x of list) if (x.amount < 0 && x.category !== 'Transfer') cats[x.category] = (cats[x.category] || 0) - x.amount;
  const ranked = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  const max = ranked[0]?.[1] || 1;
  const diff = t.out - before.out;
  return `${header('Overview')}${monthBar()}
  <section class="tiles">
    <div><span>Income</span><b>${esc(money(t.in))}</b></div>
    <div><span>Spending</span><b>${esc(money(t.out))}</b>${before.out ? `<small>${esc(money(Math.abs(diff)))} ${diff > 0 ? 'more' : 'less'} than ${esc(monthName(addMonth(ui.month, -1), { month: 'long' }))}</small>` : ''}</div>
    <div><span>Left over</span><b>${esc(money(t.in - t.out))}</b></div>
  </section>
  <div class="cols">
    <section class="card"><h2>Spending by category</h2>
      ${ranked.length ? `<div class="cats">${ranked.map(([c, v]) => `
        <button data-act="cat" data-id="${esc(c)}" data-tip="${esc(`${c}: ${money(v)}, ${Math.round((v / t.out) * 100)}% of spending`)}">
          <span>${iconOf(c)} ${esc(c)}</span><span class="track"><i style="width:${Math.max(0.5, (v / max) * 100)}%"></i></span><span class="num">${esc(money(v))}</span>
        </button>`).join('')}</div>` : `<p class="muted">No spending recorded in ${esc(monthName(ui.month))}.</p>`}
    </section>
    <section class="card"><h2>Income and spending, last 6 months</h2>${trend(all)}</section>
  </div>
  <section class="card"><h2>Latest in ${esc(monthName(ui.month, { month: 'long' }))}</h2>${dayList(list, 8)}</section>`;
}

function trend(all) {
  const months = Array.from({ length: 6 }, (_, i) => addMonth(ui.month, i - 5));
  const data = months.map((m) => ({ m, ...totals(all.filter((t) => t.date.startsWith(m))) }));
  const top = Math.max(...data.flatMap((d) => [d.in, d.out]));
  if (!top) return '<p class="muted">Nothing recorded in these months.</p>';
  const mag = 10 ** Math.floor(Math.log10(top));
  const step = [0.25, 0.5, 1, 2, 2.5].map((k) => k * mag).find((s) => top / s <= 4) || 5 * mag;
  const ceil = Math.ceil(top / step) * step;
  const W = 480, H = 220, L = 48, B = 24, T = 8;
  const y = (v) => T + (H - T - B) * (1 - v / ceil);
  const band = (W - L) / 6;
  const bar = (x, v, cls) => {
    const h = y(0) - y(v);
    if (h < 0.5) return '';
    const r = Math.min(4, h);
    return `<path class="${cls}" d="M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${18 - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`;
  };
  let grid = '';
  for (let v = 0; v <= ceil + step / 2; v += step) grid += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="${v ? 'grid' : 'base'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(compact(v))}</text>`;
  return `<div class="legend"><span><i class="k1"></i>Income</span><span><i class="k2"></i>Spending</span></div>
  <svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Income and spending by month">${grid}
  ${data.map((d, i) => {
    const mid = L + band * (i + 0.5);
    const name = monthName(d.m, { month: 'short' });
    return `<g tabindex="0" role="img" data-tip="${esc(`${monthName(d.m)}\nIncome ${money(d.in)}\nSpending ${money(d.out)}`)}" aria-label="${esc(`${monthName(d.m)}: income ${money(d.in)}, spending ${money(d.out)}`)}">
      <rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${H - T}"/>${bar(mid - 19, d.in, 's1')}${bar(mid + 1, d.out, 's2')}
      <text x="${mid}" y="${H - 6}" text-anchor="middle">${esc(name)}</text></g>`;
  }).join('')}</svg>
  <details><summary>Show as table</summary><table class="plain"><tr><th>Month</th><th>Income</th><th>Spending</th></tr>${data.map((d) => `<tr><td>${esc(monthName(d.m))}</td><td>${esc(money(d.in))}</td><td>${esc(money(d.out))}</td></tr>`).join('')}</table></details>`;
}

/* ---------- transactions ---------- */
function dayList(list, limit = Infinity) {
  if (!list.length) return '<p class="muted">No transactions to show.</p>';
  const sorted = [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq)).slice(0, limit);
  let out = '';
  let cur = '';
  for (const t of sorted) {
    if (t.date !== cur) {
      cur = t.date;
      out += `<h3><span>${esc(day(cur, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</span></h3>`;
    }
    out += `<button class="tx" data-act="edit" data-id="${esc(t.id)}"><i aria-hidden="true">${iconOf(t.category)}</i><span class="what"><b>${esc(t.desc)}</b><small>${esc(t.category)} · ${esc(accountOf(t.account)?.name)}${t.note ? ' · ' + esc(t.note) : ''}</small></span>${signed(t.amount, accountOf(t.account)?.currency)}</button>`;
  }
  return `<div class="days">${out}</div>`;
}
function filtered() {
  const q = ui.q.trim().toLowerCase();
  return inCurrency().filter((t) =>
    (q || t.date.startsWith(ui.month)) && (!ui.account || t.account === ui.account) && (!ui.category || t.category === ui.category) &&
    (!q || `${t.desc} ${t.note || ''} ${t.category} ${Math.abs(t.amount)}`.toLowerCase().includes(q)));
}
function txResults() {
  const list = filtered();
  const t = totals(list);
  return `<p class="muted">${list.length} ${list.length === 1 ? 'transaction' : 'transactions'}${ui.q.trim() ? ' in all months' : ''} · income ${esc(money(t.in))} · spending ${esc(money(t.out))}</p>${dayList(list)}`;
}
const allCategories = () => [...new Set([...CATEGORIES.map((c) => c[0]), ...namesFor(1)])];
function transactions() {
  const opt = (v, label, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
  return `${header('Transactions', '<button class="btn" data-act="add">Add</button>')}${monthBar()}
  <div class="filters">
    <input type="search" id="q" placeholder="Search all months" aria-label="Search all months" value="${esc(ui.q)}">
    <select data-ch="account" aria-label="Account">${opt('', 'All accounts', ui.account)}${S.accounts.filter((a) => a.currency === ui.currency).map((a) => opt(a.id, a.name, ui.account)).join('')}</select>
    <select data-ch="category" aria-label="Category">${opt('', 'All categories', ui.category)}${allCategories().map((c) => opt(c, c, ui.category)).join('')}</select>
  </div><section class="card" id="results">${txResults()}</section>`;
}

/* ---------- budgets ---------- */
function budgets() {
  const list = inCurrency().filter((t) => t.date.startsWith(ui.month) && t.amount < 0);
  const b = S.budgets[ui.currency] || {};
  const names = CATEGORIES.map((c) => c[0]).filter((c) => c !== 'Transfer');
  names.sort((x, y) => (y in b) - (x in b));
  return `${header('Budgets')}${monthBar()}<section class="card"><p class="muted">Set a monthly limit for any category. Leave it empty for no limit.</p>
  <div class="budgets">${names.map((c) => {
    const spent = list.filter((t) => t.category === c).reduce((s, t) => s - t.amount, 0);
    const limit = b[c];
    const over = limit && spent > limit;
    return `<div><span>${iconOf(c)} ${esc(c)}</span><input type="number" min="0" step="any" inputmode="decimal" data-ch="budget" data-id="${esc(c)}" value="${limit ?? ''}" placeholder="No limit" aria-label="Monthly limit for ${esc(c)}">
    ${limit ? `<span class="track ${over ? 'over' : ''}"><i style="width:${Math.min(100, (spent / limit) * 100)}%"></i></span>` : ''}
    <small>${esc(money(spent))} spent${limit ? (over ? ` · ⚠ ${esc(money(spent - limit))} over` : ` · ${esc(money(limit - spent))} left`) : ''}</small></div>`;
  }).join('')}</div></section>`;
}

/* ---------- accounts ---------- */
function accounts() {
  const by = currencies().map((c) => [c, S.accounts.filter((a) => a.currency === c).reduce((s, a) => s + accountBalance(a, S.tx), 0)]);
  return `${header('Accounts', '<button class="btn" data-act="account">Add account</button>')}
  <section class="tiles">${by.map(([c, v]) => `<div><span>Total in ${c}</span><b>${esc(money(v, c))}</b></div>`).join('')}</section>
  <section class="card">${S.accounts.map((a) => {
    const n = S.tx.filter((t) => t.account === a.id);
    const last = n.map((t) => t.date).sort().pop();
    return `<button class="tx" data-act="account" data-id="${esc(a.id)}"><i aria-hidden="true">🏦</i><span class="what"><b>${esc(a.name)}${a.last4 ? ' ••' + esc(a.last4) : ''}</b><small>${n.length} transactions${last ? ', latest ' + esc(day(last, { day: 'numeric', month: 'short', year: 'numeric' })) : ''}</small></span>${`<span class="amt">${esc(money(accountBalance(a, S.tx), a.currency))}</span>`}</button>`;
  }).join('')}</section>
  <section class="card"><h2>Uploaded statements</h2>${S.statements.length ? [...S.statements].reverse().map((s) => `<div class="tx"><i aria-hidden="true">📄</i><span class="what"><b>${esc(s.file)}</b><small>${esc(accountOf(s.account)?.name)} · ${s.count} added · ${esc(s.from)} to ${esc(s.to)}</small></span><button class="btn" data-act="undo" data-id="${esc(s.id)}">Remove</button></div>`).join('') : '<p class="muted">No statements uploaded yet.</p>'}</section>`;
}

const more = () => `
  <header class="top"><h1>Settings</h1></header>
  <section class="card"><h2>Backup</h2><p>Your data is stored only in this browser. Clearing browser data deletes it, so save a backup now and then.</p>
    <div class="row"><button class="btn primary" data-act="backup">Save backup</button><label class="btn">Restore backup<input type="file" id="restore" accept=".json,application/json" hidden></label></div></section>
  <section class="card"><h2>Export</h2><p>Download every transaction as a spreadsheet file for Excel or Google Sheets.</p><button class="btn" data-act="csv">Download CSV</button></section>
  <section class="card"><h2>Delete everything</h2><p>Removes all accounts, transactions and budgets from this browser.</p><button class="btn danger" data-act="wipe">Delete all data</button></section>`;

/* ---------- importing ---------- */
async function addFiles(files) {
  const pdfs = [...files].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!pdfs.length) return toast('Choose a PDF file. Other file types are not supported.');
  queue.push(...pdfs);
  if (!review) nextFile();
}
let reading = false;
async function nextFile() {
  if (reading) return;
  const file = queue.shift();
  review = null;
  if (!file) return render();
  reading = true;
  $('#main').innerHTML = `<section class="welcome"><h1>Reading ${esc(file.name)}…</h1></section>`;
  try {
    const pages = await readPdf(new Uint8Array(await file.arrayBuffer()), (wrong) => askPassword(file.name, wrong));
    review = { file: file.name, pages, options: {} };
    reparse();
  } catch (e) {
    review = e.code === 'cancelled' ? null : { file: file.name, error: 'This file could not be opened. It may be damaged or not really a PDF. Download it from your bank again and retry.' };
    if (!review) {
      reading = false;
      return nextFile();
    }
  }
  reading = false;
  render();
  window.scrollTo(0, 0);
}
function reparse() {
  const r = parseStatement(review.pages, review.options);
  review.result = r;
  if (r.reason) return;
  if (!review.target) {
    const matches = S.accounts.filter((a) => r.last4 && a.last4 === r.last4);
    review.target = matches.length === 1 ? matches[0].id : 'new';
    review.name = [r.bank || 'My bank', r.card ? 'card' : ''].filter(Boolean).join(' ');
    review.currency = r.currency || ui.currency || 'USD';
  }
  review.rows = r.transactions.map((t) => ({ ...t, category: categorise(t.desc, t.amount, S.rules) }));
  markDuplicates();
}
function markDuplicates() {
  const d = findDuplicates(review.rows, S.tx.filter((t) => t.account === review.target));
  review.rows.forEach((r, i) => {
    r.dup = d[i];
    r.on = !d[i];
  });
}
const catOptions = (amount, sel) => {
  const names = namesFor(amount);
  if (!names.includes(sel)) names.unshift(sel);
  return names.map((c) => `<option value="${esc(c)}" ${c === sel ? 'selected' : ''}>${iconOf(c)} ${esc(c)}</option>`).join('');
};

function reviewView() {
  const skip = queue.length ? `<p class="muted">${queue.length} more ${queue.length === 1 ? 'file' : 'files'} after this one.</p>` : '';
  const reason = review.error || {
    scanned: 'This PDF is a scan or photo, so there is no text to read. Download the statement from your bank’s website or app instead of scanning paper.',
    unrecognised: 'The file opened, but no transactions were found in it. Check that it is an account statement with a list of transactions.',
  }[review.result.reason];
  if (reason) return `<section class="welcome"><h1>No transactions added from ${esc(review.file)}</h1><p>${reason}</p><div class="row">${uploadButton('Choose another PDF')}<button class="btn" data-act="skip">Close</button></div>${skip}</section>`;

  const { result: r, rows } = review;
  const bad = rows.filter((x) => x.check === 'mismatch').length;
  const guess = rows.filter((x) => x.check === 'guess').length;
  const dups = rows.filter((x) => x.dup).length;
  const allOk = rows.length > 1 && rows.slice(1).every((x) => x.check === 'ok');
  const notes = [];
  if (allOk) notes.push(['ok', '✓ The amounts add up to the running balance on the statement.']);
  if (bad) notes.push(['warn', `⚠ ${bad} ${bad === 1 ? 'row does' : 'rows do'} not match the running balance. Check the highlighted rows against your statement.`]);
  if (guess) notes.push(['warn', `⚠ For ${guess} ${guess === 1 ? 'row' : 'rows'}, the statement does not say clearly if money came in or went out. Use the +/− button to correct any that are wrong.`]);
  if (!allOk && !bad && !guess) notes.push(['', 'This statement has no running balance to check against, so compare a few rows with your PDF.']);
  if (!r.currency && review.target === 'new') notes.push(['warn', '⚠ The statement does not name its currency. Check the currency above before adding.']);
  if (dups) notes.push(['', `${dups} ${dups === 1 ? 'row is' : 'rows are'} already in this account and will be skipped.`]);
  return `<header class="top"><h1>Check ${esc(review.file)}</h1></header>${skip}
  <section class="card">
    <div class="form inline">
      <label>Add to<select data-ch="target"><option value="new">New account</option>${S.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === review.target ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select></label>
      ${review.target === 'new' ? `<label>Account name<input data-ch="rname" value="${esc(review.name)}" maxlength="60"></label><label>Currency<select data-ch="rcurrency">${CURRENCIES.map((c) => `<option ${c === review.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
      <label>Statement type<select data-ch="card"><option value="">Bank account</option><option value="1" ${r.card ? 'selected' : ''}>Credit card</option></select></label>
      ${r.ambiguousDates || review.options.dateOrder ? `<label>Dates are written<select data-ch="order"><option value="dmy">Day/Month</option><option value="mdy" ${r.dateOrder === 'mdy' ? 'selected' : ''}>Month/Day</option></select></label>` : ''}
    </div>
    ${notes.map(([c, t]) => `<p class="note ${c}">${t}</p>`).join('')}
  </section>
  <section class="card review">
    ${rows.map((x, i) => `<div class="rv ${x.on ? '' : 'off'} ${x.check === 'mismatch' || x.check === 'guess' ? 'warn' : ''}" data-i="${i}">
      <input type="checkbox" data-ch="on" ${x.on ? 'checked' : ''} aria-label="Include this row">
      <input type="date" data-ch="date" value="${esc(x.date)}" aria-label="Date">
      <input class="d" data-ch="desc" value="${esc(x.desc)}" aria-label="Description">
      <select data-ch="cat" aria-label="Category">${catOptions(x.amount, x.category)}</select>
      <span class="a"><button data-act="flip" title="Switch between money in and money out" aria-label="${x.amount < 0 ? 'Money out, switch to money in' : 'Money in, switch to money out'}">${x.amount < 0 ? '−' : '+'}</button><input type="number" step="any" min="0" inputmode="decimal" data-ch="amount" value="${Math.abs(x.amount)}" aria-label="Amount"></span>
    </div>`).join('')}
  </section>
  <div class="savebar"><span id="sum">${reviewSum()}</span><button class="btn" data-act="skip">Cancel</button><button class="btn primary" data-act="import">Add transactions</button></div>`;
}
function reviewSum() {
  const on = review.rows.filter((r) => r.on);
  const cur = accountOf(review.target)?.currency || review.currency;
  const s = (f) => esc(money(on.filter(f).reduce((a, r) => a + Math.abs(r.amount), 0), cur));
  return `<b>${on.length} selected</b> · in ${s((r) => r.amount > 0)} · out ${s((r) => r.amount < 0)}`;
}
async function doImport() {
  const rows = review.rows.filter((r) => r.on);
  if (!rows.length) return toast('No rows are selected.');
  if (rows.some((r) => !r.date || !(Math.abs(r.amount) > 0))) return toast('Every selected row needs a date and an amount.');
  let acc = accountOf(review.target);
  if (!acc) {
    acc = { id: newId(), name: review.name.trim() || 'My bank', currency: review.currency, last4: review.result.last4, opening: 0 };
    S.accounts.push(acc);
  } else if (!acc.last4) acc.last4 = review.result.last4;
  const sid = newId();
  const seq = Date.now() * 1000;
  rows.forEach((r, i) => {
    if (r.picked) learn(r);
    // An edited amount no longer belongs with the balance printed beside it.
    S.tx.push({ id: newId(), account: acc.id, date: r.date, desc: r.desc.trim() || 'Transaction', amount: r.amount, balance: r.edited || review.result.card ? null : r.balance, category: r.category, statement: sid, seq: seq + i });
  });
  const dates = rows.map((r) => r.date).sort();
  S.statements.push({ id: sid, file: review.file, account: acc.id, count: rows.length, from: dates[0], to: dates[dates.length - 1] });
  ui.currency = acc.currency;
  ui.month = dates[dates.length - 1].slice(0, 7);
  ui.tab = 'overview';
  review = null;
  navigator.storage?.persist?.();
  await commit(`${rows.length} transactions added to ${acc.name}.`);
  window.scrollTo(0, 0);
  nextFile();
}
function learn(t) {
  const k = merchantKey(t.desc);
  if (!k) return;
  S.rules['k:' + k] = { ...S.rules['k:' + k], [t.amount < 0 ? 'out' : 'in']: t.category };
}

/* ---------- dialogs ---------- */
const dlg = $('#dialog');
/** Show a form; resolves to { action, data } or null when dismissed. */
function form(html) {
  return new Promise((ok) => {
    dlg.innerHTML = `<form method="dialog" class="form">${html}</form>`;
    dlg.returnValue = '';
    dlg.onclose = () => ok(dlg.returnValue && dlg.returnValue !== 'cancel' ? { action: dlg.returnValue, data: Object.fromEntries(new FormData($('form', dlg))) } : null);
    dlg.showModal();
  });
}
const buttons = (main, extra = '') => `<div class="row end">${extra}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="ok">${main}</button></div>`;
const confirmBox = async (title, text, label) => !!(await form(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row end"><button class="btn" value="cancel">Cancel</button><button class="btn danger" value="ok">${esc(label)}</button></div>`));
const askPassword = async (name, wrong) =>
  (await form(`<h2>This statement has a password</h2><p>${wrong ? 'That password did not work. Try again.' : `Enter the password for ${esc(name)}. Banks often use your date of birth, ID number or account number.`}</p><label>Password<input type="password" name="pw" required autocomplete="off" autofocus></label><button class="hide" value="ok"></button>${buttons('Open statement')}`))?.data.pw ?? null;

async function editTx(id) {
  const old = S.tx.find((t) => t.id === id);
  if (!S.accounts.length && !(await editAccount())) return;
  const t = old || { date: ui.month === thisMonth() ? localISO() : ui.month + '-01', amount: -0, desc: '', category: 'Other', account: S.accounts[0].id };
  const out = old ? t.amount < 0 : true;
  const promise = form(`<h2>${old ? 'Edit transaction' : 'Add transaction'}</h2>
    <button class="hide" value="ok"></button>
    <div class="seg"><label><input type="radio" name="dir" value="-1" ${out ? 'checked' : ''}>Spending</label><label><input type="radio" name="dir" value="1" ${out ? '' : 'checked'}>Income</label></div>
    <label>Amount<input name="amount" type="number" step="any" min="0.001" inputmode="decimal" required value="${Math.abs(t.amount) || ''}"></label>
    <label>Description<input name="desc" required maxlength="240" value="${esc(t.desc)}"></label>
    <label>Category<select name="category">${catOptions(out ? -1 : 1, t.category)}</select></label>
    <label>Date<input name="date" type="date" required value="${esc(t.date)}"></label>
    <label>Account<select name="account">${S.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === t.account ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select></label>
    <label>Note<input name="note" maxlength="240" value="${esc(t.note)}"></label>
    ${old ? '<label class="check"><input type="checkbox" name="similar">Use this category for similar transactions, now and in future</label>' : ''}
    ${buttons('Save', old ? '<button class="btn danger" value="delete" formnovalidate>Delete</button>' : '')}`);
  dlg.querySelectorAll('[name=dir]').forEach((r) => (r.onchange = () => ($('[name=category]', dlg).innerHTML = catOptions(+r.value, +r.value < 0 ? 'Other' : 'Other income'))));
  const res = await promise;
  if (!res) return;
  if (res.action === 'delete') {
    S.tx = S.tx.filter((x) => x !== old);
    return commit('Transaction deleted.');
  }
  const d = res.data;
  const next = { ...t, id: t.id || newId(), seq: t.seq ?? Date.now() * 1000, date: d.date, desc: d.desc.trim(), amount: +d.dir * +d.amount, category: d.category, account: d.account, note: d.note.trim() };
  if (old && (next.amount !== old.amount || next.date !== old.date || next.account !== old.account)) next.balance = null;
  if (old) S.tx[S.tx.indexOf(old)] = next;
  else S.tx.push(next);
  let n = 0;
  if (d.similar) {
    learn(next);
    const k = merchantKey(next.desc);
    if (k) for (const x of S.tx) if (x !== next && x.amount < 0 === next.amount < 0 && x.category !== next.category && merchantKey(x.desc) === k) (x.category = next.category), n++;
  }
  ui.month = next.date.slice(0, 7);
  ui.currency = accountOf(next.account).currency;
  if (!old && ui.tab !== 'overview') ui.tab = 'transactions';
  commit(n ? `Saved, and ${n} similar ${n === 1 ? 'transaction' : 'transactions'} updated.` : 'Transaction saved.');
}
async function editAccount(id) {
  const a = accountOf(id);
  const used = a && S.tx.some((t) => t.account === id);
  const res = await form(`<h2>${a ? 'Edit account' : 'Add account'}</h2><button class="hide" value="ok"></button>
    <label>Name<input name="name" required maxlength="60" value="${esc(a?.name)}" placeholder="Everyday account"></label>
    <label>Currency<select name="currency">${CURRENCIES.map((c) => `<option ${c === (a?.currency || ui.currency) ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    <label>Starting balance<input name="opening" type="number" step="any" value="${a?.opening ?? 0}"></label>
    <p class="muted">When a statement includes balances, the latest one is used instead.</p>
    ${buttons('Save', a ? '<button class="btn danger" value="delete" formnovalidate>Delete</button>' : '')}`);
  if (!res) return false;
  if (res.action === 'delete') {
    if (used && !(await confirmBox(`Delete ${a.name}?`, 'Its transactions and statements will be deleted too. This cannot be undone.', 'Delete account'))) return false;
    S.accounts = S.accounts.filter((x) => x !== a);
    S.tx = S.tx.filter((t) => t.account !== id);
    S.statements = S.statements.filter((s) => s.account !== id);
    ui.account = '';
    await commit('Account deleted.');
    return true;
  }
  const v = { name: res.data.name.trim() || 'My account', currency: res.data.currency, opening: +res.data.opening || 0 };
  if (a) Object.assign(a, v);
  else S.accounts.push({ id: newId(), last4: null, ...v });
  ui.currency = v.currency;
  await commit('Account saved.');
  return true;
}

function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function exportCsv() {
  // A leading apostrophe stops spreadsheets running statement text as a formula.
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const lines = [...S.tx].sort((a, b) => (a.date < b.date ? -1 : 1)).map((t) => {
    const a = accountOf(t.account);
    return [t.date, cell(t.desc), cell(t.category), t.amount, a.currency, cell(a.name), cell(t.note)].join(',');
  });
  download(`transactions-${localISO()}.csv`, 'text/csv', '\ufeffDate,Description,Category,Amount,Currency,Account,Note\r\n' + lines.join('\r\n'));
}
async function restore(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {}
  if (!validBackup(data)) return toast('That file is not a backup from this app.');
  if (S.tx.length && !(await confirmBox('Replace your current data?', `The backup has ${data.tx.length} transactions. It will replace the ${S.tx.length} stored here now.`, 'Replace data'))) return;
  S = { ...structuredClone(EMPTY), ...data };
  ui.month = S.tx.map((t) => t.date).sort().pop()?.slice(0, 7) || thisMonth();
  commit('Backup restored.');
}

/* ---------- events ---------- */
const actions = {
  tab: (d) => {
    if (review) return toast('Finish or cancel this statement first.');
    ui.tab = d.id;
    render();
    window.scrollTo(0, 0);
  },
  month: (d) => ((ui.month = addMonth(ui.month, +d.n)), render()),
  cat: (d) => (Object.assign(ui, { tab: 'transactions', category: d.id, account: '', q: '' }), render()),
  add: () => editTx(),
  edit: (d) => editTx(d.id),
  account: (d) => editAccount(d.id),
  skip: () => nextFile(),
  import: () => doImport(),
  flip: (d, el) => {
    const row = el.closest('.rv');
    const r = review.rows[+row.dataset.i];
    r.amount = -r.amount;
    r.edited = true;
    r.category = categorise(r.desc, r.amount, S.rules);
    el.textContent = r.amount < 0 ? '−' : '+';
    el.setAttribute('aria-label', r.amount < 0 ? 'Money out, switch to money in' : 'Money in, switch to money out');
    $('[data-ch=cat]', row).innerHTML = catOptions(r.amount, r.category);
    $('#sum').innerHTML = reviewSum();
  },
  undo: async (d) => {
    const s = S.statements.find((x) => x.id === d.id);
    if (!(await confirmBox('Remove this statement?', `The transactions added from ${s.file} will be deleted.`, 'Remove statement'))) return;
    S.tx = S.tx.filter((t) => t.statement !== s.id);
    S.statements = S.statements.filter((x) => x !== s);
    commit('Statement removed.');
  },
  backup: () => download(`money-backup-${localISO()}.json`, 'application/json', JSON.stringify(S)),
  csv: () => exportCsv(),
  wipe: async () => {
    if (!(await confirmBox('Delete all data?', 'Every account, transaction and budget in this browser will be deleted. This cannot be undone.', 'Delete all data'))) return;
    S = structuredClone(EMPTY);
    commit('All data deleted.');
  },
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset, el);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    ui.q = e.target.value;
    $('#results').innerHTML = txResults();
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'file') {
    addFiles(el.files);
    el.value = '';
    return;
  }
  if (el.id === 'restore') {
    if (el.files[0]) restore(el.files[0]);
    el.value = '';
    return;
  }
  const ch = el.dataset.ch;
  if (!ch) return;
  const row = el.closest('.rv');
  if (row) {
    const r = review.rows[+row.dataset.i];
    if (ch === 'on') row.classList.toggle('off', !(r.on = el.checked));
    if (ch === 'date') (r.date = el.value), (r.edited = true);
    if (ch === 'desc') r.desc = el.value;
    if (ch === 'cat') (r.category = el.value), (r.picked = true);
    if (ch === 'amount') (r.amount = Math.sign(r.amount || -1) * Math.abs(+el.value)), (r.edited = true);
    $('#sum').innerHTML = reviewSum();
    return;
  }
  if (ch === 'budget') {
    const b = (S.budgets[ui.currency] ||= {});
    if (+el.value > 0) b[el.dataset.id] = +el.value;
    else delete b[el.dataset.id];
    return void commit();
  }
  if (ch === 'rname') return void (review.name = el.value);
  if (ch === 'currency') (ui.currency = el.value), (ui.account = '');
  if (ch === 'account' || ch === 'category') ui[ch] = el.value;
  if (ch === 'target') (review.target = el.value), markDuplicates();
  if (ch === 'rcurrency') review.currency = el.value;
  if (ch === 'card') (review.options.card = !!el.value), reparse();
  if (ch === 'order') (review.options.dateOrder = el.value), reparse();
  render();
});

/* hover and focus labels for charts */
const tip = $('#tip');
function showTip(el, x, y) {
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px';
  tip.style.top = Math.max(8, y - r.height - 12) + 'px';
}
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('[data-tip]');
  el ? showTip(el, e.clientX, e.clientY) : (tip.hidden = true);
});
document.addEventListener('focusin', (e) => {
  const el = e.target.closest('[data-tip]');
  if (!el) return void (tip.hidden = true);
  const r = el.getBoundingClientRect();
  showTip(el, r.left + r.width / 2, r.top + 20);
});

/* drop a PDF anywhere */
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
});

load()
  .then((s) => {
    S = s;
    const last = S.tx.map((t) => t.date).sort().pop();
    if (last) {
      ui.month = last.slice(0, 7);
      ui.currency = accountOf(S.tx.find((t) => t.date === last).account)?.currency;
    }
    render();
  })
  .catch(() => {
    render();
    toast('This browser is blocking storage, so nothing will be saved. Turn off private browsing and reload.');
  });
