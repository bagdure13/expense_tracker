import { api, backup, restore } from './local-api.js';
import { donut } from './chart.js';
import { analysisView } from './analysis-ui.js';
import { makeReport } from './report.js';
let categories = [];
let byId = {};
const unknown = { name: 'Unknown', icon: '❔', kind: 'expense', flow: 'out' };
const catOf = (id) => byId[id] ?? unknown;
async function loadCategories() {
  categories = await api('/categories');
  byId = Object.fromEntries(categories.map((c) => [c.id, c]));
}
const EMOJIS = ['🎬','🍿','🎮','🎵','📱','💡','🌐','🛍️','👕','💇','💊','🏥','📚','🎓','✈️','⛽','🚕','☕','🍕','🎁','🐶','⚽','🧺','🔧','💳','🏦','📈','🧾','🎉','⭐'];
const KIND_LABEL = { expense: 'Spending', income: 'Income', loan: 'Loans' };

const view = document.getElementById('view');
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (n) => inr.format(n);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const defaultDateFor = (contextMonth) => {
  const now = today();
  if (!contextMonth || contextMonth === now.slice(0, 7)) return now;
  const [y, mo] = contextMonth.split('-').map(Number);
  const day = Math.min(Number(now.slice(8)), new Date(y, mo, 0).getDate());
  return `${contextMonth}-${pad(day)}`;
};
const shiftMonth = (m, by) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

let toastTimer;
function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

const stat = (label, value, cls = '', icon = '') =>
  `<div class="card stat"><small>${icon ? `<i>${icon}</i>` : ''}${label}</small><strong class="${cls}">${money(value)}</strong></div>`;
const empty = (text, icon = '🪙') => `<div class="card empty"><i>${icon}</i><p>${text}</p></div>`;
const badge = (c) => `<span class="icon ${c.kind}">${esc(c.icon)}</span>`;
const relativeDay = (d) => {
  if (d === today()) return 'Today';
  const y = new Date(); y.setDate(y.getDate() - 1);
  return d === `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}` ? 'Yesterday' : dayName(d);
};

function txRow(t, withDate = false) {
  const c = catOf(t.category);
  const detail = [withDate === true ? dayName(t.date) : '', t.friend, t.note].filter(Boolean).map(esc).join(' · ');
  return `<a class="row" href="#add/${t.id}/${t.date.slice(0, 7)}">${badge(c)}
    <span class="body">${esc(c.name)}${detail ? `<small>${detail}</small>` : ''}</span>
    <span class="amt ${c.flow}">${c.flow === 'in' ? '+' : '−'}${money(t.amount)}<small class="editlink">✏️ Edit</small></span></a>`;
}

function txList(transactions) {
  const days = new Map();
  for (const t of transactions) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return [...days].map(([d, items]) => `<h3>${relativeDay(d)}</h3><div class="card list">${items.map((t) => txRow(t)).join('')}</div>`).join('');
}

// One slice per spending category; tapping it lists the entries behind it.
function categorySlices(transactions) {
  const groups = new Map();
  for (const t of transactions.filter((x) => catOf(x.category).kind === 'expense')) {
    groups.set(t.category, [...(groups.get(t.category) ?? []), t]);
  }
  return [...groups].map(([id, list]) => {
    const value = list.reduce((sum, t) => sum + Math.round(t.amount * 100), 0) / 100;
    const c = catOf(id);
    return { icon: c.icon, label: c.name, value, detail: `<h3>${list.length} ${list.length === 1 ? 'entry' : 'entries'} · ${money(value)}</h3><div class="list">${list.map((t) => txRow(t, true)).join('')}</div>` };
  }).sort((a, b) => b.value - a.value);
}
const drawChart = (slices, title) => donut(view.querySelector('#chart'), slices, { title, money, esc });

function potCard(p) {
  const c = catOf(p.category);
  const used = p.amount > 0 ? Math.min(100, (p.spent / p.amount) * 100) : 0;
  return `<div class="card pot"><a class="potlink" href="#pot/${p.id}">
    <div class="row">${badge(c)}<span class="body">${esc(c.name)}<small>${dayName(p.date)}${p.note ? ` · ${esc(p.note)}` : ''}</small></span>
    <span class="amt in">${money(p.amount)}<small>received</small></span></div>
    <div class="bar"><i style="width:${used}%"></i></div>
    <div class="potfoot"><span>Spent ${money(p.spent)}</span><b class="${p.left < 0 ? 'out' : ''}">${p.left < 0 ? `Over by ${money(-p.left)}` : `Left ${money(p.left)}`}</b></div></a>
    <div class="potactions"><a href="#pot/${p.id}">➕ Add expenses</a><a href="#add/${p.id}/${p.date.slice(0, 7)}">✏️ Edit income</a></div></div>`;
}

async function homeView(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) month = today().slice(0, 7);
  const [{ lifetime, months }, current, allPots] = await Promise.all([api('/overview'), api(`/months/${month}`), api('/pots')]);
  const pots = allPots.filter((p) => p.date.startsWith(month));
  const t = current.totals;
  return {
    title: 'My Money',
    html: `
      <div class="monthnav">
        <button data-month="${shiftMonth(month, -1)}" aria-label="Previous month">‹</button>
        <input type="month" id="month" value="${month}" aria-label="Choose month">
        <button data-month="${shiftMonth(month, 1)}" aria-label="Next month">›</button>
      </div>
      <section class="hero">
        <small>${monthName(month)} · net savings</small>
        <strong>${money(t.savings)}</strong>
        <div class="split">
          <div><small>↓ Earned</small><b>${money(t.earnings)}</b></div>
          <div><small>↑ Spent</small><b>${money(t.spending)}</b></div>
        </div>
        <p>Cash flow including loans: ${money(t.cashFlow)}</p>
      </section>
      <h2>Income sources, ${monthName(month)}</h2>
      ${pots.length ? pots.map(potCard).join('') : empty(`No income added for ${monthName(month)}. Add your salary or other income, then tap it to add expenses from it.`, '💼')}
      <a class="button primary" href="#income/${month}">＋ Add income</a>
      <div id="chart"></div>
      <h2>Recent activity</h2>
      ${current.transactions.length ? txList(current.transactions.slice(0, 5)) : empty(`Nothing in ${monthName(month)} yet. Tap ＋ to add an entry.`)}
      ${current.transactions.length > 5 ? `<a class="button ghost" href="#history/${month}">See all ${current.transactions.length} entries</a>` : ''}
      <h2>Lifetime</h2>
      <div class="grid">${stat('Total earnings', lifetime.earnings, 'in', '💰')}${stat('Total spending', lifetime.spending, 'out', '🧾')}</div>
      ${months.length ? `<h2>All months</h2><div class="card list">${months.map((m) => `
        <a class="row" href="#home/${m.month}"><span class="icon">📅</span><span class="body">${monthName(m.month)}<small>Earned ${money(m.earnings)}</small></span>
        <span class="amt out">${money(m.spending)}<small>spent</small></span></a>`).join('')}</div>` : ''}`,
    bind() {
      drawChart(categorySlices(current.transactions), 'Spent this month');
      const go = (m) => { location.hash = `home/${m}`; };
      view.querySelectorAll('[data-month]').forEach((b) => { b.onclick = () => go(b.dataset.month); });
      view.querySelector('#month').onchange = (e) => e.target.value && go(e.target.value);
    },
  };
}

async function historyView(month = today().slice(0, 7)) {
  const data = await api(`/months/${month}`);
  const t = data.totals;
  return {
    title: 'History',
    html: `
      <div class="monthnav">
        <button data-month="${shiftMonth(month, -1)}" aria-label="Previous month">‹</button>
        <input type="month" id="month" value="${month}" aria-label="Month">
        <button data-month="${shiftMonth(month, 1)}" aria-label="Next month">›</button>
      </div>
      <div class="grid">
        ${stat('Earned', t.earnings, 'in', '💰')}${stat('Spent', t.spending, 'out', '🧾')}
        ${stat('Savings', t.savings, t.savings < 0 ? 'out' : '', '🐷')}${stat('Cash flow', t.cashFlow, t.cashFlow < 0 ? 'out' : '', '🔁')}
        ${stat('Loan money in', t.loanIn, '', '🤝')}${stat('Loan money out', t.loanOut, '', '💸')}
      </div>
      <div id="chart"></div>
      <h2>Transactions</h2>
      ${data.transactions.length ? txList(data.transactions) : empty(`No entries in ${monthName(month)}.`, '🗓️')}`,
    bind() {
      drawChart(categorySlices(data.transactions), 'Spent');
      const go = (m) => { location.hash = `history/${m}`; };
      view.querySelectorAll('[data-month]').forEach((b) => { b.onclick = () => go(b.dataset.month); });
      view.querySelector('#month').onchange = (e) => e.target.value && go(e.target.value);
    },
  };
}

// One income entry: what is left, where it went, and a form to add several expenses at once.
async function potView(id) {
  const { pot, expenses } = await api(`/pots/${Number(id)}`);
  const c = catOf(pot.category);
  const picked = new Map(); // category id -> typed amount, in the order tapped
  return {
    title: c.name,
    html: `<a class="back" href="#home/${pot.date.slice(0, 7)}">‹ Home</a>
      <section class="hero"><small>${esc(c.icon)} ${esc(c.name)} · ${dayName(pot.date)}${pot.note ? ` · ${esc(pot.note)}` : ''}</small>
        <strong>${money(pot.amount)}</strong>
        <div class="split"><div><small>Spent</small><b>${money(pot.spent)}</b></div><div><small>${pot.left < 0 ? 'Over by' : 'Remaining'}</small><b>${money(Math.abs(pot.left))}</b></div></div>
        <p><a href="#add/${pot.id}/${pot.date.slice(0, 7)}">✏️ Edit or delete this income</a></p></section>
      <h2>Add expenses</h2>
      <p class="muted">Tap one or more, then type what you paid for each.</p>
      <form id="bulk" novalidate>
        <div class="cats"></div>
        <div id="lines"></div>
        <div id="confirmbox" hidden>
          <label>Date<input name="date" type="date" value="${pot.date}"></label>
          <p class="summary" aria-live="polite"></p>
          <button class="primary"></button>
        </div>
      </form>
      <div id="chart"></div>
      <h2>Paid from this income</h2>
      ${expenses.length ? txList(expenses) : empty('No expenses added from this income yet.', '🧾')}`,
    bind() {
      const form = view.querySelector('#bulk');
      const grid = form.querySelector('.cats');
      const summary = () => {
        const sum = [...picked.values()].reduce((t, v) => t + Math.round((Number(v) || 0) * 100), 0) / 100;
        const left = Math.round((pot.left - sum) * 100) / 100;
        form.querySelector('#confirmbox').hidden = !picked.size;
        form.querySelector('.summary').innerHTML = `Adding <b>${money(sum)}</b> · <span class="${left < 0 ? 'out' : 'in'}">${left < 0 ? `over by ${money(-left)}` : `${money(left)} will remain`}</span>`;
        form.querySelector('.primary').textContent = `Add ${picked.size} ${picked.size === 1 ? 'expense' : 'expenses'}`;
        return left;
      };
      const lines = () => {
        form.querySelector('#lines').innerHTML = [...picked].map(([cat, v]) => `<label class="line">${badge(catOf(cat))}<span>${esc(catOf(cat).name)}</span>
          <input type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="₹ paid" data-cat="${cat}" value="${esc(v)}"></label>`).join('');
        form.querySelectorAll('#lines input').forEach((i) => { i.oninput = () => { picked.set(i.dataset.cat, i.value); summary(); }; });
        summary();
      };
      const choose = (cat) => {
        if (picked.has(cat)) picked.delete(cat); else picked.set(cat, '');
        tiles();
        lines();
        form.querySelector(`#lines input[data-cat="${cat}"]`)?.focus();
      };
      const tiles = () => {
        grid.innerHTML = categories.filter((x) => x.kind === 'expense' && !x.archived).map((x) => `<button type="button" class="tile" data-pick-cat="${x.id}" aria-pressed="${picked.has(x.id)}"><b>${esc(x.icon)}</b>${esc(x.name)}</button>`).join('')
          + '<button type="button" class="newcat"><b>＋</b>New category</button>';
        grid.querySelectorAll('[data-pick-cat]').forEach((b) => { b.onclick = () => choose(b.dataset.pickCat); });
        grid.querySelector('.newcat').onclick = () => categoryDialog({ kind: 'expense', onDone: (n) => (n.kind === 'expense' ? choose(n.id) : toast('Income category created')) });
      };
      let saving = false;
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (saving || !picked.size) return;
        const left = summary();
        const missing = [...picked].find(([, v]) => !(Number(v) > 0));
        if (missing) { toast(`Enter the amount for ${catOf(missing[0]).name}`); return; }
        if (left < 0 && !confirm(`This is ${money(-left)} more than what is left in this income. Add anyway?`)) return;
        saving = true;
        try {
          await api('/transactions/bulk', { method: 'POST', body: { source: pot.id, date: form.elements.date.value, items: [...picked].map(([category, amount]) => ({ category, amount })) } });
          const count = picked.size;
          await render();
          toast(`Added ${count} ${count === 1 ? 'expense' : 'expenses'}`);
        } catch (err) { toast(err.message); saving = false; }
      };
      tiles();
      lines();
      const slices = categorySlices(expenses);
      if (pot.left > 0) slices.push({ icon: '🐷', label: 'Remaining', value: pot.left, color: '#a8adbd', detail: `<p>${money(pot.left)} of ${money(pot.amount)} is still unspent.</p>` });
      drawChart(slices, 'This income');
    },
  };
}

// Pop-up for creating or editing your own category.
function categoryDialog({ category, kind = 'expense', onDone }) {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<form novalidate>
    <h2>${category ? 'Edit category' : 'New category'}</h2>
    <div class="preview"><span></span></div>
    <label>Name<input name="name" maxlength="30" placeholder="e.g. Movies" autocomplete="off" value="${esc(category?.name ?? '')}"></label>
    ${category ? '' : `<div class="seg">${['expense', 'income'].map((k) => `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${KIND_LABEL[k]}</span></label>`).join('')}</div>`}
    <p class="muted">Pick an icon</p>
    <div class="emojis">${EMOJIS.map((e) => `<button type="button">${e}</button>`).join('')}</div>
    <label>Or type any emoji<input name="icon" maxlength="16" value="${esc(category?.icon ?? '🎬')}"></label>
    <p class="error" role="alert"></p>
    <button class="primary">${category ? 'Save' : 'Create category'}</button>
    ${category ? '<button type="button" class="danger" data-remove>Remove category</button>' : ''}
    <button type="button" class="ghost" data-cancel>Cancel</button>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const preview = () => { dialog.querySelector('.preview span').textContent = form.elements.icon.value || '❔'; };
  preview();
  form.elements.icon.oninput = preview;
  dialog.querySelectorAll('.emojis button').forEach((b) => { b.onclick = () => { form.elements.icon.value = b.textContent; preview(); }; });
  dialog.onclose = () => dialog.remove();
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  const run = async (path, options, message) => {
    try {
      const result = await api(path, options);
      await loadCategories();
      dialog.close();
      toast(message);
      onDone(result);
    } catch (err) { dialog.querySelector('.error').textContent = err.message; }
  };
  let busy = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const body = Object.fromEntries(new FormData(form));
    await run(category ? `/categories/${category.id}` : '/categories', { method: category ? 'PUT' : 'POST', body }, category ? 'Category updated' : 'Category created');
    busy = false;
  };
  dialog.querySelector('[data-remove]')?.addEventListener('click', () => {
    if (confirm(`Remove "${category.name}"? Past entries keep it.`)) run(`/categories/${category.id}`, { method: 'DELETE' }, 'Category removed');
  });
  dialog.showModal();
}

async function entryView(id, month, preset) {
  let tx = null;
  // When adding a new entry, `month` carries the month the person was browsing (Home/History),
  // so the date defaults there instead of always jumping to today.
  const contextMonth = id ? null : month;
  if (id) {
    tx = (await api(`/months/${month}`)).transactions.find((t) => t.id === Number(id));
    if (!tx) throw new Error('Entry not found.');
  }
  const friends = (await api('/loans')).map((l) => l.friend);
  const startKind = tx ? catOf(tx.category).kind : preset ?? 'expense';
  const pots = await api('/pots');
  const tiles = (kind, selected) => categories
    .filter((c) => c.kind === kind && (!c.archived || c.id === tx?.category))
    .map((c) => `<label><input type="radio" name="category" value="${c.id}" required ${selected === c.id ? 'checked' : ''}>
      <span><b>${esc(c.icon)}</b>${esc(c.name)}</span></label>`).join('')
    + (kind === 'loan' ? '' : '<button type="button" class="newcat"><b>＋</b>New category</button>');
  return {
    title: tx ? (startKind === 'income' ? 'Edit income' : startKind === 'expense' ? 'Edit expense' : 'Edit entry') : startKind === 'income' && preset ? 'Add income' : 'Add entry',
    html: `<form id="entry">
      ${tx ? '<p class="muted">Change anything below, then tap Save changes. Nothing is deleted.</p>' : ''}
      <div class="amountbox"><label for="amount">Amount</label><div><span>₹</span><input id="amount" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0" required value="${tx?.amount ?? ''}"></div></div>
      <div class="seg">${Object.entries(KIND_LABEL).map(([k, label]) => `<label><input type="radio" name="tab" value="${k}" ${k === startKind ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
      <fieldset class="cats" aria-label="Category">${tiles(startKind, tx?.category)}</fieldset>
      <label id="sourceField" hidden>Paid from<select name="source"><option value="">No particular income</option>${pots.map((p) => `<option value="${p.id}" ${tx?.source === p.id ? 'selected' : ''}>${esc(catOf(p.category).icon)} ${esc(catOf(p.category).name)} · ${dayName(p.date)} · ${money(p.left)} left</option>`).join('')}</select></label>
      <label id="friendField" hidden>Friend's name<input name="friend" maxlength="60" list="friends" autocomplete="off" value="${esc(tx?.friend ?? '')}"></label>
      <datalist id="friends">${friends.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
      <label>Date<input name="date" type="date" required value="${tx?.date ?? defaultDateFor(contextMonth)}"></label>
      <label>Note (optional)<input name="note" maxlength="200" placeholder="What was it for?" value="${esc(tx?.note ?? '')}"></label>
      <button class="primary">${tx ? 'Save changes' : 'Add entry'}</button>
      ${tx ? '<button type="button" class="danger" id="delete">Delete entry</button>' : ''}
    </form>`,
    bind() {
      const form = view.querySelector('#entry');
      const grid = form.querySelector('.cats');
      const showKind = (kind, selected) => {
        grid.innerHTML = tiles(kind, selected);
        grid.querySelector('.newcat')?.addEventListener('click', () => categoryDialog({
          kind,
          onDone: (c) => {
            form.elements.tab.value = c.kind;
            showKind(c.kind, c.id);
            syncFriend();
          },
        }));
      };
      const syncFriend = () => {
        const isLoan = catOf(new FormData(form).get('category')).kind === 'loan';
        form.querySelector('#friendField').hidden = !isLoan;
        form.querySelector('#sourceField').hidden = !pots.length || form.elements.tab.value !== 'expense';
        form.elements.friend.required = isLoan;
      };
      form.addEventListener('change', (e) => {
        if (e.target.name === 'tab') showKind(e.target.value, tx?.category);
        syncFriend();
      });
      showKind(startKind, tx?.category);
      syncFriend();
      const submit = async (request, message, next) => {
        const buttons = form.querySelectorAll('button');
        buttons.forEach((b) => { b.disabled = true; });
        try {
          await request();
          toast(message);
          location.hash = next;
        } catch (err) {
          toast(err.message);
          buttons.forEach((b) => { b.disabled = false; });
        }
      };
      form.onsubmit = (e) => {
        e.preventDefault();
        const { tab, ...body } = Object.fromEntries(new FormData(form));
        const kind = catOf(body.category).kind;
        const next = kind === 'income' ? `home/${body.date.slice(0, 7)}` : kind === 'expense' && body.source ? `pot/${body.source}` : `history/${body.date.slice(0, 7)}`;
        submit(() => api(tx ? `/transactions/${tx.id}` : '/transactions', { method: tx ? 'PUT' : 'POST', body }), 'Saved', next);
      };
      form.querySelector('#delete')?.addEventListener('click', () => {
        const used = pots.find((p) => p.id === tx.id)?.spent;
        const question = used ? `Delete this income? The ${money(used)} of expenses paid from it will be kept, without a source.` : 'Delete this entry?';
        const next = tx.source ? `pot/${tx.source}` : startKind === 'income' ? `home/${tx.date.slice(0, 7)}` : `history/${tx.date.slice(0, 7)}`;
        if (confirm(question)) submit(() => api(`/transactions/${tx.id}`, { method: 'DELETE' }), 'Deleted', next);
      });
    },
  };
}

async function loansView() {
  const loans = await api('/loans');
  const total = (key) => loans.reduce((s, l) => s + Math.max(0, Math.round(l[key] * 100)), 0) / 100;
  const describe = (l) => {
    const parts = [];
    if (l.owedToMe > 0) parts.push(`<span class="in">Owes you ${money(l.owedToMe)}</span>`);
    if (l.owedToMe < 0) parts.push(`<span>Paid you ${money(-l.owedToMe)} extra</span>`);
    if (l.iOwe > 0) parts.push(`<span class="out">You owe ${money(l.iOwe)}</span>`);
    if (l.iOwe < 0) parts.push(`<span>You repaid ${money(-l.iOwe)} extra</span>`);
    return parts.join('<br>') || '<span class="muted">Settled</span>';
  };
  return {
    title: 'Loans with friends',
    html: `<div class="grid">${stat('Friends owe you', total('owedToMe'), 'in', '💸')}${stat('You owe friends', total('iOwe'), 'out', '🤝')}</div>
      <h2>By friend</h2>
      ${loans.length ? `<div class="card list">${loans.map((l) => `<div class="row"><span class="icon loan">${esc([...l.friend][0].toUpperCase())}</span>
        <span class="body">${esc(l.friend)}</span><span class="amt">${describe(l)}</span></div>`).join('')}</div>` : empty('No loans recorded.', '🤝')}`,
  };
}

// Saves a file: through the Android "Save as" screen in the app, or as a normal download in a browser.
async function saveBlob(blob, name) {
  if (window.AndroidBridge) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    window.AndroidBridge.saveBinary(name, blob.type || 'application/octet-stream', btoa(binary));
    return;
  }
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadReport(scope, value) {
  toast('Creating your PDF…');
  try {
    const blob = await makeReport(scope, value, { api, today: today() });
    await saveBlob(blob, `Expense-Report-${scope === 'all' ? 'All-time' : value}.pdf`);
  } catch (err) { toast(err.message); }
}

function settingsView() {
  const mine = categories.filter((c) => c.custom && !c.archived);
  return {
    title: 'Settings',
    html: `<h2>Appearance</h2>
      <div class="card appearance">
        <div class="seg" role="radiogroup" aria-label="Mode">${[['light', '☀️ Light'], ['dark', '🌙 Dark'], ['auto', '📱 Auto']].map(([m, label]) => `<label><input type="radio" name="mode" value="${m}" ${appTheme.state.mode === m ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
        <p class="sizelabel">Text and button size</p>
        <div class="seg" role="radiogroup" aria-label="Size">${[['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra']].map(([v, label]) => `<label><input type="radio" name="size" value="${v}" ${appTheme.state.size === v ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
        <div class="swatches">${appTheme.THEMES.map((t) => `<button type="button" data-pick="${t.id}" aria-pressed="${appTheme.state.color === t.id}"><span class="mini"><i></i><i></i><i></i></span>${t.name}</button>`).join('')}</div>
      </div>
      <h2>My categories</h2>
      ${mine.length ? `<div class="card list">${mine.map((c) => `<button type="button" class="row" data-cat="${c.id}">${badge(c)}<span class="body">${esc(c.name)}<small>${KIND_LABEL[c.kind]}</small></span><span class="muted">Edit ›</span></button>`).join('')}</div>` : empty('Create your own, like 🎬 Movies.', '✨')}
      <button type="button" class="primary" id="addcat">＋ New category</button>
      <h2>PDF report</h2>
      <div class="card">
        <p class="muted">A report you can read and share: summary, income, spending by category, daily and weekly limits, and every entry.</p>
        <div class="seg" role="radiogroup" aria-label="Report period">${[['month', 'Month'], ['year', 'Year'], ['all', 'All time']].map(([v, label]) => `<label><input type="radio" name="scope" value="${v}" ${v === 'month' ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
        <label id="repMonth">Month<input type="month" id="repM" value="${today().slice(0, 7)}"></label>
        <label id="repYear" hidden>Year<input type="number" id="repY" min="2000" max="2100" value="${today().slice(0, 4)}"></label>
        <button type="button" class="primary" id="pdf">📄 Download PDF report</button>
      </div>
      <h2>Backup</h2>
      <p class="muted">Your entries are saved only on this phone. Keep a backup file (it is for restoring the app, not for reading).</p>
      <button type="button" class="primary" id="backup">Download backup</button>
      <label>Restore from a backup file<input type="file" id="restore" accept=".json,application/json"></label>`,
    bind() {
      view.querySelectorAll('input[name=size]').forEach((r) => { r.onchange = () => appTheme.set('size', r.value); });
      view.querySelectorAll('input[name=mode]').forEach((r) => { r.onchange = () => appTheme.set('mode', r.value); });
      view.querySelectorAll('[data-pick]').forEach((b) => {
        b.onclick = () => {
          appTheme.set('color', b.dataset.pick);
          view.querySelectorAll('[data-pick]').forEach((x) => x.setAttribute('aria-pressed', x === b));
        };
      });
      view.querySelector('#addcat').onclick = () => categoryDialog({ onDone: render });
      view.querySelectorAll('[data-cat]').forEach((b) => {
        b.onclick = () => categoryDialog({ category: byId[b.dataset.cat], onDone: render });
      });
      view.querySelector('#backup').onclick = async () => { try { await saveBlob(backup(), `expense-backup-${today()}.json`); } catch (err) { toast(err.message); } };
      const scope = () => view.querySelector('input[name=scope]:checked').value;
      view.querySelectorAll('input[name=scope]').forEach((r) => {
        r.onchange = () => { view.querySelector('#repMonth').hidden = scope() !== 'month'; view.querySelector('#repYear').hidden = scope() !== 'year'; };
      });
      view.querySelector('#pdf').onclick = () => {
        const value = scope() === 'month' ? view.querySelector('#repM').value : scope() === 'year' ? view.querySelector('#repY').value : 'all';
        if (!value) { toast('Choose the period first.'); return; }
        downloadReport(scope(), value);
      };
      view.querySelector('#restore').onchange = async (e) => {
        const file = e.target.files[0];
        if (!file || !confirm('Replace everything on this phone with this backup?')) { e.target.value = ''; return; }
        try {
          const count = restore(await file.text());
          await render();
          toast(`Restored ${count} entries`);
        } catch (err) { toast(err.message); e.target.value = ''; }
      };
    },
  };
}

const analysisHelpers = { api, money, esc, today, monthName, shiftMonth, catOf, badge, txRow, view, toast, empty, downloadReport, rerender: () => render() };
const routes = { analysis: (period, value) => analysisView(analysisHelpers, period, value), pot: potView, income: (month) => entryView(null, month, 'income'), home: homeView, history: historyView, add: entryView, loans: loansView, settings: settingsView };
let renderId = 0;
let lastTab = -1;
async function render() {
  const [name, ...args] = location.hash.slice(1).split('/');
  const route = Object.hasOwn(routes, name) ? name : 'home';
  const mine = ++renderId;
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === `#${route}`));
  movePill();
  // The floating + button follows whichever month Home or History is browsing,
  // so a new entry lands in that month instead of always defaulting to today.
  const navAdd = document.querySelector('a.add');
  const browsedMonth = (route === 'home' || route === 'history') && /^\d{4}-\d{2}$/.test(args[0] ?? '') ? args[0] : today().slice(0, 7);
  navAdd.href = browsedMonth === today().slice(0, 7) ? '#add' : `#add//${browsedMonth}`;
  view.innerHTML = '<p class="muted">Loading…</p>';
  let page;
  document.querySelector('dialog')?.remove();
  try {
    // Settings must open even when the server is unreachable, so it can be fixed there.
    await loadCategories().catch((err) => { if (route !== 'settings') throw err; });
    page = await routes[route](...args);
  }
  catch (err) { page = { title: 'Expense Tracker', html: `${empty(esc(err.message))}<p><a href="#settings">Open Settings</a></p>` }; }
  if (mine !== renderId) return; // a newer navigation won
  document.getElementById('title').textContent = page.title;
  view.innerHTML = page.html;
  const ti = TAB_ORDER.indexOf(route);
  if (ti !== -1 && lastTab !== -1 && ti !== lastTab) {
    view.classList.remove('slide-l', 'slide-r');
    void view.offsetWidth;
    view.classList.add(ti > lastTab ? 'slide-l' : 'slide-r');
  }
  if (ti !== -1) lastTab = ti;
  page.bind?.();
  scrollTo(0, 0);
}
const modeToggle = document.getElementById('modeToggle');
function syncModeToggle() {
  const dark = document.documentElement.dataset.mode === 'dark';
  modeToggle.textContent = dark ? '☀️' : '🌙';
  modeToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  const radio = view.querySelector(`input[name=mode][value=${appTheme.state.mode}]`);
  if (radio) radio.checked = true;
}
modeToggle.onclick = () => appTheme.set('mode', document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark');
addEventListener('themechange', syncModeToggle);
syncModeToggle();

// Keeps the sliding highlight behind the bottom nav's active tab in sync with the route.
const TAB_ORDER = ['home', 'history', 'analysis', 'loans', 'settings'];
function movePill() {
  const pill = document.querySelector('.navpill');
  const items = [...document.querySelectorAll('nav a')];
  const idx = items.findIndex((a) => a.hasAttribute('aria-current'));
  if (!pill) return;
  pill.style.opacity = idx === -1 ? '0' : '1';
  if (idx !== -1) pill.style.transform = `translateX(${idx * 100}%)`;
}

// The bottom nav and the + button stay hidden by default so they never sit on
// top of content. They appear when you scroll or swipe, and hide again after
// 4 seconds of no further scrolling/swiping (the timer restarts on each one).
document.body.classList.add('nav-hidden');
let navHideTimer = null;
function showNav() {
  document.body.classList.remove('nav-hidden');
  clearTimeout(navHideTimer);
  navHideTimer = setTimeout(() => document.body.classList.add('nav-hidden'), 4000);
}
addEventListener('scroll', showNav, { passive: true });

// Swipe left/right switches between the main tabs, mirroring the bottom nav.
// Only acts on a clear, mostly-horizontal drag, so vertical scrolling, buttons, forms,
// the heatmap and the horizontally-scrolling rates table are left alone.
(() => {
  let sx = 0, sy = 0, tracking = false, locked = null;
  const THRESH = 48;
  const ignore = 'input, textarea, select, dialog, .scroll';
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest(ignore)) { tracking = false; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true; locked = null;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
    if (!locked && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      locked = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'h' : 'v';
      if (locked === 'h') showNav();
    }
    if (locked === 'h' && e.cancelable) e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (locked !== 'h' || Math.abs(dx) < THRESH || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    const [name] = location.hash.slice(1).split('/');
    const idx = TAB_ORDER.indexOf(name);
    if (idx === -1) return;
    const next = dx < 0 ? Math.min(idx + 1, TAB_ORDER.length - 1) : Math.max(idx - 1, 0);
    if (next !== idx) location.hash = `#${TAB_ORDER[next]}`;
  });
})();

// Soft ripple wherever you tap a button, row or tab.
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('button, nav a, a.add, a.row, .tile');
  if (!el || el.classList.contains('hc')) return;
  el.classList.add('rip');
  const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
  const s = document.createElement('span');
  s.className = 'ripple';
  s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  el.appendChild(s);
  setTimeout(() => s.remove(), 600);
}, { passive: true });

addEventListener('hashchange', () => { render(); showNav(); });
render();

if (!window.AndroidBridge && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

navigator.storage?.persist?.().catch(() => {});
