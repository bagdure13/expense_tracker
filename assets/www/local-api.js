// Phone-only storage: the same operations as the server, saved on this device.
import { CATEGORIES } from './categories.js';
import { analyseMonth, analyseYear } from './analysis.js';

const KEY = 'expense-data-v1';
const fail = (message) => { throw new Error(message); };
// Bills that repeat every month. They are spread evenly over the days instead of counting as one day's spending.
const DEFAULT_FIXED = ['pg_rent', 'gym_fee'];
const blank = () => ({ version: 1, nextTx: 1, nextCat: 1, transactions: [], categories: [], goals: {}, fixed: [...DEFAULT_FIXED] });

function load() {
  let text;
  try { text = localStorage.getItem(KEY); } catch { fail('This browser is blocking storage.'); }
  if (!text) return blank();
  try {
    const db = JSON.parse(text);
    db.goals ??= {}; // data saved by earlier versions has neither
    db.fixed ??= [...DEFAULT_FIXED];
    return db;
  } catch { return fail('Saved data is damaged. Restore a backup in Settings.'); }
}
function save(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { fail('Could not save. Phone storage may be full or blocked.'); }
}
const all = (db) => [...CATEGORIES, ...db.categories];
const rupees = (p) => p / 100;
const shape = ({ paise, ...t }) => ({ ...t, source: t.source ?? null, amount: rupees(paise) });
const kindOf = (db, id) => all(db).find((c) => c.id === id)?.kind;
const linked = (db, id) => db.transactions.filter((t) => t.source === id);
const newest = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;

function checkTx(db, body, current) {
  const c = all(db).find((x) => x.id === body?.category && (!x.archived || x.id === current));
  if (!c) fail('Choose a category.');
  const amount = Number(body.amount);
  const paise = Math.round(amount * 100);
  if (!Number.isFinite(amount) || paise <= 0 || amount > 1e10) fail('Enter an amount greater than zero.');
  const date = String(body.date ?? '');
  const d = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) fail('Enter a valid date.');
  const friend = c.kind === 'loan' ? String(body.friend ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) : '';
  if (c.kind === 'loan' && !friend) fail("Enter the friend's name.");
  // An expense can be paid out of one particular income entry (its "source").
  let source = null;
  if (c.kind === 'expense' && body.source) {
    source = Number(body.source);
    const income = db.transactions.find((t) => t.id === source);
    if (!income || kindOf(db, income.category) !== 'income') fail('That income source no longer exists.');
  }
  return { category: c.id, paise, date, friend, note: String(body.note ?? '').trim().slice(0, 200), source };
}

function checkCategory(db, body, selfId) {
  const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 30) fail('Enter a name of up to 30 characters.');
  const icon = String(body.icon ?? '').trim();
  const count = Intl.Segmenter ? [...new Intl.Segmenter().segment(icon)].length : 1;
  if (!icon || icon.length > 16 || count !== 1) fail('Choose a single emoji as the icon.');
  if (all(db).some((c) => c.id !== selfId && !c.archived && c.name.toLowerCase() === name.toLowerCase())) fail('A category with this name already exists.');
  return { name, icon };
}

function totals(db, list) {
  const kinds = Object.fromEntries(all(db).map((c) => [c.id, c]));
  const s = { earnings: 0, spending: 0, loanIn: 0, loanOut: 0 };
  for (const t of list) {
    const c = kinds[t.category];
    if (c.kind === 'income') s.earnings += t.paise;
    else if (c.kind === 'expense') s.spending += t.paise;
    else s[c.flow === 'in' ? 'loanIn' : 'loanOut'] += t.paise;
  }
  return {
    earnings: rupees(s.earnings), spending: rupees(s.spending), loanIn: rupees(s.loanIn), loanOut: rupees(s.loanOut),
    savings: rupees(s.earnings - s.spending), cashFlow: rupees(s.earnings + s.loanIn - s.spending - s.loanOut),
  };
}

function monthData(db, month) {
  const list = db.transactions.filter((t) => t.date.startsWith(month)).sort(newest);
  const sums = new Map();
  for (const t of list) sums.set(t.category, (sums.get(t.category) ?? 0) + t.paise);
  const byCategory = [...sums].sort((a, b) => b[1] - a[1]).map(([category, p]) => ({ category, amount: rupees(p) }));
  return { month, totals: totals(db, list), byCategory, transactions: list.map(shape) };
}

function pot(db, income) {
  const spent = linked(db, income.id).reduce((s, t) => s + t.paise, 0);
  return { ...shape(income), spent: rupees(spent), left: rupees(income.paise - spent) };
}
const pots = (db) => db.transactions.filter((t) => kindOf(db, t.category) === 'income').sort(newest).map((t) => pot(db, t));

// A month without its own goal uses the most recent earlier one.
function goalFor(db, month) {
  if (Object.hasOwn(db.goals, month)) return { goal: db.goals[month], inherited: false };
  const earlier = Object.keys(db.goals).filter((m) => m < month).sort().pop();
  return { goal: earlier ? db.goals[earlier] : 0, inherited: Boolean(earlier) };
}
const catMap = (db) => Object.fromEntries(all(db).map((c) => [c.id, c]));

function loans(db) {
  const people = new Map();
  for (const t of db.transactions.filter((x) => x.friend)) {
    const key = t.friend.toLowerCase();
    const p = people.get(key) ?? { friend: t.friend, owed: 0, owe: 0 };
    if (t.category === 'lent') p.owed += t.paise;
    if (t.category === 'lent_back') p.owed -= t.paise;
    if (t.category === 'borrowed') p.owe += t.paise;
    if (t.category === 'repaid') p.owe -= t.paise;
    people.set(key, p);
  }
  return [...people].sort((a, b) => a[0].localeCompare(b[0])).map(([, p]) => ({ friend: p.friend, owedToMe: rupees(p.owed), iOwe: rupees(p.owe) }));
}

function csv(db) {
  const cell = (v) => {
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const rows = [...db.transactions].sort(newest).map(shape).map((t) => {
    const c = all(db).find((x) => x.id === t.category);
    const from = db.transactions.find((x) => x.id === t.source);
    const paidFrom = from ? `${all(db).find((x) => x.id === from.category).name} (${from.date})` : '';
    return [t.date, c.name, c.kind, c.flow, t.amount, t.friend, t.note, paidFrom].map(cell).join(',');
  });
  return new Blob([['date,category,type,flow,amount,friend,note,paid_from', ...rows].join('\n')], { type: 'text/csv' });
}

export const backup = () => new Blob([JSON.stringify(load())], { type: 'application/json' });

export function restore(text) {
  let data;
  try { data = JSON.parse(text); } catch { fail('That is not a backup file.'); }
  if (data?.version !== 1 || !Array.isArray(data.transactions) || !Array.isArray(data.categories)) fail('That is not a backup file.');
  // Rebuild every record through the same checks used for manual entry.
  const db = blank();
  for (const c of data.categories) {
    if (!/^c_\d+$/.test(c.id) || !['income', 'expense'].includes(c.kind) || all(db).some((x) => x.id === c.id)) fail('The backup has a bad category.');
    const clean = checkCategory(c.archived ? blank() : db, c.archived ? { ...c, name: `${c.name}` } : c, c.id);
    db.categories.push({ id: c.id, ...clean, kind: c.kind, flow: c.kind === 'income' ? 'in' : 'out', custom: true, archived: Boolean(c.archived) });
    db.nextCat = Math.max(db.nextCat, Number(c.id.slice(2)) + 1);
  }
  for (const [m, g] of Object.entries(data.goals ?? {})) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) && Number.isFinite(g) && g >= 0 && g <= 1e10) db.goals[m] = g;
  }
  if (Array.isArray(data.fixed)) db.fixed = data.fixed.filter((id) => typeof id === 'string').slice(0, 100);
  // Income first, so expenses can be re-linked to their source's new number.
  const newIds = new Map();
  const incomeFirst = [...data.transactions].sort((a, b) => Number(Boolean(a.source)) - Number(Boolean(b.source)));
  for (const t of incomeFirst) {
    const source = t.source ? newIds.get(t.source) ?? fail('The backup has an expense with a missing income source.') : null;
    const clean = checkTx(db, { ...t, source, amount: t.paise / 100 }, t.category);
    newIds.set(t.id, db.nextTx);
    db.transactions.push({ id: db.nextTx++, ...clean });
  }
  save(db);
  return db.transactions.length;
}

export async function api(path, { method = 'GET', body } = {}) {
  const db = load();
  if (path === '/export.csv') return csv(db);
  if (path === '/loans') return loans(db);
  if (path === '/pots') return pots(db);
  if (path.startsWith('/analysis/')) {
    const [, , kind, value, today] = path.split('/');
    if (kind === 'month') {
      const g = goalFor(db, value);
      // Explicit: the person saved a goal for this exact month (not just inherited from an earlier one).
      const goalExplicit = Object.hasOwn(db.goals, value);
      return analyseMonth({ transactions: db.transactions, cats: catMap(db), goal: g.goal, goalInherited: g.inherited, goalExplicit, fixed: db.fixed, month: value, today });
    }
    return analyseYear({ transactions: db.transactions, cats: catMap(db), goalFor: (m) => goalFor(db, m).goal, fixed: db.fixed, year: Number(value), today });
  }
  if (path.startsWith('/goal/')) {
    const month = path.slice(6);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail('Month must look like 2026-01.');
    if (method === 'PUT') {
      const goal = Number(body?.goal);
      if (!Number.isFinite(goal) || goal < 0 || goal > 1e10) fail('Enter a savings goal of zero or more.');
      db.goals[month] = Math.round(goal * 100) / 100;
      save(db);
    }
    return goalFor(db, month);
  }
  if (path === '/fixed') {
    if (method === 'PUT') {
      const known = new Set(all(db).filter((c) => c.kind === 'expense').map((c) => c.id));
      if (!Array.isArray(body?.ids) || body.ids.some((id) => !known.has(id))) fail('Choose from the spending categories.');
      db.fixed = [...new Set(body.ids)];
      save(db);
    }
    return db.fixed;
  }
  if (path.startsWith('/report/')) {
    const prefix = path.slice(8) === 'all' ? '' : path.slice(8); // 2026-12, 2026 or all
    const names = catMap(db);
    const label = (id) => { const t = db.transactions.find((x) => x.id === id); return t ? `${names[t.category].name}, ${t.date}` : ''; };
    const list = db.transactions.filter((t) => t.date.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .map((t) => ({ ...shape(t), paidFrom: t.source ? label(t.source) : '' }));
    return { transactions: list, loans: loans(db) };
  }
  if (path.startsWith('/pots/')) {
    const income = pots(db).find((x) => x.id === Number(path.slice(6))) ?? fail('Income entry not found.');
    return { pot: income, expenses: linked(db, income.id).sort(newest).map(shape) };
  }
  if (path === '/transactions/bulk') {
    if (!body?.items?.length) fail('Choose at least one expense.');
    // Check every line before saving any, so a mistake never leaves half the list added.
    const clean = body.items.map((item) => {
      if (kindOf(db, item.category) !== 'expense') fail('Choose an expense category.');
      return checkTx(db, { ...item, date: body.date, source: body.source });
    });
    for (const t of clean) db.transactions.push({ id: db.nextTx++, ...t });
    save(db);
    return { added: clean.length };
  }
  if (path === '/overview') {
    const months = [...new Set(db.transactions.map((t) => t.date.slice(0, 7)))].sort().reverse();
    return { lifetime: totals(db, db.transactions), months: months.map((m) => ({ month: m, ...totals(db, db.transactions.filter((t) => t.date.startsWith(m))) })) };
  }
  if (path.startsWith('/months/')) return monthData(db, path.slice(8));

  const [, group, id] = path.split('/');
  if (group === 'categories') {
    if (method === 'GET') return all(db);
    if (method === 'POST') {
      const clean = checkCategory(db, body);
      if (!['expense', 'income'].includes(body.kind)) fail('Choose spending or income.');
      let c = db.categories.find((x) => x.archived && x.kind === body.kind && x.name.toLowerCase() === clean.name.toLowerCase());
      if (c) Object.assign(c, clean, { archived: false });
      else {
        c = { id: `c_${db.nextCat++}`, ...clean, kind: body.kind, flow: body.kind === 'income' ? 'in' : 'out', custom: true, archived: false };
        db.categories.push(c);
      }
      save(db);
      return c;
    }
    const c = db.categories.find((x) => x.id === id && !x.archived) ?? fail('Category not found.');
    if (method === 'PUT') Object.assign(c, checkCategory(db, body, id));
    else if (db.transactions.some((t) => t.category === id)) c.archived = true;
    else db.categories = db.categories.filter((x) => x !== c);
    save(db);
    return c;
  }
  if (group === 'transactions') {
    if (method === 'POST') {
      const t = { id: db.nextTx++, ...checkTx(db, body) };
      db.transactions.push(t);
      save(db);
      return shape(t);
    }
    const i = db.transactions.findIndex((t) => t.id === Number(id));
    if (i < 0) fail('Entry not found.');
    if (method === 'PUT') {
      const next = checkTx(db, body, db.transactions[i].category);
      if (linked(db, Number(id)).length && kindOf(db, next.category) !== 'income') fail('Expenses are paid from this entry, so it must stay income.');
      db.transactions[i] = { id: Number(id), ...next };
    } else {
      for (const t of linked(db, Number(id))) t.source = null; // keep the expenses, drop the link
      db.transactions.splice(i, 1);
    }
    save(db);
    return { ok: true };
  }
  return fail('Not found.');
}
